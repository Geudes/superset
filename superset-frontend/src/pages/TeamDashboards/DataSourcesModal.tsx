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
import {
  loadDashboardSources,
  type DataSources,
  type DataSourceQuery,
  type DataSourceDataset,
} from './sources';
import {
  Button,
  Card,
  Flex,
  Loading,
  Modal,
} from '@superset-ui/core/components';
import { Typography } from '@superset-ui/core/components/Typography';
import { styled } from '@apache-superset/core/theme';
import { ensureAppRoot } from 'src/utils/pathUtils';

type SourcesRequest =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'loaded'; sources: DataSources };

const SourceCard = styled(Card)`
  overflow-wrap: anywhere;

  h3 {
    margin: 0;
    font: inherit;
    white-space: normal;
  }
`;

const FieldGroups = styled.dl`
  margin: 0;

  dt {
    font-weight: ${({ theme }) => theme.fontWeightStrong};
  }

  dd {
    margin: 0 0 ${({ theme }) => theme.marginXS}px;
  }
`;

function QuerySource({
  query,
  dataset,
}: {
  query: DataSourceQuery;
  dataset?: DataSourceDataset;
}) {
  if (dataset?.id == null) {
    return (
      <Typography.Text type="secondary">Источник недоступен</Typography.Text>
    );
  }

  const physicalName = [dataset.database, dataset.schema, dataset.table]
    .filter(Boolean)
    .join(' / ');
  const name = dataset.label || dataset.table || query.dataset;
  const columnTypes = new Map(
    dataset.columns?.map(column => [column.name, column.type]),
  );
  const exploreUrl = ensureAppRoot(
    `/explore/?datasource_type=table&datasource_id=${dataset.id}`,
  );

  return (
    <Flex vertical gap="small">
      <Flex wrap="wrap" align="baseline" gap="small">
        <Typography.Text strong>{name}</Typography.Text>
        <Typography.Link
          href={exploreUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Открыть в Explore
        </Typography.Link>
      </Flex>
      {physicalName && physicalName !== name && (
        <Typography.Text type="secondary">{physicalName}</Typography.Text>
      )}
      <FieldGroups>
        <dt>Используемые поля</dt>
        <dd>
          {query.columns.length > 0
            ? query.columns
                .map(column => {
                  const type = columnTypes.get(column);
                  return type ? `${column} (${type})` : column;
                })
                .join(', ')
            : 'Поля не указаны'}
        </dd>
        <dt>Метрики датасета</dt>
        <dd>
          {query.metrics.length > 0
            ? query.metrics.join(', ')
            : 'Не используются'}
        </dd>
      </FieldGroups>
    </Flex>
  );
}

function DataSourcesContent({ dashboardKey }: { dashboardKey: string }) {
  const [request, setRequest] = useState<SourcesRequest>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    loadDashboardSources(dashboardKey, controller.signal).then(
      sources => {
        if (!controller.signal.aborted) {
          setRequest({ status: 'loaded', sources });
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setRequest({ status: 'error' });
        }
      },
    );
    return () => controller.abort();
  }, [dashboardKey, attempt]);

  if (request.status === 'loading') {
    return (
      <div role="status" aria-label="Загрузка источников данных">
        <Loading position="inline-centered" />
      </div>
    );
  }
  if (request.status === 'error') {
    return (
      <Flex vertical align="start" gap="small">
        <Typography.Text role="alert">
          Не удалось загрузить источники данных
        </Typography.Text>
        <Button
          buttonStyle="secondary"
          onClick={() => {
            setRequest({ status: 'loading' });
            setAttempt(attempt + 1);
          }}
        >
          Повторить
        </Button>
      </Flex>
    );
  }

  const { components, datasets } = request.sources;
  if (components.length === 0) {
    return (
      <Typography.Text type="secondary">
        Источники данных не описаны
      </Typography.Text>
    );
  }
  return (
    <Flex vertical gap="middle">
      {components.map(component => (
        <SourceCard
          key={component.key}
          size="small"
          padded
          title={<h3>{component.title}</h3>}
        >
          <Flex vertical gap="middle">
            {component.queries.length === 0 && (
              <Typography.Text type="secondary">
                Источники данных не указаны
              </Typography.Text>
            )}
            {component.queries.map((query, index) => (
              <QuerySource
                key={`${query.dataset}-${index}`}
                query={query}
                dataset={datasets[query.dataset]}
              />
            ))}
          </Flex>
        </SourceCard>
      ))}
    </Flex>
  );
}

export default function DataSourcesModal({
  dashboardKey,
  show,
  onHide,
}: {
  dashboardKey: string;
  show: boolean;
  onHide: () => void;
}) {
  return (
    <Modal
      name="team-dashboard-sources"
      title="Источники данных"
      show={show}
      onHide={onHide}
      responsive
      maxWidth="680px"
      hideFooter
      destroyOnHidden
    >
      {show && (
        <DataSourcesContent key={dashboardKey} dashboardKey={dashboardKey} />
      )}
    </Modal>
  );
}
