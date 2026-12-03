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
from collections.abc import Iterator
from secrets import token_hex
from types import SimpleNamespace

import pytest
from flask import Flask
from flask.testing import FlaskClient
from flask_wtf.csrf import CSRFProtect, generate_csrf
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from superset.models.team_dashboard import TeamDashboardCurrentSlug, TeamDashboardSlug
from superset.views import team_dashboards, utils as view_utils
from superset.views.team_dashboards import (
    build_registry,
    DashboardDefinition,
    TeamDashboardView,
)

DASHBOARD = "/team-dashboards/user-activity"
OTHER_DASHBOARD = "/team-dashboards/other-dashboard"


@pytest.fixture
def permissions() -> set[str]:
    """Grant separate catalog, view and edit permissions for a test user."""
    return {
        "can_catalog",
        "can_view_user_activity",
        "can_view_other_dashboard",
        "can_edit_slug",
    }


@pytest.fixture
def client(
    permissions: set[str], monkeypatch: pytest.MonkeyPatch
) -> Iterator[FlaskClient]:
    """Exercise the team dashboard view with isolated slug storage."""
    engine = create_engine("sqlite://")
    TeamDashboardSlug.__table__.create(engine)
    TeamDashboardCurrentSlug.__table__.create(engine)
    app = Flask(__name__)
    app.config.update(SECRET_KEY=token_hex(32))
    CSRFProtect(app)
    app.add_url_rule("/csrf/", view_func=generate_csrf)
    other: DashboardDefinition = {
        "key": "other-dashboard",
        "title": "Other dashboard",
        "description": "",
        "datasets": {},
    }
    registry = build_registry([*team_dashboards.DEFINITIONS, other])
    monkeypatch.setattr(team_dashboards, "REGISTRY", registry)
    monkeypatch.setattr(
        team_dashboards,
        "security_manager",
        SimpleNamespace(can_access=lambda name, _view: name in permissions),
    )
    monkeypatch.setattr(
        team_dashboards, "current_user", SimpleNamespace(is_authenticated=True)
    )
    with Session(engine) as session:
        monkeypatch.setattr(team_dashboards, "db", SimpleNamespace(session=session))
        view = TeamDashboardView()
        monkeypatch.setattr(view, "render_app_template", lambda: "dashboard")
        for path, method, handler in [
            ("/entries/", "GET", view.entries),
            ("/<slug>/", "GET", view.detail),
            ("/<slug>/metadata/", "GET", view.metadata),
            ("/<key>/slug/", "PUT", view.update_slug),
            ("/<slug>/sources/", "GET", view.sources),
        ]:
            app.add_url_rule(
                f"/team-dashboards{path}",
                endpoint=f"TeamDashboardView.{handler.__name__}",
                view_func=handler,
                methods=[method],
            )
        yield app.test_client()
    engine.dispose()


@pytest.fixture
def csrf_headers(client: FlaskClient) -> dict[str, str]:
    """Get the session's CSRF header for state-changing requests."""
    response = client.get("/csrf/")
    return {"X-CSRFToken": response.get_data(as_text=True)}


def test_rename_keeps_module_and_previous_fullscreen_urls(
    client: FlaskClient, csrf_headers: dict[str, str]
) -> None:
    """Keep immutable lookup identity and preserve old links across renames."""
    for slug in ("first-link", "current-link"):
        response = client.put(
            f"{DASHBOARD}/slug/", json={"slug": slug}, headers=csrf_headers
        )
        assert response.status_code == 200
        assert response.json["result"]["slug"] == slug
    assert client.get("/team-dashboards/entries/").json["result"][0]["slug"] == (
        "current-link"
    )
    for slug in ("user-activity", "first-link"):
        metadata = client.get(f"/team-dashboards/{slug}/metadata/").json["result"]
        assert metadata["key"] == "user-activity"
        assert metadata["slug"] == "current-link"
        params = "?standalone=4&filter=one&filter=two"
        response = client.get(f"/team-dashboards/{slug}/{params}")
        assert response.status_code == 302
        assert response.location == f"/team-dashboards/current-link/{params}"
    assert client.get("/team-dashboards/current-link/").status_code == 200


def test_rename_reserves_other_dashboards_and_historical_aliases(
    client: FlaskClient, csrf_headers: dict[str, str]
) -> None:
    """Allow an owner to reclaim its own URL and block conflicting names."""
    for slug in ("report", "renamed-report"):
        assert (
            client.put(
                f"{DASHBOARD}/slug/", json={"slug": slug}, headers=csrf_headers
            ).status_code
            == 200
        )
    for slug in ("user-activity", "report", "renamed-report"):
        assert (
            client.put(
                f"{OTHER_DASHBOARD}/slug/", json={"slug": slug}, headers=csrf_headers
            ).status_code
            == 409
        )
    assert (
        client.put(
            f"{DASHBOARD}/slug/", json={"slug": "report"}, headers=csrf_headers
        ).status_code
        == 200
    )


def test_new_module_key_cannot_take_a_shared_slug(
    client: FlaskClient,
    csrf_headers: dict[str, str],
    permissions: set[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep an old alias usable if a later deployment registers the same key."""
    for slug in ("future-dashboard", "current-link"):
        response = client.put(
            f"{DASHBOARD}/slug/", json={"slug": slug}, headers=csrf_headers
        )
        assert response.status_code == 200
    future: DashboardDefinition = {
        "key": "future-dashboard",
        "title": "Future dashboard",
        "description": "",
        "datasets": {},
    }
    monkeypatch.setitem(team_dashboards.REGISTRY, future["key"], future)
    permissions.add("can_view_future_dashboard")

    prior = "/team-dashboards/future-dashboard"
    assert client.get(f"{prior}/metadata/").json["result"]["key"] == "user-activity"
    assert client.get(f"{prior}/").location == "/team-dashboards/current-link/"
    entries = client.get("/team-dashboards/entries/").json["result"]
    assert future["key"] not in {entry["key"] for entry in entries}
    response = client.put(
        f"{prior}/slug/", json={"slug": "alternate-link"}, headers=csrf_headers
    )
    assert response.status_code == 409
    response = client.put(
        f"{DASHBOARD}/slug/", json={"slug": future["key"]}, headers=csrf_headers
    )
    assert response.status_code == 200
    permissions.remove("can_view_user_activity")
    assert client.get(f"{prior}/metadata/").status_code == 403


@pytest.mark.parametrize("slug", ["entries", "Upper", "../path", "a--b", "a" * 129, ""])
def test_rename_rejects_invalid_slugs(
    client: FlaskClient, csrf_headers: dict[str, str], slug: str
) -> None:
    """Reject URL segments outside the documented format."""
    response = client.put(
        f"{DASHBOARD}/slug/", json={"slug": slug}, headers=csrf_headers
    )
    assert response.status_code == 400


def test_catalog_view_and_edit_permissions_are_distinct(
    client: FlaskClient, csrf_headers: dict[str, str], permissions: set[str]
) -> None:
    """Allow direct viewers to read metadata independently of catalog and edit."""
    permissions.difference_update({"can_catalog", "can_edit_slug"})
    assert client.get("/team-dashboards/entries/").status_code == 403
    metadata = client.get(f"{DASHBOARD}/metadata/").json["result"]
    assert metadata["can_catalog"] is False
    assert metadata["can_edit_slug"] is False
    response = client.put(
        f"{DASHBOARD}/slug/", json={"slug": "report"}, headers=csrf_headers
    )
    assert response.status_code == 403
    permissions.remove("can_view_user_activity")
    permissions.add("can_edit_slug")
    assert client.get(f"{DASHBOARD}/metadata/").status_code == 403
    response = client.put(
        f"{DASHBOARD}/slug/", json={"slug": "report"}, headers=csrf_headers
    )
    assert response.status_code == 403


def test_rename_requires_csrf_token(client: FlaskClient) -> None:
    """Reject a state-changing request without the standard CSRF header."""
    assert client.put(f"{DASHBOARD}/slug/", json={"slug": "report"}).status_code == 400
    metadata = client.get(f"{DASHBOARD}/metadata/").json["result"]
    assert metadata["slug"] == "user-activity"


def test_anonymous_detail_uses_app_login_and_preserves_fullscreen(
    client: FlaskClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Keep the saved presentation URL when login is required."""
    monkeypatch.setattr(
        team_dashboards, "current_user", SimpleNamespace(is_authenticated=False)
    )
    monkeypatch.setattr(
        view_utils, "appbuilder", SimpleNamespace(get_url_for_login="/login/")
    )
    response = client.get(f"{DASHBOARD}/?standalone=4")
    assert response.status_code == 302
    assert (
        response.location
        == "/login/?next=%2Fteam-dashboards%2Fuser-activity%2F%3Fstandalone%3D4"
    )
    assert client.get(f"{DASHBOARD}/metadata/").status_code == 401
    assert client.get(f"{DASHBOARD}/sources/").status_code == 401
    assert client.get("/team-dashboards/entries/").status_code == 401


def test_sources_only_reveal_fields_for_accessible_datasets(
    client: FlaskClient, permissions: set[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Redact both dataset metadata and query fields for an inaccessible source."""
    readable = SimpleNamespace(
        id=1, columns=[SimpleNamespace(column_name="page_id", type="INTEGER")]
    )
    denied = SimpleNamespace(id=2)
    datasets = {"pages": readable, "members": denied}
    monkeypatch.setattr(
        team_dashboards, "find_dataset", lambda _db, _schema, table: datasets.get(table)
    )
    monkeypatch.setattr(
        team_dashboards.security_manager,
        "can_access_datasource",
        lambda dataset: dataset is readable,
        raising=False,
    )
    queries = [
        {"dataset": "pages", "columns": ["page_id"], "metrics": ["views"]},
        {"dataset": "members", "columns": ["member_name"], "metrics": ["total"]},
        {"dataset": "pending", "columns": ["new_field"], "metrics": []},
    ]
    monkeypatch.setitem(
        team_dashboards.REGISTRY,
        "other-dashboard",
        {
            **team_dashboards.REGISTRY["other-dashboard"],
            "datasets": {
                alias: ("Database", "analytics", alias)
                for alias in ("pages", "members", "pending")
            },
            "components": [{"key": "table", "title": "Table", "queries": queries}],
        },
    )

    response = client.get(f"{OTHER_DASHBOARD}/sources/")
    assert response.status_code == 200
    result = response.json["result"]
    assert result["datasets"] == {
        "pages": {
            "id": 1,
            "database": "Database",
            "schema": "analytics",
            "table": "pages",
            "columns": [{"name": "page_id", "type": "INTEGER"}],
        },
        "members": {"id": None, "columns": []},
        "pending": {"id": None, "columns": []},
    }
    assert result["components"][0]["queries"] == [
        queries[0],
        {"dataset": "members", "columns": [], "metrics": []},
        {"dataset": "pending", "columns": [], "metrics": []},
    ]
    permissions.remove("can_view_other_dashboard")
    assert client.get(f"{OTHER_DASHBOARD}/sources/").status_code == 403


def test_sources_accept_dashboard_without_connected_datasets(
    client: FlaskClient,
) -> None:
    """A dashboard can be registered before its data is connected."""
    response = client.get(f"{OTHER_DASHBOARD}/sources/")
    assert response.status_code == 200
    assert response.json["result"] == {"components": [], "datasets": {}}


def test_registry_rejects_unknown_query_dataset_alias() -> None:
    """Require each query's alias to exist in the dashboard definition."""
    definition: DashboardDefinition = {
        "key": "example",
        "title": "Example",
        "description": "",
        "datasets": {},
        "components": [
            {
                "key": "component",
                "title": "Component",
                "queries": [{"dataset": "missing", "columns": [], "metrics": []}],
            }
        ],
    }
    with pytest.raises(ValueError, match="Unknown dataset alias in example: missing"):
        build_registry([definition])
