/**
 * Checking a location as its fields are filled in: reach the server, sign in (or mount, or find
 * the folder), write a small file and remove it - each a row that turns as it goes. It runs on its
 * own 800 ms after the fields last changed and say enough, a newer check cancelling an older one,
 * and again on "Check again". A location may be added only once the check passed for the fields
 * as they are.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BackupLocationTestResult, BackupTargetInput } from '@nebulahome/contracts';
import { Button, CheckList, type CheckListItem } from '@nebulahome/ui';

import { testBackupLocation } from '@/backup/api';
import { isConnectionComplete, targetOf, type LocationForm } from '@/backup/location-form';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';

/** How long the fields must rest before they are checked. */
const SETTLE_MS = 800;

/** A check's state, for the fields it was run with. */
export type ConnectionCheckState = {
  /** The answer, or null while it runs or before it first runs. */
  readonly result: BackupLocationTestResult | null;

  /** Why the check itself could not be made: the API refused it. */
  readonly failure: string | null;
  readonly isRunning: boolean;

  /** Whether the last answer passed, for the fields as they are now. */
  readonly isPassed: boolean;

  /** Why the server turned the user down, for the password field. */
  readonly passwordError: string | undefined;

  /** Runs the check again now. */
  readonly again: () => void;
};

/**
 * What identifies the fields a check is for: the target and the password typed.
 *
 * @param form - The form.
 * @returns The key.
 */
function keyOf(form: LocationForm): string {
  return JSON.stringify([targetOf(form), form.password]);
}

/**
 * Checks the location the form describes, as it changes.
 *
 * @param form - The form.
 * @param locationId - The saved location, whose password an empty field keeps.
 * @param isEnabled - Whether to check at all: only on the step that shows it.
 * @returns See {@link ConnectionCheckState}.
 */
export function useConnectionCheck(
  form: LocationForm,
  locationId: string | null,
  isEnabled = true,
): ConnectionCheckState {
  const key = keyOf(form);
  const isComplete = isConnectionComplete(form);
  const [answer, setAnswer] = useState<{
    readonly key: string;
    readonly result: BackupLocationTestResult | null;
    readonly failure: string | null;
  } | null>(null);
  const [runningKey, setRunningKey] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const ranRound = useRef(0);

  useEffect(() => {
    if (!isEnabled || !isComplete) {
      return undefined;
    }

    const controller = new AbortController();
    // "Check again" runs at once; a change of the fields waits for them to rest.
    const isForced = round !== ranRound.current;

    ranRound.current = round;

    const timer = globalThis.setTimeout(
      () => {
        setRunningKey(key);
        testBackupLocation(
          {
            // The key holds the target the fields make, as it was when they came to rest.
            target: (JSON.parse(key) as [BackupTargetInput, string])[0],
            ...(locationId === null ? {} : { locationId }),
          },
          controller.signal,
        ).then(
          (result) => {
            setAnswer({ key, result, failure: null });
            setRunningKey(null);
          },
          (error: unknown) => {
            if (!controller.signal.aborted) {
              setAnswer({ key, result: null, failure: toMessage(error) });
              setRunningKey(null);
            }
          },
        );
      },
      isForced ? 0 : SETTLE_MS,
    );

    return () => {
      globalThis.clearTimeout(timer);
      controller.abort();
    };
  }, [key, isComplete, isEnabled, locationId, round]);

  const current = answer?.key === key ? answer : null;
  const authenticate = current?.result?.steps.find((step) => step.id === 'authenticate');

  return {
    result: current?.result ?? null,
    failure: current?.failure ?? null,
    isRunning: runningKey === key || (isEnabled && isComplete && current === null),
    isPassed: current?.result?.isReachable === true,
    passwordError:
      authenticate?.status === 'failed' && (form.kind === 'smb' || form.kind === 'ftp')
        ? (authenticate.message ?? undefined)
        : undefined,
    /** Runs the check again now. */
    again: () => {
      setAnswer(null);
      setRound((count) => count + 1);
    },
  };
}

/** What the list needs. */
export type ConnectionCheckProps = {
  readonly form: LocationForm;
  readonly check: ConnectionCheckState;

  /** The size a backup is expected to have, to warn of a location with little room. */
  readonly each: number | null;
};

/**
 * Renders the check.
 *
 * @param props - See {@link ConnectionCheckProps}.
 * @returns The list, or nothing before the fields say enough.
 */
export function ConnectionCheck(props: ConnectionCheckProps) {
  const { t } = useTranslation();
  const { form, check, each } = props;

  if (!isConnectionComplete(form)) {
    return null;
  }

  const { result } = check;
  const host = form.host.trim();
  const user = form.username.trim();
  /**
   * How a step stands: running or waiting before the answer, then as the answer says.
   *
   * @param id - The step.
   * @param index - Where it is in the list.
   * @returns Its status.
   */
  const statusOf = (
    id: 'reach' | 'authenticate' | 'write',
    index: number,
  ): CheckListItem['status'] => {
    if (result === null) {
      return check.isRunning ? (index === 0 ? 'running' : 'pending') : 'pending';
    }

    const step = result.steps.find((each) => each.id === id);

    return step === undefined || step.status === 'skipped'
      ? 'pending'
      : step.status === 'ok'
        ? 'ok'
        : 'failed';
  };

  /**
   * One step's row.
   *
   * @param id - The step.
   * @param index - Where it is in the list.
   * @param labels - Its label before and after it passed.
   * @param labels.ahead - Before.
   * @param labels.done - After.
   * @returns The row.
   */
  const row = (
    id: 'reach' | 'authenticate' | 'write',
    index: number,
    labels: { readonly ahead: string; readonly done: string },
  ): CheckListItem => {
    const status = statusOf(id, index);
    const step = result?.steps.find((each) => each.id === id);
    // Why one failed is a sentence, not a fact: it goes under the list, where it has room.
    const detail =
      step?.status === 'skipped'
        ? t('ui.checkList.pending', 'not tried')
        : (step?.detail ?? undefined);

    return {
      id,
      label: status === 'ok' ? labels.done : labels.ahead,
      status,
      ...(detail === undefined ? {} : { detail }),
    };
  };

  const items: CheckListItem[] =
    form.kind === 'local'
      ? [
          row('reach', 0, {
            ahead: t('backup.connect.folder', 'Find {{path}}', { path: form.path.trim() }),
            done: t('backup.connect.found', 'Found {{path}}', { path: form.path.trim() }),
          }),
          row('write', 1, {
            ahead: t('backup.connect.write', 'Write a small file and remove it'),
            done: t('backup.connect.wrote', 'Wrote a small file and removed it'),
          }),
        ]
      : [
          row('reach', 0, {
            ahead: t('backup.connect.reach', 'Reach {{host}}', { host }),
            done: t('backup.connect.reached', 'Reached {{host}}', { host }),
          }),
          row(
            'authenticate',
            1,
            form.kind === 'nfs'
              ? {
                  ahead: t('backup.connect.mount', 'Mount {{export}}', {
                    export: form.exportPath.trim(),
                  }),
                  done: t('backup.connect.mounted', 'Mounted {{export}}', {
                    export: form.exportPath.trim(),
                  }),
                }
              : user === ''
                ? {
                    ahead: t('backup.connect.signInGuest', 'Sign in as a guest'),
                    done: t('backup.connect.signInGuest', 'Sign in as a guest'),
                  }
                : {
                    ahead: t('backup.connect.signIn', 'Sign in as {{user}}', { user }),
                    done: t('backup.connect.signedIn', 'Signed in as {{user}}', { user }),
                  },
          ),
          row('write', 2, {
            ahead: t('backup.connect.write', 'Write a small file and remove it'),
            done: t('backup.connect.wrote', 'Wrote a small file and removed it'),
          }),
        ];
  const isFailed = check.failure !== null || (result !== null && !result.isReachable);
  const why = check.failure ?? result?.message ?? null;
  // Room for fewer than two more backups is worth a word.
  const roomFor =
    result?.freeBytes != null && each !== null && each > 0 && result.freeBytes < 2 * each
      ? Math.floor(result.freeBytes / each)
      : null;

  return (
    <CheckList
      title={
        isFailed
          ? t('backup.connect.failed', 'The check did not pass')
          : result === null
            ? t('backup.connect.checking', 'Checking…')
            : form.kind === 'local'
              ? t('backup.connect.folderChecked', 'Folder checked')
              : t('backup.connect.checked', 'Connection checked')
      }
      tone={isFailed ? 'danger' : 'neutral'}
      action={
        <Button variant="ghost" size="compact" isBusy={check.isRunning} onClick={check.again}>
          {t('backup.connect.again', 'Check again')}
        </Button>
      }
      items={items}
      {...(result?.isReachable === true
        ? {
            footer: (
              <span>
                {result.freeBytes === null
                  ? t('backup.connect.freeUnknown', 'Free space unknown')
                  : t('backup.connect.free', '{{free}} free of {{total}}', {
                      free: formatBytes(result.freeBytes),
                      total: result.totalBytes === null ? '?' : formatBytes(result.totalBytes),
                    })}
                {' · '}
                {result.archiveCount === null || result.archiveCount === 0
                  ? t('backup.connect.none', 'No backups there yet')
                  : t('backup.location.already', {
                      count: result.archiveCount,
                      defaultValue_one: '{{count}} backup there already',
                      defaultValue_other: '{{count}} backups there already',
                    })}
                {roomFor === null ? null : (
                  <span className="text-warning">
                    {' · '}
                    {t('backup.space.roomFor', {
                      count: roomFor,
                      defaultValue_one: 'room for {{count}} more',
                      defaultValue_other: 'room for {{count}} more',
                    })}
                  </span>
                )}
              </span>
            ),
          }
        : why === null
          ? {}
          : { footer: <span className="break-words text-danger">{why}</span> })}
    />
  );
}
