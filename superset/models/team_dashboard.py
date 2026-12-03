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
"""Persistent URL slugs for code-defined team dashboards."""

from flask_appbuilder import Model
from sqlalchemy import Column, ForeignKey, String

SLUG_LENGTH = 128


class TeamDashboardSlug(Model):  # pylint: disable=too-few-public-methods
    """Reserve each previously shared slug for its registered dashboard."""

    __tablename__ = "team_dashboard_slugs"

    slug = Column(String(SLUG_LENGTH), primary_key=True)
    dashboard_key = Column(String(SLUG_LENGTH), nullable=False)


class TeamDashboardCurrentSlug(Model):  # pylint: disable=too-few-public-methods
    """Point to the current slug for a dashboard with a custom URL."""

    __tablename__ = "team_dashboard_current_slugs"

    dashboard_key = Column(String(SLUG_LENGTH), primary_key=True)
    slug = Column(
        String(SLUG_LENGTH), ForeignKey("team_dashboard_slugs.slug"), nullable=False
    )
