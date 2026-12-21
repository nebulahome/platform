/**
 * A location's fields: its connection by kind - a folder of this machine, an SMB share, an NFS
 * export, an FTP server, the rarely changed settings (SMB domain and version, NFS version) folded
 * away, the address they make under them - and what it keeps, which Add and Edit share.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  NFS_VERSIONS,
  SMB_VERSIONS,
  type BackupFrequency,
  type BackupLocationView,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  cn,
  Collapse,
  Segmented,
  SelectField,
  Stepper,
  Switch,
  TextField,
} from '@nebulahome/ui';

import { retentionSummary } from '@/backup/estimates';
import { isSavedPasswordKept, targetOf, type LocationForm } from '@/backup/location-form';
import { retentionThatFits } from '@/backup/space';
import { PasswordField } from '@/components/password-field';
import { absoluteTime } from '@/lib/format-time';
import { targetText } from '@/routes/settings/backup-text';
import { FolderBrowserDialog } from '@/routes/settings/folder-browser-dialog';

/** What the fields need. */
export type LocationFieldsProps = {
  readonly form: LocationForm;
  readonly onChange: (change: Partial<LocationForm>) => void;

  /** The saved location, whose password an empty field keeps; null for a new one. */
  readonly location: BackupLocationView | null;

  /** Why the server turned the user down, from the last check. */
  readonly passwordError?: string | undefined;
};

/**
 * The address the fields make, as the card shows it.
 *
 * @param form - The form.
 * @returns The address.
 */
export function addressOf(form: LocationForm): string {
  const target = targetOf(form);

  return targetText({
    target:
      target.kind === 'smb' || target.kind === 'ftp' ? { ...target, hasPassword: false } : target,
  });
}

/**
 * Renders the fields of the form's kind.
 *
 * @param props - See {@link LocationFieldsProps}.
 * @returns The fields.
 */
export function LocationFields(props: LocationFieldsProps) {
  const { t } = useTranslation();
  const { form, onChange, location, passwordError } = props;
  const [isMoreOpen, setMoreOpen] = useState(false);
  const [isBrowsing, setBrowsing] = useState(false);
  const isKept = isSavedPasswordKept(form, location);
  const wasSaved =
    location !== null &&
    (location.target.kind === 'smb' || location.target.kind === 'ftp') &&
    location.target.hasPassword;

  /**
   * A text field bound to one of the form's fields.
   *
   * @param key - The field.
   * @param label - Its label.
   * @param options - Its type, placeholder and hint.
   * @param options.type - The input's type.
   * @param options.placeholder - What the empty field shows.
   * @param options.hint - A line under it.
   * @returns The field.
   */
  const field = (
    key: 'path' | 'host' | 'share' | 'exportPath' | 'username' | 'domain' | 'port',
    label: string,
    options: { type?: string; placeholder?: string; hint?: ReactNode } = {},
  ): ReactNode => (
    <TextField
      label={label}
      size="medium"
      value={form[key]}
      type={options.type ?? 'text'}
      placeholder={options.placeholder}
      hint={options.hint}
      autoComplete="off"
      onChange={(event) => {
        onChange({ [key]: event.target.value });
      }}
    />
  );
  const server = field('host', t('backup.location.server', 'Server'), {
    placeholder: '192.168.1.20',
    hint: t(
      'backup.connect.serverHint',
      "The server's IP address or DNS name. Names ending in .local do not work inside the container.",
    ),
  });
  const madeIfMissing = t('backup.connect.madeIfMissing', 'Made if it is not there yet.');
  const credentials = (
    <div className="grid gap-3 sm:grid-cols-2">
      {field('username', t('backup.location.user', 'User'))}
      <PasswordField
        label={t('backup.location.password', 'Password')}
        size="medium"
        value={form.password}
        hasRules={false}
        autoComplete="new-password"
        required={wasSaved && !isKept && form.username.trim() !== ''}
        error={passwordError}
        hint={
          isKept
            ? t('backup.location.keepPassword', 'Leave empty to keep the saved one.')
            : wasSaved && form.username.trim() !== ''
              ? t(
                  'backup.connect.retypePassword',
                  'Type the password again: the server or the user changed.',
                )
              : undefined
        }
        onChange={(password) => {
          onChange({ password });
        }}
      />
    </div>
  );

  /**
   * The fold of the settings rarely changed.
   *
   * @param label - What it holds.
   * @param children - Them.
   * @returns The fold.
   */
  const more = (label: string, children: ReactNode): ReactNode => (
    <div className="flex flex-col gap-3">
      <Button
        variant="bare"
        size="compact"
        className="self-start"
        aria-expanded={isMoreOpen}
        onClick={() => {
          setMoreOpen((open) => !open);
        }}
      >
        <AppIcon
          id="chevron-right"
          size={14}
          className={cn(
            'transition-transform duration-200 motion-reduce:transition-none',
            isMoreOpen && 'rotate-90',
          )}
        />
        {label}
      </Button>
      <Collapse isOpen={isMoreOpen} className="flex flex-col gap-3">
        {children}
      </Collapse>
    </div>
  );
  /**
   * A version's name in the list: "Agree with the server", or the protocol and its number.
   *
   * @param version - The version.
   * @param prefix - The protocol: SMB, NFS.
   * @returns The name.
   */
  const versionLabel = (version: string, prefix: string): string =>
    version === 'auto'
      ? t('backup.location.autoVersion', 'Agree with the server')
      : `${prefix} ${version}`;

  const fields: Record<LocationForm['kind'], ReactNode> = {
    local: (
      <div className="flex items-end gap-2">
        <div className="grow">
          {field('path', t('backup.location.folder', 'Folder'), {
            placeholder: '/mnt/usb/backups',
          })}
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            setBrowsing(true);
          }}
        >
          {t('backup.location.browse', 'Browse…')}
        </Button>
      </div>
    ),
    smb: (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          {server}
          {field('share', t('backup.location.share', 'Share'), { placeholder: 'backups' })}
        </div>
        {field('path', t('backup.location.folderInShare', 'Folder in the share'), {
          placeholder: 'nebulahome',
          hint: madeIfMissing,
        })}
        {credentials}
        {more(
          t('backup.connect.smbMore', 'Domain and SMB version'),
          <div className="grid gap-3 sm:grid-cols-2">
            {field('domain', t('backup.location.domain', 'Domain'), {
              placeholder: t('backup.location.optional', 'Optional'),
            })}
            <SelectField
              label={t('backup.location.smbVersion', 'SMB version')}
              size="medium"
              value={form.smbVersion}
              options={SMB_VERSIONS.map((version) => ({
                value: version,
                label: versionLabel(version, 'SMB'),
              }))}
              onChange={(value) => {
                onChange({ smbVersion: value as LocationForm['smbVersion'] });
              }}
            />
          </div>,
        )}
      </>
    ),
    nfs: (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          {server}
          {field('exportPath', t('backup.location.export', 'Export'), {
            placeholder: '/volume1/backups',
          })}
        </div>
        {field('path', t('backup.location.folderInExport', 'Folder in the export'), {
          placeholder: 'nebulahome',
          hint: madeIfMissing,
        })}
        {more(
          t('backup.connect.nfsMore', 'NFS version'),
          <SelectField
            label={t('backup.location.nfsVersion', 'NFS version')}
            size="medium"
            value={form.nfsVersion}
            options={NFS_VERSIONS.map((version) => ({
              value: version,
              label: versionLabel(version, 'NFS'),
            }))}
            onChange={(value) => {
              onChange({ nfsVersion: value as LocationForm['nfsVersion'] });
            }}
          />,
        )}
      </>
    ),
    ftp: (
      <>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          {server}
          {field('port', t('backup.location.port', 'Port'), {
            type: 'number',
            placeholder: form.security === 'implicit' ? '990' : '21',
          })}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-ui font-medium text-foreground">
            {t('backup.location.security', 'Security')}
          </span>
          <Segmented
            label={t('backup.location.security', 'Security')}
            value={form.security}
            options={[
              { value: 'explicit', label: 'TLS (FTPS)' },
              { value: 'implicit', label: t('backup.location.implicitTls', 'Implicit TLS') },
              { value: 'none', label: t('backup.location.noSecurity', 'None') },
            ]}
            onChange={(value) => {
              onChange({ security: value });
            }}
          />
        </div>
        {form.security === 'none' ? null : (
          <div className="flex items-center justify-between gap-4">
            <span className="text-ui text-foreground">
              {t('backup.location.selfSigned', 'Accept a self-signed certificate')}
            </span>
            <Switch
              label={t('backup.location.selfSigned', 'Accept a self-signed certificate')}
              isOn={form.allowSelfSigned}
              onChange={(isOn) => {
                onChange({ allowSelfSigned: isOn });
              }}
            />
          </div>
        )}
        {field('path', t('backup.location.folderOnServer', 'Folder on the server'), {
          placeholder: 'backups/nebulahome',
          hint: madeIfMissing,
        })}
        {credentials}
      </>
    ),
  };

  return (
    <div className="flex flex-col gap-4">
      {fields[form.kind]}
      <p className="flex min-w-0 items-center gap-2 text-ui-sm text-foreground-subtle">
        <AppIcon id="link" size={14} className="shrink-0" />
        <span className="truncate font-mono text-mono-caption">{addressOf(form)}</span>
      </p>
      <FolderBrowserDialog
        isOpen={isBrowsing}
        start={form.path === '' ? '/mnt' : form.path}
        onClose={() => {
          setBrowsing(false);
        }}
        onChoose={(path) => {
          onChange({ path });
          setBrowsing(false);
        }}
      />
    </div>
  );
}

/** What the Keep fields need. */
export type KeepFieldsProps = {
  readonly form: LocationForm;
  readonly onChange: (change: Partial<LocationForm>) => void;
  readonly frequency: BackupFrequency;

  /** The size a backup is expected to have; null before anything is known. */
  readonly each: number | null;

  /** How many backups the location's room holds, the one being written included; null unknown. */
  readonly slots: number | null;

  /** When the next backup is written, for the switch's line; null when none is planned. */
  readonly nextRunAt: Date | null;

  /** How many backups are there already, to say they join the list, and which of them go. */
  readonly archiveCount: number;
};

/** The most a location may keep, backups or days, as the server takes it. */
const MOST_KEPT = 3650;

/**
 * Renders what a location keeps, and whether backups are written there: the kind of retention
 * and how many, with what that comes to. More than fits is said, and never lowered here: keeping
 * fewer removes backups that are there, which is the owner's to choose.
 *
 * @param props - See {@link KeepFieldsProps}.
 * @returns The fields.
 */
export function KeepFields(props: KeepFieldsProps) {
  const { t } = useTranslation();
  const { form, onChange, frequency, each, slots, nextRunAt, archiveCount } = props;
  const mode = form.retentionMode;
  const value = form.retentionValue;
  const most =
    slots === null
      ? MOST_KEPT
      : retentionThatFits({ mode, value: MOST_KEPT }, slots, frequency).value;
  // With the one being written, what is over the number goes; by days, only the clean-up knows.
  const removed = mode === 'count' ? Math.max(0, archiveCount + 1 - value) : 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-ui font-medium text-foreground">
          {t('backup.location.keep', 'Keep')}
        </span>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label={t('backup.location.keepBy', 'Keep backups by')}
            value={mode}
            options={[
              { value: 'count', label: t('backup.location.theLast', 'The last') },
              { value: 'days', label: t('backup.location.theLastDays', 'The last days') },
            ]}
            onChange={(next) => {
              onChange({ retentionMode: next });
            }}
          />
          <Stepper
            size="field"
            className="w-42"
            label={t('backup.location.keep', 'Keep')}
            isLabelHidden
            value={value}
            min={1}
            max={MOST_KEPT}
            step={1}
            format={(count) =>
              mode === 'count'
                ? t('backup.keep.backups', {
                    count,
                    defaultValue_one: '{{count}} backup',
                    defaultValue_other: '{{count}} backups',
                  })
                : t('backup.keep.days', {
                    count,
                    defaultValue_one: '{{count}} day',
                    defaultValue_other: '{{count}} days',
                  })
            }
            onChange={(next) => {
              onChange({ retentionValue: next });
            }}
          />
        </div>
        <span className="text-caption text-foreground-subtle">
          {t('backup.location.estimate', '{{summary}} (estimate)', {
            summary: retentionSummary({ mode, value }, frequency, each),
          })}
        </span>
        {value > most ? (
          <span className="text-caption text-warning">
            {t(
              'backup.keep.mostThatFits',
              '{{count}} is the most that fits: with room for the one being written, more would not.',
              { count: most },
            )}
          </span>
        ) : null}
        {removed > 0 && form.isEnabled ? (
          <span className="text-caption text-warning">
            {t('backup.keep.removes', {
              count: removed,
              there: archiveCount,
              defaultValue_one:
                'There are {{there}} backups there already: the next one removes the oldest.',
              defaultValue_other:
                'There are {{there}} backups there already: the next one removes the {{count}} oldest.',
            })}
          </span>
        ) : archiveCount > 0 && mode === 'days' && form.isEnabled ? (
          <span className="text-caption text-warning">
            {t('backup.keep.removesOlder', {
              count: value,
              defaultValue_one:
                'Those there already that are older than {{count}} day go with the next backup.',
              defaultValue_other:
                'Those there already that are older than {{count}} days go with the next backup.',
            })}
          </span>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="flex flex-col gap-0.5">
          <span className="text-ui text-foreground">
            {t('backup.location.writeHere', 'Write backups here')}
          </span>
          {nextRunAt === null ? null : (
            <span className="text-caption text-foreground-subtle">
              {t('backup.keep.writeHereNote', 'From the next backup on, {{when}}.', {
                when: absoluteTime(nextRunAt),
              })}
              {archiveCount === 0
                ? ''
                : ` ${t('backup.keep.alreadyJoin', {
                    count: archiveCount,
                    defaultValue_one: 'The {{count}} already there joins its list.',
                    defaultValue_other: 'The {{count}} already there join its list.',
                  })}`}
            </span>
          )}
        </span>
        <Switch
          label={t('backup.location.writeHere', 'Write backups here')}
          isOn={form.isEnabled}
          onChange={(isOn) => {
            onChange({ isEnabled: isOn });
          }}
        />
      </div>
    </div>
  );
}
