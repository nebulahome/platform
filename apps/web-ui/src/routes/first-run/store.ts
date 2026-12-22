/**
 * Where the first run is, and what has been typed and chosen so far.
 *
 * Kept outside the screens for three reasons: changing the language draws them again from nothing;
 * the frame round them - its title, its steps, its sky - follows them; and the end of the setup
 * outlives the session's own state, which is signed in the moment the account exists.
 */
import { create } from 'zustand';

import {
  BACKUP_HEADER_MAX_BYTES,
  backupKeyFileSchema,
  HOUSE_RADIUS_DEFAULT,
  type BackupFirstRunCheck,
  type BackupPhase,
} from '@nebulahome/contracts';
import { isMotionReduced } from '@nebulahome/ui';

import {
  checkFirstRunArchive,
  fetchMaintenance,
  startFirstRunRestore,
  uploadFirstRunArchive,
} from '@/backup/api';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';
import type { HousePosition } from '@/lib/house-position';
import { BROWSER_ZONE } from '@/lib/time-zones';
import { PASS_MS } from '@/routes/first-run/star-motion';

/** The screens: a new house on the left, one brought back on the right. */
export type FirstRunScreen =
  'welcome' | 'account' | 'house' | 'ready' | 'files' | 'restoring' | 'restored';

/** What has been typed so far. */
export type FirstRunDraft = {
  readonly displayName: string;
  readonly username: string;
  readonly isUsernameEdited: boolean;
  readonly password: string;
  readonly homeName: string;

  /** Where the house is; null until a town is picked, the map clicked or the coordinates typed. */
  readonly position: HousePosition | null;

  /** The town it is in, as its field says. */
  readonly town: string;

  /** Whether the house moved since: the town is asked again. */
  readonly isTownStale: boolean;
  readonly radius: number;
  readonly timeZone: string;
  readonly units: 'metric' | 'imperial';
};

/** The backup chosen, and what its first bytes said. */
export type ChosenBackup = {
  readonly file: File;
  readonly check:
    | { readonly kind: 'checking' }
    | { readonly kind: 'found'; readonly facts: BackupFirstRunCheck }
    | { readonly kind: 'not-a-backup' | 'unreadable' }
    | { readonly kind: 'failed'; readonly message: string };
};

/** The key file chosen: its text and the key's id, or null for a file that is no key. */
export type ChosenKey = { readonly text: string; readonly keyId: string | null };

/** What the first run holds. */
export type FirstRunState = {
  readonly screen: FirstRunScreen;
  readonly draft: FirstRunDraft;

  /** Whether the map could not be had: the machine is without internet. */
  readonly isMapAway: boolean;

  /**
   * Whether the first run stays on screen though the account exists: from before it is made until
   * somebody comes in.
   */
  readonly isHeld: boolean;

  /** Whether one is passing through the sky, into the application. */
  readonly isLeaving: boolean;

  readonly backup: ChosenBackup | null;
  readonly key: ChosenKey | null;

  /** How much of the file has left, from 0 to 1. */
  readonly sent: number;

  /** The name the file has on the machine, once there: it is not sent twice. */
  readonly archiveName: string | null;

  /** The restore under way. */
  readonly runId: string | null;

  /** The last the machine said of how far it was: where it stopped, once it has. */
  readonly reached: { readonly phase: BackupPhase | null; readonly percent: number | null } | null;

  /** Why the restore stopped, and what can be done about it; null while it goes on. */
  readonly stopped: {
    readonly message: string;

    /** Whether trying again makes sense. */
    readonly canRetry: boolean;

    /** Whether the machine is as it was before. */
    readonly isUndone: boolean;
  } | null;

  /** What the server wants known of a restore that worked. */
  readonly warning: string | null;
};

/**
 * The units a browser's language suggests: the United States and a few others measure in
 * Fahrenheit.
 *
 * @param language - The browser's language tag.
 * @returns Imperial for those, metric for the rest.
 */
export function unitsFor(language: string): 'metric' | 'imperial' {
  return ['en-US', 'en-LR', 'my-MM'].includes(language) ? 'imperial' : 'metric';
}

/**
 * Suggests a username from the name someone typed.
 *
 * A convenience, not a constraint: the field stays editable, and the suggestion stops the moment
 * the person edits it themselves.
 *
 * @param displayName - What they typed as their name.
 * @returns A username that satisfies the API's pattern.
 */
export function toUsername(displayName: string): string {
  return displayName
    .toLowerCase()
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .replaceAll(/[^a-z0-9._-]+/g, '.')
    .replaceAll(/^[.]+|[.]+$/g, '')
    .slice(0, 64);
}

/**
 * The first run as it opens, with what the browser can suggest.
 *
 * @returns The state.
 */
function initial(): FirstRunState {
  return {
    screen: 'welcome',
    draft: {
      displayName: '',
      username: '',
      isUsernameEdited: false,
      password: '',
      homeName: '',
      position: null,
      town: '',
      isTownStale: false,
      radius: HOUSE_RADIUS_DEFAULT,
      timeZone: BROWSER_ZONE,
      units: unitsFor(globalThis.navigator.language),
    },
    isMapAway: false,
    isHeld: false,
    isLeaving: false,
    backup: null,
    key: null,
    sent: 0,
    archiveName: null,
    runId: null,
    reached: null,
    stopped: null,
    warning: null,
  };
}

/** The largest file read as a key: one is a few hundred bytes, and a backup may be dropped here. */
const KEY_MAX_BYTES = 65_536;

/** The first run. */
export const useFirstRun = create<FirstRunState>(initial);

/**
 * Goes to a screen.
 *
 * @param screen - Which.
 */
export function goTo(screen: FirstRunScreen): void {
  useFirstRun.setState({ screen });
}

/**
 * Keeps what was typed.
 *
 * @param changes - The fields that changed.
 */
export function edit(changes: Partial<FirstRunDraft>): void {
  useFirstRun.setState((state) => ({ draft: { ...state.draft, ...changes } }));
}

/** Forgets everything typed and chosen, the password first among it, and opens from the start. */
export function resetFirstRun(): void {
  useFirstRun.setState(initial());
}

/** Passes through the sky into the application, which is there already. */
export function comeIn(): void {
  useFirstRun.setState({ isLeaving: true });
  setTimeout(resetFirstRun, isMotionReduced() ? 0 : PASS_MS);
}

/**
 * Reads a file's first bytes as the server takes them.
 *
 * @param file - The file.
 * @returns Them, in base64.
 */
async function headOf(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    /** Hands over what follows the comma of `data:…;base64,…`. */
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? (reader.result.split(',')[1] ?? '') : '');
    };
    /** Says the file could not be read. */
    reader.onerror = () => {
      reject(reader.error ?? new Error('The file could not be read'));
    };
    reader.readAsDataURL(file.slice(0, BACKUP_HEADER_MAX_BYTES));
  });
}

/**
 * Takes the backup somebody chose, and has the server say what it is from its first bytes.
 *
 * @param file - The file.
 */
export async function chooseBackup(file: File): Promise<void> {
  // Another file: the one sent by an earlier try is not it.
  useFirstRun.setState({ backup: { file, check: { kind: 'checking' } }, archiveName: null });

  let check: ChosenBackup['check'];

  try {
    check = { kind: 'found', facts: await checkFirstRunArchive(await headOf(file)) };
  } catch (error: unknown) {
    const reason = isApiError(error) ? error.details['reason'] : undefined;

    check =
      reason === 'not-a-backup' || reason === 'unreadable'
        ? { kind: reason }
        : { kind: 'failed', message: toMessage(error) };
  }

  // Dropped for another meanwhile: the answer is about a file nobody asks of any more.
  if (useFirstRun.getState().backup?.file === file) {
    useFirstRun.setState({ backup: { file, check } });
  }
}

/** The file chosen last as the key: one read later is not taken for it. */
let lastKeyFile: File | null = null;

/**
 * Takes the key file somebody chose. It is read here, and sent only with the restore.
 *
 * @param file - The file.
 */
export async function chooseKey(file: File): Promise<void> {
  let key: ChosenKey = { text: '', keyId: null };

  lastKeyFile = file;

  try {
    if (file.size <= KEY_MAX_BYTES) {
      const text = await file.text();

      key = { text, keyId: backupKeyFileSchema.parse(JSON.parse(text)).keyId };
    }
  } catch {
    // Not a key file.
  }

  if (lastKeyFile === file) {
    useFirstRun.setState({ key });
  }
}

/**
 * Whether the two files are the ones a restore needs: a backup this machine can take and the key it
 * was made with.
 *
 * @param state - What was chosen.
 * @returns True when the restore can start.
 */
export function canRestore(state: Pick<FirstRunState, 'backup' | 'key'>): boolean {
  const { backup, key } = state;

  if (backup?.check.kind !== 'found') {
    return false;
  }

  const { facts } = backup.check;

  return (
    backup.file.size <= facts.maxUploadBytes &&
    // `ok`: this machine has its key already, set in its environment.
    (facts.restorable === 'ok' || (facts.restorable === 'needs-key' && key?.keyId === facts.keyId))
  );
}

/** Sends the backup, unless it is there from an earlier try, and starts the restore. */
export async function startRestore(): Promise<void> {
  const { backup, key, archiveName } = useFirstRun.getState();

  if (backup === null) {
    return;
  }

  useFirstRun.setState({
    screen: 'restoring',
    stopped: null,
    reached: null,
    runId: null,
    sent: archiveName === null ? 0 : 1,
  });

  try {
    const name =
      archiveName ??
      (await uploadFirstRunArchive(backup.file, {
        /**
         * Keeps how much has left.
         *
         * @param loaded - The bytes sent.
         * @param total - Out of how many.
         */
        onProgress: (loaded, total) => {
          useFirstRun.setState({ sent: loaded / Math.max(1, total) });
        },
      }));

    useFirstRun.setState({ archiveName: name, sent: 1 });

    const isKeyRight = backup.check.kind === 'found' && key?.keyId === backup.check.facts.keyId;

    useFirstRun.setState({
      runId: await startFirstRunRestore({
        archiveName: name,
        ...(isKeyRight ? { keyFile: key.text } : {}),
      }),
    });
  } catch (error: unknown) {
    useFirstRun.setState({
      stopped: { message: toMessage(error), canRetry: true, isUndone: true },
    });
  }
}

/** Opens on the restore that is under way, if there is one: the page was closed half way through. */
export async function findRestore(): Promise<void> {
  const state = await fetchMaintenance().catch(() => null);

  if (
    state !== null &&
    state.runId !== null &&
    state.outcome === null &&
    useFirstRun.getState().screen === 'welcome'
  ) {
    useFirstRun.setState({ screen: 'restoring', sent: 1, runId: state.runId });
  }
}
