# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.
"""Catalog, routes and permissions for code-defined team dashboards."""

import re
from typing import TypedDict
from urllib.parse import urlencode

from flask import abort, jsonify, redirect, request, Response, url_for
from flask_appbuilder import expose, has_access
from flask_login import current_user
from sqlalchemy.exc import IntegrityError
from typing_extensions import NotRequired

from superset import db, security_manager
from superset.connectors.sqla.models import SqlaTable
from superset.models.core import Database
from superset.models.team_dashboard import (
    SLUG_LENGTH,
    TeamDashboardCurrentSlug,
    TeamDashboardSlug,
)
from superset.superset_typing import FlaskResponse
from superset.views.base import BaseSupersetView
from superset.views.utils import redirect_to_login

SLUG_PATTERN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
RESERVED_SLUGS = frozenset({"entries"})
EDIT_SLUG_PERMISSION = "can_edit_slug"


class DashboardQuery(TypedDict):
    """Describe the fields requested from a registered datasource alias."""

    dataset: str
    columns: list[str]
    metrics: list[str]


class DashboardComponent(TypedDict):
    """Describe a dashboard component and the queries that supply its data."""

    key: str
    title: str
    queries: list[DashboardQuery]


class DashboardDefinition(TypedDict):
    """Keep the module identity and datasource lookup in code."""

    key: str
    title: str
    description: str
    datasets: dict[str, tuple[str, str, str]]
    components: NotRequired[list[DashboardComponent]]


class DatasetColumn(TypedDict):
    """Expose the name and type of a registered dataset column."""

    name: str
    type: str | None


class DashboardSource(TypedDict):
    """Identify a dataset when it is available to the requesting user."""

    id: int | None
    database: NotRequired[str]
    schema: NotRequired[str]
    table: NotRequired[str]
    columns: list[DatasetColumn]


class DashboardMetadata(TypedDict):
    """Describe the dashboard and available actions for the requesting user."""

    key: str
    slug: str
    title: str
    description: str
    can_catalog: bool
    can_edit_slug: bool


ACTIVITY_DIMENSIONS = ("Пользователь", "Дашборд", "Рабочая область")
ACTIVITY_DATE = "Дата последней активности"
ACTIVITY_IDS = ("user_id", "dashboard_id")

DEFINITIONS: list[DashboardDefinition] = [
    {
        "key": "user-activity",
        "title": "Пользователи",
        "description": "Активность пользователей и посещения дашбордов Visiology",
        "datasets": {
            "sessions": ("Visiology Demo", "analytics", "attendance"),
            "access": ("Visiology Demo", "analytics", "access_overview"),
        },
        "components": [
            {
                "key": "calendar",
                "title": "Календарь активности",
                "queries": [
                    {"dataset": "sessions", "columns": [ACTIVITY_DATE], "metrics": []},
                ],
            },
            {
                "key": "inactive-counts",
                "title": "Счётчики неактивных дашбордов и пользователей",
                "queries": [
                    {"dataset": alias, "columns": list(ACTIVITY_IDS), "metrics": []}
                    for alias in ("sessions", "access")
                ],
            },
            {
                "key": "filters",
                "title": "Фильтры",
                "queries": [
                    {
                        "dataset": alias,
                        "columns": list(ACTIVITY_DIMENSIONS),
                        "metrics": [],
                    }
                    for alias in ("sessions", "access")
                ],
            },
            {
                "key": "journal",
                "title": "Журнал активности",
                "queries": [
                    {
                        "dataset": "sessions",
                        "columns": [
                            "session_id",
                            *ACTIVITY_DIMENSIONS,
                            "Последняя страница",
                            ACTIVITY_DATE,
                            "Время сессии",
                        ],
                        "metrics": [],
                    },
                    {
                        "dataset": "access",
                        "columns": [*ACTIVITY_IDS, *ACTIVITY_DIMENSIONS, ACTIVITY_DATE],
                        "metrics": [],
                    },
                ],
            },
        ],
    },
]


def valid_slug(slug: str) -> bool:
    """Validate a slug's format and exclude reserved path segments."""
    return (
        len(slug) <= SLUG_LENGTH
        and slug not in RESERVED_SLUGS
        and SLUG_PATTERN.fullmatch(slug) is not None
    )


def build_registry(
    definitions: list[DashboardDefinition],
) -> dict[str, DashboardDefinition]:
    """Require a unique route-safe module key per dashboard."""
    registry: dict[str, DashboardDefinition] = {}
    for entry in definitions:
        key = entry["key"]
        if not valid_slug(key):
            raise ValueError(f"Invalid team dashboard key: {key}")
        if key in registry:
            raise ValueError(f"Duplicate team dashboard key: {key}")
        component_keys = set()
        for component in entry.get("components", []):
            component_key = component["key"]
            if component_key in component_keys:
                raise ValueError(f"Duplicate component in {key}: {component_key}")
            component_keys.add(component_key)
            for query in component["queries"]:
                alias = query["dataset"]
                if alias not in entry["datasets"]:
                    raise ValueError(f"Unknown dataset alias in {key}: {alias}")
        registry[key] = entry
    return registry


REGISTRY = build_registry(DEFINITIONS)


def permission(key: str) -> str:
    """Derive the view permission from the immutable module key."""
    return "can_view_" + key.replace("-", "_")


def dashboard_metadata(
    key: str, slug: str, *, can_catalog: bool, can_edit_slug: bool
) -> DashboardMetadata:
    """Return display details and capabilities for an authorized dashboard."""
    entry = REGISTRY[key]
    return {
        "key": key,
        "slug": slug,
        "title": entry["title"],
        "description": entry["description"],
        "can_catalog": can_catalog,
        "can_edit_slug": can_edit_slug,
    }


def current_slug(key: str) -> str:
    """Return the public slug, defaulting to the registered module key."""
    current = db.session.get(TeamDashboardCurrentSlug, key)
    return current.slug if current is not None else key


def check_registered_key(key: str) -> None:
    """Reject a code registration that would take another dashboard's saved URL."""
    alias = db.session.get(TeamDashboardSlug, key)
    if alias is not None and alias.dashboard_key != key:
        abort(409, description="Dashboard module key conflicts with a saved URL")


def find_dataset(database: str, schema: str, table: str) -> SqlaTable | None:
    """Look up a dataset from its registered database, schema and table."""
    return (
        db.session.query(SqlaTable)
        .join(Database)
        .filter(
            Database.database_name == database,
            SqlaTable.schema == schema,
            SqlaTable.table_name == table,
        )
        .one_or_none()
    )


def require_authenticated() -> None:
    """Keep JSON routes authenticated independently of public role permissions."""
    if not current_user.is_authenticated:
        abort(401)


class TeamDashboardView(BaseSupersetView):
    """Serve the catalog and its code-defined dashboards."""

    route_base = "/team-dashboards"
    default_view = "catalog"
    class_permission_name = "TeamDashboard"
    base_permissions = [
        "can_catalog",
        EDIT_SLUG_PERMISSION,
        *(permission(key) for key in REGISTRY),
    ]

    @expose("/")
    @has_access
    def catalog(self) -> FlaskResponse:
        """Render the team's dashboard catalog."""
        return self.render_app_template()

    @expose("/entries/")
    def entries(self) -> Response:
        """List the dashboards visible to a user with catalog access."""
        require_authenticated()
        if not self._has_permission("can_catalog"):
            abort(403)
        keys = [key for key in REGISTRY if self._has_permission(permission(key))]
        can_edit_slug = self._has_permission(EDIT_SLUG_PERMISSION)
        conflicts = {
            entry.slug
            for entry in db.session.query(TeamDashboardSlug.slug)
            .filter(
                TeamDashboardSlug.slug.in_(keys),
                TeamDashboardSlug.dashboard_key != TeamDashboardSlug.slug,
            )
            .all()
        }
        slugs = {
            entry.dashboard_key: entry.slug
            for entry in db.session.query(TeamDashboardCurrentSlug)
            .filter(TeamDashboardCurrentSlug.dashboard_key.in_(keys))
            .all()
        }
        return jsonify(
            result=[
                dashboard_metadata(
                    key,
                    slugs.get(key, key),
                    can_catalog=True,
                    can_edit_slug=can_edit_slug,
                )
                for key in keys
                if key not in conflicts
            ]
        )

    def _has_permission(self, permission_name: str) -> bool:
        """Check a permission on the team dashboard view."""
        return security_manager.can_access(permission_name, self.class_permission_name)

    def authorize(self, key: str) -> None:
        """Check the dashboard's fixed module identity and view permission."""
        if key not in REGISTRY:
            abort(404)
        if not self._has_permission(permission(key)):
            abort(403)

    def resolve_key(self, slug: str) -> str:
        """Resolve an original or shared URL and enforce dashboard access."""
        require_authenticated()
        if not valid_slug(slug):
            abort(404)
        alias = db.session.get(TeamDashboardSlug, slug)
        key = alias.dashboard_key if alias is not None else slug
        self.authorize(key)
        if key != slug:
            check_registered_key(key)
        return key

    @expose("/<slug>/")
    def detail(self, slug: str) -> FlaskResponse:
        """Render the dashboard or lead a saved URL to its canonical path."""
        if not current_user.is_authenticated:
            return redirect_to_login()
        canonical = current_slug(self.resolve_key(slug))
        if canonical != slug:
            location = url_for("TeamDashboardView.detail", slug=canonical)
            if request.query_string:
                location += "?" + urlencode(list(request.args.items(multi=True)))
            return redirect(location)
        return self.render_app_template()

    @expose("/<slug>/metadata/")
    def metadata(self, slug: str) -> Response:
        """Expose the module identity and canonical URL slug to the frontend."""
        key = self.resolve_key(slug)
        return jsonify(
            result=dashboard_metadata(
                key,
                current_slug(key),
                can_catalog=self._has_permission("can_catalog"),
                can_edit_slug=self._has_permission(EDIT_SLUG_PERMISSION),
            )
        )

    @expose("/<key>/slug/", methods=["PUT"])
    def update_slug(self, key: str) -> tuple[Response, int] | Response:
        """Change the canonical URL while reserving previously shared URLs."""
        require_authenticated()
        self.authorize(key)
        if not self._has_permission(EDIT_SLUG_PERMISSION):
            abort(403)
        check_registered_key(key)
        payload = request.get_json(silent=True)
        slug = payload.get("slug") if isinstance(payload, dict) else None
        if not isinstance(slug, str) or not valid_slug(slug):
            return jsonify(message="Invalid team dashboard slug"), 400
        alias = db.session.get(TeamDashboardSlug, slug)
        if (alias is None and slug in REGISTRY and slug != key) or (
            alias is not None and alias.dashboard_key != key
        ):
            return jsonify(message="This slug already belongs to a dashboard"), 409

        current = db.session.get(TeamDashboardCurrentSlug, key)
        if slug != (current.slug if current is not None else key):
            try:
                if alias is None:
                    db.session.add(TeamDashboardSlug(slug=slug, dashboard_key=key))
                    db.session.flush()
                if current is None:
                    db.session.add(
                        TeamDashboardCurrentSlug(dashboard_key=key, slug=slug)
                    )
                else:
                    current.slug = slug
                db.session.commit()
            except IntegrityError:
                db.session.rollback()
                return (
                    jsonify(message="This slug is already in use or was just changed"),
                    409,
                )
        return jsonify(
            result=dashboard_metadata(
                key,
                slug,
                can_catalog=self._has_permission("can_catalog"),
                can_edit_slug=True,
            )
        )

    @expose("/<slug>/datasets/")
    def datasets(self, slug: str) -> Response:
        """Resolve the dashboard's datasets subject to datasource access."""
        key = self.resolve_key(slug)
        datasets = {}
        for alias, (database, schema, table) in REGISTRY[key]["datasets"].items():
            dataset = find_dataset(database, schema, table)
            if dataset is None:
                abort(404)
            if not security_manager.can_access_datasource(dataset):
                abort(403)
            datasets[alias] = dataset.id
        return jsonify(result=datasets)

    @expose("/<slug>/sources/")
    def sources(self, slug: str) -> Response:
        """Show query projections and datasource metadata available to the user."""
        definition = REGISTRY[self.resolve_key(slug)]
        datasets: dict[str, DashboardSource] = {}
        for alias, (database, schema, table) in definition["datasets"].items():
            dataset = find_dataset(database, schema, table)
            if dataset is None or not security_manager.can_access_datasource(dataset):
                datasets[alias] = {"id": None, "columns": []}
                continue
            datasets[alias] = {
                "id": dataset.id,
                "database": database,
                "schema": schema,
                "table": table,
                "columns": [
                    {"name": column.column_name, "type": column.type}
                    for column in dataset.columns
                ],
            }

        components: list[DashboardComponent] = [
            {
                **component,
                "queries": [
                    query
                    if datasets[query["dataset"]]["id"] is not None
                    else {"dataset": query["dataset"], "columns": [], "metrics": []}
                    for query in component["queries"]
                ],
            }
            for component in definition.get("components", [])
        ]
        return jsonify(result={"components": components, "datasets": datasets})
