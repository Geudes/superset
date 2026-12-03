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

import { lazy, useEffect, useMemo, useState } from 'react';
import { Link, useHistory, useLocation, useParams } from 'react-router-dom';
import { styled } from '@apache-superset/core/theme';
import { SupersetClient } from '@superset-ui/core';
import { Button, Loading } from '@superset-ui/core/components';
import { DashboardStandaloneMode } from 'src/dashboard/util/constants';
import DashboardLinkActions, {
  getTeamDashboardPath,
  type TeamDashboardEntry,
} from './DashboardLinkActions';

const Toolbar = styled.header`
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  align-items: center;
  gap: ${({ theme }) => theme.sizeUnit * 2}px;
  padding: ${({ theme }) => theme.sizeUnit * 3}px
    ${({ theme }) => theme.sizeUnit * 6}px;
  background: ${({ theme }) => theme.colorBgContainer};
  border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  nav {
    display: flex;
    align-items: center;
    gap: ${({ theme }) => theme.sizeUnit * 2}px;
    overflow-wrap: anywhere;
  }
`;

export type TeamDashboardPageProps = {
  dashboardKey: string;
};

export default function Detail() {
  const { slug } = useParams<{ slug: string }>();
  const history = useHistory();
  const { search } = useLocation();
  const [entry, setEntry] = useState<TeamDashboardEntry>();
  const [failure, setFailure] = useState<{ slug: string; message: string }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    SupersetClient.get({
      endpoint: `/team-dashboards/${encodeURIComponent(slug)}/metadata/`,
    }).then(
      ({ json }) => {
        if (!active) return;
        const current: TeamDashboardEntry = json.result;
        if (current.slug !== slug) {
          history.replace({
            ...history.location,
            pathname: getTeamDashboardPath(current.slug),
          });
        }
        setEntry(current);
      },
      error => {
        if (active) {
          setEntry(undefined);
          setFailure({
            slug,
            message:
              error.status === 403
                ? 'Нет доступа к дашборду'
                : 'Не удалось открыть дашборд',
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [slug, attempt, history]);

  const moduleKey = entry?.key;
  const Page = useMemo(
    () => moduleKey && lazy(() => import(`./${moduleKey}/index.tsx`)),
    [moduleKey],
  );
  if (!entry || entry.slug !== slug || !Page) {
    if (failure?.slug === slug) {
      return (
        <section role="alert">
          <p>{failure.message}</p>
          <Button
            onClick={() => {
              setFailure(undefined);
              setAttempt(attempt + 1);
            }}
          >
            Повторить
          </Button>
        </section>
      );
    }
    return <Loading />;
  }
  const presentation =
    Number(new URLSearchParams(search).get('standalone')) ===
    DashboardStandaloneMode.Presentation;

  return (
    <>
      {!presentation && (
        <Toolbar data-test="team-dashboard-toolbar">
          <nav aria-label="Путь к дашборду">
            {entry.can_catalog && (
              <>
                <Link to="/team-dashboards/">Дашборды команды</Link>
                <span aria-hidden="true">/</span>
              </>
            )}
            <span aria-current="page">{entry.title}</span>
          </nav>
          <DashboardLinkActions
            entry={entry}
            onLinkChanged={updated => {
              setEntry(updated);
              history.replace({
                ...history.location,
                pathname: getTeamDashboardPath(updated.slug),
              });
            }}
          />
        </Toolbar>
      )}
      <Page dashboardKey={entry.key} />
    </>
  );
}
