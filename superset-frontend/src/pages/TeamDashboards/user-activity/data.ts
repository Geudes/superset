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

import { SupersetClient } from '@superset-ui/core';
import { loadDashboardSources, type DataSources } from '../sources';

export type Row = {
  user_id: number;
  dashboard_id: number;
  session_id?: number;
  Пользователь: string;
  Дашборд: string;
  'Рабочая область': string;
  'Последняя страница'?: string;
  'Дата последней активности': string | number | null;
  'Время сессии'?: number;
};

async function rows(sources: DataSources, alias: 'sessions' | 'access') {
  const id = sources.datasets[alias]?.id;
  if (id == null) throw new Error('Датасет недоступен');
  // Widgets share these rows. Derive the projection from the same
  // declarations shown in the catalog's data sources dialog.
  const fields = Array.from(
    new Set(
      sources.components.flatMap(component =>
        component.queries
          .filter(query => query.dataset === alias)
          .flatMap(query => query.columns),
      ),
    ),
  );
  if (!fields.length) throw new Error('Не указаны поля источника данных');
  const all: Row[] = [];
  const keys =
    alias === 'sessions' ? ['session_id'] : ['user_id', 'dashboard_id'];
  for (;;) {
    const { json } = await SupersetClient.post({
      endpoint: '/api/v1/chart/data',
      jsonPayload: {
        datasource: { type: 'table', id },
        result_format: 'json',
        result_type: 'full',
        queries: [
          {
            columns: fields,
            metrics: [],
            orderby: keys.map(k => [k, true]),
            row_limit: 1000,
            row_offset: all.length,
            filters: [],
          },
        ],
      },
    });
    const page = json.result[0];
    if (page.error || !Array.isArray(page.data))
      throw new Error('Ошибка запроса');
    if (!page.data.length) return all;
    all.push(...page.data);
  }
}

export async function loadActivity(dashboardKey: string) {
  const result = await loadDashboardSources(dashboardKey);
  const [sessions, access] = await Promise.all([
    rows(result, 'sessions'),
    rows(result, 'access'),
  ]);
  return { sessions, access };
}
