/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Link, useHistory } from 'react-router-dom';
import { styled } from '@apache-superset/core/theme';
import { SupersetClient } from '@superset-ui/core';
import {
  EmptyState,
  ImageLoader,
  ListViewCard,
  Loading,
} from '@superset-ui/core/components';
import SubMenu from 'src/features/home/SubMenu';
import type { BootstrapUser } from 'src/types/bootstrapTypes';
import { assetUrl } from 'src/utils/assetUrl';
import { findPermission } from 'src/utils/findPermission';
import { CardStyles } from 'src/views/CRUD/utils';
import DashboardLinkActions, {
  getTeamDashboardPath,
  type TeamDashboardEntry,
} from './DashboardLinkActions';

const DashboardGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 300px));
  gap: ${({ theme }) => theme.marginMD}px;
  padding: ${({ theme }) => theme.paddingLG}px;
`;

const fallbackImage = assetUrl(
  '/static/assets/images/dashboard-card-fallback.svg',
);

function TeamDashboardCard({
  entry,
  onLinkChanged,
}: {
  entry: TeamDashboardEntry;
  onLinkChanged: (entry: TeamDashboardEntry) => void;
}) {
  const history = useHistory();
  const path = getTeamDashboardPath(entry.slug);

  return (
    <CardStyles
      data-test="team-dashboard-card"
      onClick={event => {
        const { target, currentTarget } = event;
        if (
          target instanceof Element &&
          currentTarget.contains(target) &&
          !target.closest('a, button')
        ) {
          history.push(path);
        }
      }}
    >
      <ListViewCard
        title={<Link to={path}>{entry.title}</Link>}
        description={entry.description}
        cover={
          <ImageLoader
            src=""
            fallback={fallbackImage}
            position="top"
            aria-hidden="true"
          />
        }
        actions={
          <ListViewCard.Actions>
            <DashboardLinkActions entry={entry} onLinkChanged={onLinkChanged} />
          </ListViewCard.Actions>
        }
      />
    </CardStyles>
  );
}

export default function Catalog() {
  const roles = useSelector(
    (state: { user?: BootstrapUser }) => state.user?.roles,
  );
  const canBrowseDashboards = findPermission('can_read', 'Dashboard', roles);
  const [entries, setEntries] = useState<TeamDashboardEntry[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    SupersetClient.get({
      endpoint: '/team-dashboards/entries/',
      signal: request.signal,
    }).then(
      ({ json }) => {
        if (!request.signal.aborted) {
          setEntries(json.result);
        }
      },
      () => {
        if (!request.signal.aborted) {
          setFailed(true);
        }
      },
    );
    return () => request.abort();
  }, [attempt]);

  function updateEntry(updated: TeamDashboardEntry) {
    setEntries(current =>
      current?.map(entry => (entry.key === updated.key ? updated : entry)),
    );
  }

  return (
    <main>
      <SubMenu
        name="Дашборды команды"
        tabs={
          canBrowseDashboards
            ? [
                {
                  name: 'dashboards',
                  label: 'Дашборды',
                  url: '/dashboard/list/',
                  usesRouter: true,
                },
              ]
            : undefined
        }
      />
      {failed && (
        <EmptyState
          title="Не удалось загрузить каталог"
          description=""
          image="empty-dashboard.svg"
          buttonText="Повторить"
          buttonAction={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        />
      )}
      {!entries && !failed && <Loading position="inline-centered" />}
      {entries?.length === 0 && (
        <EmptyState
          title="Нет доступных дашбордов"
          description=""
          image="empty-dashboard.svg"
        />
      )}
      {!!entries?.length && (
        <DashboardGrid>
          {entries.map(entry => (
            <TeamDashboardCard
              key={entry.key}
              entry={entry}
              onLinkChanged={updateEntry}
            />
          ))}
        </DashboardGrid>
      )}
    </main>
  );
}
