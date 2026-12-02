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
import { createMemoryHistory } from 'history';
import mockState from 'spec/fixtures/mockState';
import { DashboardStandaloneMode } from 'src/dashboard/util/constants';
import type { RootState } from 'src/dashboard/types';
import { hydrateDashboard, HYDRATE_DASHBOARD } from './hydrate';

test.each([
  [DashboardStandaloneMode.HideNav, true],
  [DashboardStandaloneMode.Presentation, false],
])(
  'hydrates standalone=%s with edit mode %s when an editor requests edit=true',
  (mode, expectedEditMode) => {
    const originalUrl = window.location.href;
    const search = `?standalone=${mode}&edit=true`;
    window.history.replaceState(null, '', search);
    const dispatch = jest.fn();
    const state = {
      ...mockState,
      user: {
        ...mockState.user,
        roles: { Admin: [['can_write', 'Dashboard']] },
      },
    } as unknown as RootState;
    const dashboard = {
      ...mockState.dashboardInfo,
      dashboard_title: 'Test dashboard',
      url: '/superset/dashboard/1234/',
      thumbnail_url: null,
      published: true,
      changed_by_name: 'John Doe',
      changed_on: '2021-04-27T18:12:38.952304',
      charts: [],
      roles: [],
      metadata: {},
      position_data: null,
    };
    try {
      hydrateDashboard({
        history: createMemoryHistory({ initialEntries: [search] }),
        dashboard,
        charts: [],
        dataMask: {},
        activeTabs: null,
        chartStates: null,
      })(dispatch, () => state);
      expect(dispatch).toHaveBeenCalledWith({
        type: HYDRATE_DASHBOARD,
        data: expect.objectContaining({
          dashboardInfo: expect.objectContaining({ dash_edit_perm: true }),
          dashboardState: expect.objectContaining({
            editMode: expectedEditMode,
          }),
        }),
      });
    } finally {
      window.history.replaceState(null, '', originalUrl);
    }
  },
);
