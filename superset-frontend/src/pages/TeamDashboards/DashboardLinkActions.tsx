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

import { useState } from 'react';
import { SupersetClient } from '@superset-ui/core';
import {
  Button,
  Dropdown,
  Form,
  Input,
  Modal,
  type MenuItem,
} from '@superset-ui/core/components';
import { Icons } from '@superset-ui/core/components/Icons';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import { DashboardStandaloneMode } from 'src/dashboard/util/constants';
import copyTextToClipboard from 'src/utils/copy';
import { ensureAppRoot } from 'src/utils/pathUtils';
import DataSourcesModal from './DataSourcesModal';

export type TeamDashboardEntry = {
  key: string;
  slug: string;
  title: string;
  description: string;
  can_edit_slug: boolean;
  can_catalog: boolean;
};

interface DashboardLinkActionsProps {
  entry: TeamDashboardEntry;
  onLinkChanged: (entry: TeamDashboardEntry) => void;
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 128;
const SLUG_FORMAT_HINT =
  'Латинские строчные буквы, цифры и дефисы между ними. До 128 символов.';

/** Build a path relative to the application router. */
export function getTeamDashboardPath(slug: string, fullscreen = false) {
  const path = `/team-dashboards/${encodeURIComponent(slug)}/`;
  return fullscreen
    ? `${path}?standalone=${DashboardStandaloneMode.Presentation}`
    : path;
}

function getSaveError(error: unknown) {
  switch (error instanceof Response ? error.status : undefined) {
    case 400:
      return 'Этот адрес недопустим. Введите другой адрес.';
    case 403:
      return 'У вас нет разрешения на изменение ссылки.';
    case 409:
      return 'Этот адрес уже занят. Введите другой адрес.';
    default:
      return 'Не удалось сохранить ссылку. Повторите попытку.';
  }
}

export default function DashboardLinkActions({
  entry,
  onLinkChanged,
}: DashboardLinkActionsProps) {
  const { addDangerToast, addSuccessToast } = useToasts();
  const fieldId = `team-dashboard-slug-${entry.key}`;
  const [editing, setEditing] = useState(false);
  const [viewingSources, setViewingSources] = useState(false);
  const [draft, setDraft] = useState(entry.slug);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const nextSlug = draft.trim();
  const canSave =
    nextSlug.length <= MAX_SLUG_LENGTH &&
    SLUG_PATTERN.test(nextSlug) &&
    nextSlug !== entry.slug;

  async function copyLink(fullscreen = false) {
    const path = ensureAppRoot(getTeamDashboardPath(entry.slug, fullscreen));
    try {
      await copyTextToClipboard(() =>
        Promise.resolve(new URL(path, window.location.origin).href),
      );
      addSuccessToast('Ссылка скопирована');
    } catch {
      addDangerToast('Не удалось скопировать ссылку');
    }
  }

  async function saveLink() {
    if (!canSave || saving) {
      return;
    }
    setSaving(true);
    setError('');
    let updated: TeamDashboardEntry;
    try {
      const { json } = await SupersetClient.put({
        endpoint: `/team-dashboards/${encodeURIComponent(entry.key)}/slug/`,
        jsonPayload: { slug: nextSlug },
      });
      updated = json.result;
    } catch (requestError) {
      setError(getSaveError(requestError));
      return;
    } finally {
      setSaving(false);
    }
    setEditing(false);
    onLinkChanged(updated);
    addSuccessToast('Ссылка обновлена');
  }

  const items: MenuItem[] = [
    {
      key: 'data-sources',
      icon: <Icons.DatabaseOutlined aria-hidden="true" />,
      label: 'Источники данных',
      onClick: () => setViewingSources(true),
    },
    {
      key: 'copy-link',
      icon: <Icons.CopyOutlined aria-hidden="true" />,
      label: 'Скопировать ссылку',
      onClick: () => copyLink(),
    },
    {
      key: 'copy-fullscreen-link',
      icon: <Icons.FullscreenOutlined aria-hidden="true" />,
      label: 'Скопировать полноэкранную ссылку',
      onClick: () => copyLink(true),
    },
  ];

  if (entry.can_edit_slug) {
    items.push({
      key: 'edit-link',
      icon: <Icons.EditOutlined aria-hidden="true" />,
      label: 'Изменить ссылку',
      onClick: () => {
        setDraft(entry.slug);
        setError('');
        setEditing(true);
      },
    });
  }

  return (
    <>
      <Dropdown menu={{ items }} trigger={['click']}>
        <Button
          aria-label="Действия с дашбордом"
          buttonSize="xsmall"
          buttonStyle="link"
          data-test="team-dashboard-link-actions"
        >
          <Icons.MoreOutlined iconSize="xl" />
        </Button>
      </Dropdown>
      <DataSourcesModal
        dashboardKey={entry.key}
        show={viewingSources}
        onHide={() => setViewingSources(false)}
      />
      <Modal
        title="Изменить ссылку"
        show={editing}
        onHide={() => {
          if (!saving) {
            setEditing(false);
          }
        }}
        onHandledPrimaryAction={saveLink}
        primaryButtonName="Сохранить"
        primaryButtonLoading={saving}
        disablePrimaryButton={!canSave || saving}
        closable={!saving}
        maskClosable={false}
        destroyOnHidden
      >
        <Form layout="vertical">
          <Form.Item
            label="Адрес дашборда"
            htmlFor={fieldId}
            help={
              <span id={`${fieldId}-help`}>{error || SLUG_FORMAT_HINT}</span>
            }
            validateStatus={error ? 'error' : undefined}
          >
            <Input
              id={fieldId}
              aria-describedby={`${fieldId}-help`}
              aria-invalid={Boolean(error)}
              spellCheck={false}
              maxLength={MAX_SLUG_LENGTH}
              showCount
              disabled={saving}
              value={draft}
              onChange={event => {
                setDraft(event.target.value);
                setError('');
              }}
              onPressEnter={event => {
                event.preventDefault();
                saveLink();
              }}
            />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
