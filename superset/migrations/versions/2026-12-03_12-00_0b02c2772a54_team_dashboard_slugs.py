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
"""Store team dashboard URL slugs.

Revision ID: 0b02c2772a54
Revises: 4b2a8c9d3e1f
Create Date: 2026-12-03 12:00:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "0b02c2772a54"
down_revision = "4b2a8c9d3e1f"


def upgrade() -> None:
    """Create slug reservations and current slug pointers."""
    op.create_table(
        "team_dashboard_slugs",
        sa.Column("slug", sa.String(128), primary_key=True),
        sa.Column("dashboard_key", sa.String(128), nullable=False),
    )
    op.create_table(
        "team_dashboard_current_slugs",
        sa.Column("dashboard_key", sa.String(128), primary_key=True),
        sa.Column(
            "slug",
            sa.String(128),
            sa.ForeignKey("team_dashboard_slugs.slug"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    """Remove team dashboard slug storage."""
    op.drop_table("team_dashboard_current_slugs")
    op.drop_table("team_dashboard_slugs")
