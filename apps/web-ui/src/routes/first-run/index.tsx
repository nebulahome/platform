/**
 * The first run: what a machine without an account opens on.
 *
 * Two ways, from one first screen. **A new house**: the owner's account, then the house on a street
 * map; one request at the end makes both. **A house brought back**: its backup and its key, then
 * the restore, then the sign-in page with the accounts it had. The API closes all of it behind the
 * first account.
 *
 * The frame is the one every unauthenticated screen shares (`auth-layout.tsx`): this says what it
 * shows at each screen - a title and one line, never more, the steps above the card, the sky.
 */
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { SetupSteps } from '@nebulahome/ui';

import type { SessionStatus } from '@/auth/session-store';
import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import type { AuthLayoutProps } from '@/routes/auth-layout';
import { AccountStep } from '@/routes/first-run/account-step';
import { HouseStep } from '@/routes/first-run/house-step';
import { Ready, Restored } from '@/routes/first-run/ready';
import { RestoreFiles } from '@/routes/first-run/restore-files';
import { RestoreProgressStep } from '@/routes/first-run/restore-progress';
import { StarField } from '@/routes/first-run/star-field';
import { useFirstRun, type FirstRunScreen, type FirstRunState } from '@/routes/first-run/store';
import { Welcome } from '@/routes/first-run/welcome';

/** The steps of a new house. Linking a cloud account has a place, and does not exist yet. */
const NEW_STEPS: readonly { readonly name: Message; readonly isDisabled?: boolean }[] = [
  { name: defineMessage('firstRun.steps.account', 'Account') },
  { name: defineMessage('firstRun.steps.home', 'House') },
  { name: defineMessage('firstRun.steps.cloud', 'Cloud'), isDisabled: true },
];

/** The steps of a house brought back. */
const RESTORE_STEPS: typeof NEW_STEPS = [
  { name: defineMessage('firstRun.steps.file', 'File') },
  { name: defineMessage('firstRun.steps.restore', 'Restore') },
  { name: defineMessage('firstRun.steps.signIn', 'Sign in') },
];

/** One screen: what it draws, how far into the sky it is, and where in which steps. */
type ScreenShape = {
  readonly body: ReactNode;
  readonly depth: number;
  readonly steps?: typeof NEW_STEPS;
  readonly step?: number;

  /** With nothing to fill in: no card, a large title. */
  readonly isOpen?: boolean;
};

/** Every screen. */
const SCREENS: Readonly<Record<FirstRunScreen, ScreenShape>> = {
  welcome: { body: <Welcome />, depth: 0, isOpen: true },
  account: { body: <AccountStep />, depth: 1, steps: NEW_STEPS, step: 0 },
  house: { body: <HouseStep />, depth: 2, steps: NEW_STEPS, step: 1 },
  ready: { body: <Ready />, depth: 3, isOpen: true },
  files: { body: <RestoreFiles />, depth: 1, steps: RESTORE_STEPS, step: 0 },
  restoring: { body: <RestoreProgressStep />, depth: 2, steps: RESTORE_STEPS, step: 1 },
  restored: { body: <Restored />, depth: 3, steps: RESTORE_STEPS, step: 2, isOpen: true },
};

/**
 * What a screen says: its title, and the one line under it.
 *
 * @param state - Where the first run is.
 * @returns The two.
 */
function wordsOf(state: FirstRunState): { readonly title: string; readonly subtitle: string } {
  switch (state.screen) {
    case 'welcome':
      return {
        title: translate('firstRun.welcome.title', 'Let’s begin'),
        subtitle: translate('firstRun.welcome.line', 'Two steps are all it takes.'),
      };
    case 'account':
      return {
        title: translate('firstRun.account.title', 'Your account'),
        subtitle: translate(
          'firstRun.account.subtitle',
          'The first is the owner: it can do everything, including adding the others.',
        ),
      };
    case 'house':
      return {
        title: translate('firstRun.home.title', 'Your house'),
        subtitle: state.isMapAway
          ? translate(
              'firstRun.home.lineOffline',
              'There is no map without internet: the town is enough.',
            )
          : state.draft.position === null
            ? translate('firstRun.home.lineSearch', 'Search for the town, or click on the map.')
            : translate(
                'firstRun.home.linePlaced',
                'Drag the house onto the exact spot, and the ring for its radius.',
              ),
      };
    case 'ready':
      return {
        title: translate('firstRun.ready.title', '{{house}} is ready', {
          house: state.draft.homeName.trim(),
        }),
        subtitle: translate('firstRun.ready.line', 'Now you can add the first devices.'),
      };
    case 'files':
      return {
        title: translate('firstRun.restore.title', 'Restore a backup'),
        subtitle: translate(
          'firstRun.restore.line',
          'Drop the two files, or click to choose them.',
        ),
      };
    case 'restoring':
      return state.stopped === null
        ? {
            title: translate('firstRun.restoring.title', 'Restoring'),
            subtitle: translate(
              'firstRun.restoring.line',
              'A few minutes. Do not turn the machine off.',
            ),
          }
        : {
            title: translate('firstRun.stopped.title', 'Restore stopped'),
            subtitle: state.stopped.isUndone
              ? translate('firstRun.stopped.line', 'This machine was left as it was.')
              : translate(
                  'maintenance.manual',
                  'Putting things back did not complete either: the installation needs looking at.',
                ),
          };
    case 'restored':
      return {
        title: translate('firstRun.restored.title', 'The house is back'),
        subtitle: translate(
          'firstRun.restored.line',
          'Sign in with the username and password you had.',
        ),
      };
  }
}

/**
 * Renders the screen the first run is on.
 *
 * @returns What stands in the frame.
 */
export function FirstRun() {
  return SCREENS[useFirstRun((state) => state.screen)].body;
}

/**
 * What the frame shows round the first run, while there is one to show: no account yet, or the one
 * just made whose last screen is still up.
 *
 * @param status - Where the session is.
 * @param isIntro - Whether the opening is still playing: the sky turns round the logo.
 * @returns The frame's part, or null when this is no first run.
 */
export function useFirstRunFrame(
  status: SessionStatus,
  isIntro: boolean,
): Partial<AuthLayoutProps> | null {
  // What the frame shows, and nothing else of the store: it holds the whole page, which would be
  // drawn again at every letter typed.
  const { screen, isHeld, isLeaving, title, subtitle } = useFirstRun(
    useShallow((state) => ({
      screen: state.screen,
      isHeld: state.isHeld,
      isLeaving: state.isLeaving,
      ...wordsOf(state),
    })),
  );

  if (status !== 'setup-required' && !isHeld) {
    return null;
  }

  const { depth, steps, step = 0, isOpen = false } = SCREENS[screen];

  return {
    title,
    subtitle,
    view: screen,
    look: isOpen ? 'open' : 'card',
    isWide: screen !== 'welcome',
    depth,
    isLeaving,
    stars: <StarField isLoading={isIntro} depth={depth} isLeaving={isLeaving} />,
    ...(steps === undefined
      ? {}
      : {
          steps: (
            <SetupSteps
              current={step}
              steps={steps.map(({ name, isDisabled = false }) => ({
                name: text(name),
                isDisabled,
              }))}
            />
          ),
        }),
  };
}
