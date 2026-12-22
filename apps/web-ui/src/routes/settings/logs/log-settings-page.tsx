/**
 * Settings › System › Logs › Log settings: how much is written, and what goes out to `docker logs`.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { HIDDEN_LOG_NAMES, type DockerLogLevel, type HiddenLogName } from '@nebulahome/contracts';
import {
  AppIcon,
  buttonFace,
  ChoiceChips,
  FormMessage,
  GroupLabel,
  SaveBar,
  Segmented,
  Snippet,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { defineMessage, text, type Message } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { SettingsPage, SettingsRow, SettingsSection } from '@/routes/settings/settings-ui';
import { durationLabel } from '@/settings/setting-choices';
import { useSettingsDraft } from '@/settings/use-settings-draft';

/** The settings the page changes. */
const KEYS = {
  written: 'history.logs.min_level',
  goesOut: 'logs.docker.level',
  hidden: 'logs.docker.hidden',
} as const;

/** How much is written, from the least: the level saved from, its name and what it means. */
const WRITTEN: readonly {
  readonly level: number;
  readonly name: Message;
  readonly note: Message;
}[] = [
  {
    level: 40,
    name: defineMessage('logs.settings.written.problems', 'Problems'),
    note: defineMessage('logs.settings.written.problemsNote', 'Errors and warnings alone.'),
  },
  {
    level: 30,
    name: defineMessage('logs.settings.written.normal', 'Normal'),
    note: defineMessage(
      'logs.settings.written.normalNote',
      'Errors, warnings and what each service does.',
    ),
  },
  {
    level: 20,
    name: defineMessage('logs.settings.written.everything', 'Everything'),
    note: defineMessage(
      'logs.settings.written.everythingNote',
      'Every step of every service: many more lines, and more room on the disk.',
    ),
  },
];

/** What can go out. */
const GOES_OUT: readonly { readonly value: DockerLogLevel; readonly name: Message }[] = [
  { value: 'errors', name: defineMessage('logs.settings.goesOut.errors', 'Errors') },
  { value: 'problems', name: defineMessage('logs.settings.goesOut.problems', 'Problems') },
  { value: 'everything', name: defineMessage('logs.settings.goesOut.everything', 'Everything') },
];

/** The kinds of names that can be hidden. */
const HIDDEN_NAMES: Readonly<Record<HiddenLogName, Message>> = {
  lock: defineMessage('logs.settings.hidden.locks', 'Locks'),
  camera: defineMessage('logs.settings.hidden.cameras', 'Cameras'),
  position: defineMessage('logs.settings.hidden.positions', 'Positions'),
  calendar: defineMessage('logs.settings.hidden.calendars', 'Calendars'),
};

/** Made-up lines, one for each choice to change. Never a real one: this page is no log. */
const EXAMPLES: readonly {
  readonly level: 'ERROR' | 'WARN' | 'INFO';
  readonly line: string;
  readonly entity: string;
  readonly kind?: HiddenLogName;
}[] = [
  { level: 'ERROR', line: '[shelly][ERROR] Socket did not open', entity: 'switch.garage' },
  { level: 'WARN', line: '[matter][WARN] No answer', entity: 'lock.front_door', kind: 'lock' },
  { level: 'WARN', line: '[core][WARN] Frame lost', entity: 'camera.garden', kind: 'camera' },
  { level: 'INFO', line: '[core][INFO] Automation run', entity: 'automation.lights' },
];

/**
 * What `docker logs` would show of the examples.
 *
 * @param goesOut - What goes out.
 * @param hidden - The kinds of names hidden.
 * @returns The lines.
 */
function exampleOf(goesOut: DockerLogLevel, hidden: readonly string[]): string {
  return EXAMPLES.filter(
    ({ level }) =>
      goesOut === 'everything' || level === 'ERROR' || (goesOut === 'problems' && level === 'WARN'),
  )
    .map(({ line, entity, kind }) => {
      const shown =
        kind !== undefined && hidden.includes(kind)
          ? `${entity.split('.')[0] ?? ''}.[hidden]`
          : entity;

      return `${line} {"entityId":"${shown}"}`;
    })
    .join('\n');
}

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function LogSettingsPage() {
  const { t } = useTranslation();
  const canWrite = useSession((state) => state.can('settings:write'));
  const { isPending, loadError, effective, draft, error, isBusy, edit, discard, save } =
    useSettingsDraft();
  const count = Object.keys(draft).length;
  const level = Number(effective.get(KEYS.written) ?? 30);
  // A level set by hand between two choices reads as the one that saves at least as much.
  const written = WRITTEN.find((each) => each.level <= level) ?? WRITTEN[2];
  const goesOut =
    GOES_OUT.find(({ value }) => value === effective.get(KEYS.goesOut))?.value ?? 'problems';
  const stored = effective.get(KEYS.hidden);
  const hidden = HIDDEN_LOG_NAMES.filter((name) => Array.isArray(stored) && stored.includes(name));
  const days = effective.get('history.logs.retention_days');

  return (
    <SettingsPage
      path="/settings/system/logs"
      sub={{
        title: t('logs.settings.title', 'Log settings'),
        description: t(
          'logs.settings.line',
          'How much is written, and what goes out to docker logs.',
        ),
        icon: 'sliders-horizontal',
      }}
    >
      {isPending ? (
        <p className="text-ui text-foreground-subtle">{t('common.loading', 'Loading…')}</p>
      ) : null}
      {loadError === null ? null : <FormMessage>{toMessage(loadError)}</FormMessage>}

      {isPending || loadError !== null ? null : (
        <>
          <SettingsSection label={t('logs.settings.saved', 'Saved logs')}>
            <SettingsRow
              searchId={KEYS.written}
              title={t('logs.settings.howMuch', 'How much to write')}
              note={written === undefined ? undefined : text(written.note)}
              control={
                <Segmented
                  label={t('logs.settings.howMuch', 'How much to write')}
                  disabled={!canWrite}
                  options={WRITTEN.map((each) => ({
                    value: String(each.level),
                    label: text(each.name),
                  }))}
                  value={String(written?.level ?? 30)}
                  onChange={(next) => {
                    edit(KEYS.written, Number(next));
                  }}
                />
              }
            />
            <SettingsRow
              title={
                typeof days === 'number'
                  ? t('logs.settings.keptFor', 'Kept for {{span}}', { span: durationLabel(days) })
                  : t('logs.settings.keptForever', 'Kept for good')
              }
              note={t('logs.settings.keptNote', 'Set with the rest of the history, in Retention.')}
              control={
                <Link
                  to="/settings/data/retention?highlight=history.logs.retention_days"
                  className={buttonFace({ variant: 'ghost', size: 'compact' })}
                >
                  {t('logs.settings.openRetention', 'Open Retention')}
                </Link>
              }
            />
          </SettingsSection>

          <SettingsSection label={<span translate="no">docker logs</span>}>
            <SettingsRow
              searchId={KEYS.goesOut}
              title={t('logs.settings.goesOut.title', 'What goes out')}
              note={t(
                'logs.settings.goesOut.note',
                'Anyone who can read this container’s output sees it.',
              )}
              control={
                <Segmented
                  label={t('logs.settings.goesOut.title', 'What goes out')}
                  disabled={!canWrite}
                  options={GOES_OUT.map(({ value, name }) => ({ value, label: text(name) }))}
                  value={goesOut}
                  onChange={(next) => {
                    edit(KEYS.goesOut, next);
                  }}
                />
              }
            />
            <SettingsRow
              searchId={KEYS.hidden}
              title={t('logs.settings.hidden.title', 'Hide the names of')}
              note={t('logs.settings.hidden.note', 'Only here. The Logs page still shows them.')}
              control={
                <ChoiceChips
                  label={t('logs.settings.hidden.title', 'Hide the names of')}
                  options={HIDDEN_LOG_NAMES.map((name) => ({
                    value: name,
                    label: text(HIDDEN_NAMES[name]),
                  }))}
                  value={hidden}
                  onChange={(next) => {
                    if (canWrite) {
                      edit(KEYS.hidden, next);
                    }
                  }}
                />
              }
            />
            <SettingsRow
              title={t('logs.settings.secrets', 'Passwords, tokens and keys')}
              note={t(
                'logs.settings.secretsNote',
                'Taken out wherever they are recognised, in the saved logs too.',
              )}
              control={
                <span className="flex items-center gap-2 text-ui-sm text-foreground-muted">
                  <AppIcon id="lock" size={14} />
                  {t('logs.settings.alwaysHidden', 'Always hidden')}
                </span>
              }
            />
            <div className="flex flex-col gap-2.5 border-t border-border py-3.5">
              <GroupLabel>{t('logs.settings.example', 'How it looks')}</GroupLabel>
              <Snippet code={exampleOf(goesOut, hidden)} />
            </div>
          </SettingsSection>
        </>
      )}

      {count > 0 ? (
        <SaveBar count={count} error={error} onDiscard={discard} onSave={save} isBusy={isBusy} />
      ) : null}
    </SettingsPage>
  );
}
