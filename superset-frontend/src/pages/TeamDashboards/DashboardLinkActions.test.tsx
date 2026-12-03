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

import fetchMock from 'fetch-mock';
import {
  render,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import { DashboardStandaloneMode } from 'src/dashboard/util/constants';
import copyTextToClipboard from 'src/utils/copy';
import DashboardLinkActions, {
  type TeamDashboardEntry,
} from './DashboardLinkActions';

jest.mock('src/components/MessageToasts/withToasts');
jest.mock('src/utils/copy');

const toastActions = {
  addDangerToast: jest.fn(),
  addSuccessToast: jest.fn(),
  addWarningToast: jest.fn(),
  addInfoToast: jest.fn(),
};

const entry: TeamDashboardEntry = {
  key: 'user-activity',
  slug: 'daily-activity',
  title: 'Пользователи',
  description: 'Активность пользователей',
  can_edit_slug: true,
  can_catalog: true,
};

const endpoint = 'glob:*/team-dashboards/user-activity/slug/';
const sourcesEndpoint = 'glob:*/team-dashboards/user-activity/sources/';
const copy = jest.mocked(copyTextToClipboard);

beforeEach(() => {
  jest.mocked(useToasts).mockReturnValue(toastActions);
});

afterEach(() => {
  jest.clearAllMocks();
  fetchMock.clearHistory().removeRoutes();
});

async function openActions() {
  await userEvent.click(
    screen.getByRole('button', { name: 'Действия с дашбордом' }),
  );
}

test.each([
  ['Скопировать ссылку', ''],
  [
    'Скопировать полноэкранную ссылку',
    `?standalone=${DashboardStandaloneMode.Presentation}`,
  ],
])('copies the current address using %s', async (label, query) => {
  const clipboard = jest.fn();
  copy.mockImplementation(async read => clipboard(await read()));
  render(
    <DashboardLinkActions
      entry={{ ...entry, can_edit_slug: false }}
      onLinkChanged={jest.fn()}
    />,
  );

  await openActions();
  expect(
    screen.queryByRole('menuitem', { name: 'Изменить ссылку' }),
  ).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('menuitem', { name: label }));

  await waitFor(() => {
    expect(clipboard).toHaveBeenCalledWith(
      `${window.location.origin}/team-dashboards/daily-activity/${query}`,
    );
    expect(toastActions.addSuccessToast).toHaveBeenCalledWith(
      'Ссылка скопирована',
    );
  });
});

test('reports when writing the link to the clipboard fails', async () => {
  copy.mockRejectedValue(new Error('Clipboard unavailable'));
  render(<DashboardLinkActions entry={entry} onLinkChanged={jest.fn()} />);

  await openActions();
  await userEvent.click(
    screen.getByRole('menuitem', { name: 'Скопировать ссылку' }),
  );

  await waitFor(() =>
    expect(toastActions.addDangerToast).toHaveBeenCalledWith(
      'Не удалось скопировать ссылку',
    ),
  );
});

test('saves the address using the stable key after a conflicting address', async () => {
  const updated = { ...entry, slug: 'weekly-activity' };
  const onLinkChanged = jest.fn();
  fetchMock.putOnce(endpoint, 409);
  render(<DashboardLinkActions entry={entry} onLinkChanged={onLinkChanged} />);

  await openActions();
  await userEvent.click(
    screen.getByRole('menuitem', { name: 'Изменить ссылку' }),
  );

  const input = screen.getByRole('textbox', { name: 'Адрес дашборда' });
  const save = screen.getByRole('button', { name: 'Сохранить' });
  expect(input).toHaveValue(entry.slug);
  expect(input).toHaveAttribute('maxlength', '128');
  expect(save).toBeDisabled();

  await userEvent.clear(input);
  await userEvent.type(input, 'invalid slug');
  expect(save).toBeDisabled();
  await userEvent.clear(input);
  await userEvent.type(input, 'taken');
  await userEvent.click(save);
  expect(
    await screen.findByText('Этот адрес уже занят. Введите другой адрес.'),
  ).toBeInTheDocument();
  expect(onLinkChanged).not.toHaveBeenCalled();

  fetchMock.removeRoutes().put(endpoint, { result: updated });
  await userEvent.clear(input);
  await userEvent.type(input, updated.slug);
  await userEvent.click(save);

  await waitFor(() => expect(onLinkChanged).toHaveBeenCalledWith(updated));
  const request = fetchMock.callHistory.lastCall(endpoint);
  expect(request?.options?.body).toBe(JSON.stringify({ slug: updated.slug }));
  expect(toastActions.addSuccessToast).toHaveBeenCalledWith('Ссылка обновлена');
});

test('opens component sources and only shows fields for accessible datasets', async () => {
  fetchMock.get(sourcesEndpoint, {
    result: {
      components: [
        {
          key: 'calendar',
          title: 'Календарь активности',
          queries: [
            {
              dataset: 'sessions',
              columns: ['visited_at'],
              metrics: ['visits'],
            },
            {
              dataset: 'restricted',
              columns: ['restricted_field'],
              metrics: [],
            },
          ],
        },
        { key: 'filters', title: 'Фильтры', queries: [] },
      ],
      datasets: {
        sessions: {
          id: 8,
          database: 'Analytics',
          schema: 'public',
          table: 'attendance',
          columns: [{ name: 'visited_at', type: 'TIMESTAMP' }],
        },
        restricted: { id: null, table: 'restricted_table' },
      },
    },
  });
  render(
    <DashboardLinkActions
      entry={{ ...entry, can_edit_slug: false }}
      onLinkChanged={jest.fn()}
    />,
  );
  expect(fetchMock.callHistory.called(sourcesEndpoint)).toBe(false);

  await openActions();
  await userEvent.click(
    screen.getByRole('menuitem', { name: 'Источники данных' }),
  );
  expect(
    await screen.findByRole('heading', { name: 'Календарь активности' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Фильтры' })).toBeInTheDocument();
  expect(
    screen.getByText('Analytics / public / attendance'),
  ).toBeInTheDocument();
  expect(screen.getByText('visited_at (TIMESTAMP)')).toBeInTheDocument();
  expect(screen.getByText('visits')).toBeInTheDocument();
  expect(screen.getByText('Источники данных не указаны')).toBeInTheDocument();
  expect(screen.getByText('Источник недоступен')).toBeInTheDocument();
  expect(screen.queryByText('restricted_table')).not.toBeInTheDocument();
  expect(screen.queryByText('restricted_field')).not.toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Открыть в Explore' }),
  ).toHaveAttribute('href', '/explore/?datasource_type=table&datasource_id=8');
});

test('can retry loading sources and shows when no sources are described', async () => {
  fetchMock.getOnce(sourcesEndpoint, 500);
  render(<DashboardLinkActions entry={entry} onLinkChanged={jest.fn()} />);

  await openActions();
  await userEvent.click(
    screen.getByRole('menuitem', { name: 'Источники данных' }),
  );
  expect(
    await screen.findByText('Не удалось загрузить источники данных'),
  ).toBeInTheDocument();

  fetchMock.removeRoutes().get(sourcesEndpoint, {
    result: { components: [], datasets: {} },
  });
  await userEvent.click(screen.getByRole('button', { name: 'Повторить' }));

  expect(
    await screen.findByText('Источники данных не описаны'),
  ).toBeInTheDocument();
});
