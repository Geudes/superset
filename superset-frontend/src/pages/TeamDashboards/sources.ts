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

export type DataSourceQuery = {
  dataset: string;
  columns: string[];
  metrics: string[];
};

export type DataSourceDataset = {
  id: number | null;
  database?: string;
  schema?: string;
  table?: string;
  label?: string;
  columns?: { name: string; type: string | null }[];
};

export type DataSources = {
  components: { key: string; title: string; queries: DataSourceQuery[] }[];
  datasets: Record<string, DataSourceDataset>;
};

export async function loadDashboardSources(
  key: string,
  signal?: AbortSignal,
): Promise<DataSources> {
  const { json } = await SupersetClient.get({
    endpoint: `/team-dashboards/${encodeURIComponent(key)}/sources/`,
    signal,
  });
  return json.result;
}
