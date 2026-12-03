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

import { useEffect, useMemo, useState } from 'react';
import { Input } from '@superset-ui/core/components/Input';
import type { TeamDashboardPageProps } from '../Detail';
import Search from './search.svg';
import Expand from './expand.svg';
import { loadActivity, Row } from './data';
import './style.css';

const dimensions = ['Пользователь', 'Дашборд', 'Рабочая область'] as const;
const headers = [
  ...dimensions,
  'Последняя открытая страница',
  'Последняя активность',
  'Время сессии',
];
const week = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const dayKey = (date: Date) => date.toISOString().slice(0, 10);
const stamp = (row: Row) =>
  new Date(row['Дата последней активности'] ?? 0).getTime();
const dayOf = (row: Row) => dayKey(new Date(stamp(row) + 3 * 3600000));
const clock = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
function duration(seconds?: number) {
  if (seconds == null) return '—';
  return [
    Math.floor(seconds / 3600) && Math.floor(seconds / 3600) + ' ч',
    Math.floor((seconds % 3600) / 60) &&
      Math.floor((seconds % 3600) / 60) + ' мин',
    (seconds % 60 || !seconds) && (seconds % 60) + ' сек',
  ]
    .filter(Boolean)
    .join(' ');
}
function Calendar({
  end,
  active,
  selected,
  choose,
}: {
  end: string;
  active: Set<string>;
  selected: string;
  choose: (s: string) => void;
}) {
  return (
    <section aria-label="Календарь активности" className="ua-calendar">
      {[-2, -1, 0].map(offset => {
        const last = new Date(end + 'T00:00:00Z');
        const month = new Date(
          Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + offset, 1),
        );
        const count = new Date(
          Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0),
        ).getUTCDate();
        return (
          <div key={offset}>
            <h2>
              {month.toLocaleDateString('ru-RU', {
                month: 'long',
                timeZone: 'UTC',
              })}
            </h2>
            <div className="ua-grid">
              {week.map(d => (
                <span key={d}>{d}</span>
              ))}
              {Array.from({ length: count }, (_, i) => {
                const key = dayKey(new Date(+month + i * 86400000));
                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={key}
                    title={key}
                    aria-pressed={selected === key}
                    style={
                      !i
                        ? { gridColumnStart: ((month.getUTCDay() + 6) % 7) + 1 }
                        : undefined
                    }
                    className={active.has(key) ? 'active' : ''}
                    onClick={() => choose(key === selected ? '' : key)}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

export default function UserActivity({ dashboardKey }: TeamDashboardPageProps) {
  const [data, setData] = useState<{ sessions: Row[]; access: Row[] }>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(['', '', '']);
  const [date, setDate] = useState('');
  const [inactive, setInactive] = useState('');
  useEffect(() => {
    let live = true;
    setError(false);
    loadActivity(dashboardKey).then(
      d => {
        if (live) setData(d);
      },
      () => {
        if (live) setError(true);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt, dashboardKey]);
  const view = useMemo(() => {
    if (!data) return null;
    const match = (r: Row) =>
      dimensions.every((k, i) => !filters[i] || r[k] === filters[i]);
    const sessions = data.sessions.filter(match);
    const access = data.access.filter(match);
    const days = new Set(sessions.map(dayOf));
    const period = sessions.filter(r => !date || dayOf(r) === date);
    const users = new Set(period.map(r => r.user_id)),
      dashboards = new Set(period.map(r => r.dashboard_id));
    const counts = [
      new Set(
        access
          .filter(r => !dashboards.has(r.dashboard_id))
          .map(r => r.dashboard_id),
      ).size,
      new Set(access.filter(r => !users.has(r.user_id)).map(r => r.user_id))
        .size,
    ];
    const rows = inactive
      ? access.filter(r =>
          inactive === 'users'
            ? !users.has(r.user_id)
            : !dashboards.has(r.dashboard_id),
        )
      : period;
    const needle = search.trim().toLocaleLowerCase('ru');
    return {
      days,
      counts,
      end:
        data.sessions.reduce(
          (end, r) => (dayOf(r) > end ? dayOf(r) : end),
          '',
        ) || dayKey(new Date()),
      rows: rows
        .filter(r =>
          [...dimensions.map(k => r[k]), r['Последняя страница'] || '']
            .join(' ')
            .toLocaleLowerCase('ru')
            .includes(needle),
        )
        .sort((a, b) => stamp(b) - stamp(a)),
    };
  }, [data, filters, date, inactive, search]);
  return (
    <main className="ua-page">
      <h1>Пользователи</h1>
      {error ? (
        <p role="alert">
          Не удалось загрузить данные.{' '}
          <button onClick={() => retry(attempt + 1)}>Повторить</button>
        </p>
      ) : !data || !view ? (
        <p role="status">Загрузка…</p>
      ) : (
        <>
          <Calendar
            end={view.end}
            active={view.days}
            selected={date}
            choose={setDate}
          />
          <div className="ua-tools">
            {['Неактивные дашборды', 'Неактивные пользователи'].map(
              (name, i) => {
                const key = i ? 'users' : 'dashboards';
                return (
                  <button
                    key={key}
                    className="ua-pill"
                    aria-pressed={inactive === key}
                    onClick={() => setInactive(inactive === key ? '' : key)}
                  >
                    {name} <span>• {view.counts[i]}</span>
                  </button>
                );
              },
            )}
            <Input
              className="ua-search"
              aria-label="Поиск"
              placeholder="Поиск"
              value={search}
              onChange={e => setSearch(e.target.value)}
              suffix={<Search aria-hidden />}
            />
            {dimensions.map((name, i) => (
              <label className="ua-select" key={name}>
                <select
                  aria-label={name}
                  value={filters[i]}
                  onChange={e =>
                    setFilters(
                      filters.map((v, j) => (j === i ? e.target.value : v)),
                    )
                  }
                >
                  <option value="">{name}</option>
                  {Array.from(
                    new Set(
                      data.access.concat(data.sessions).map(r => r[name]),
                    ),
                  )
                    .sort()
                    .map(v => (
                      <option key={v}>{v}</option>
                    ))}
                </select>
                <Expand aria-hidden />
              </label>
            ))}
          </div>
          <div className="ua-table">
            <table>
              <thead>
                <tr>
                  {headers.map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.rows.map(r => (
                  <tr key={r.session_id ?? r.user_id + '-' + r.dashboard_id}>
                    {dimensions.map(k => (
                      <td key={k}>{r[k]}</td>
                    ))}
                    <td>{r['Последняя страница'] || '—'}</td>
                    <td>
                      {r['Дата последней активности'] == null
                        ? '—'
                        : clock.format(stamp(r))}
                    </td>
                    <td>{duration(r['Время сессии'])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!view.rows.length && <p>Нет данных по выбранным условиям</p>}
          </div>
        </>
      )}
    </main>
  );
}
