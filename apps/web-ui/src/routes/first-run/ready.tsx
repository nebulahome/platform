/**
 * The two ends: the house just made, which one goes into through the sky, and the house that is
 * back, whose accounts are the backup's - so one signs in.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, Note } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { comeIn, resetFirstRun, useFirstRun } from '@/routes/first-run/store';

/** The one button of a screen with nothing else on it. */
const WAY_ON = 'h-control-xl px-9 text-title';

/**
 * Renders the end of a new house.
 *
 * @returns The way in.
 */
export function Ready() {
  const { t } = useTranslation();
  const isLeaving = useFirstRun((state) => state.isLeaving);

  return (
    <div className="flex justify-center">
      <Button className={WAY_ON} disabled={isLeaving} onClick={comeIn}>
        {t('firstRun.ready.enter', 'Come in')}
        <AppIcon id="arrow-right" size={17} />
      </Button>
    </div>
  );
}

/**
 * Renders the end of a restore, with what the server wants known of it, if anything.
 *
 * @returns The way to the sign-in page.
 */
export function Restored() {
  const { t } = useTranslation();
  const warning = useFirstRun((state) => state.warning);
  const initialise = useSession((state) => state.initialise);
  const [isBusy, setBusy] = useState(false);

  return (
    <div className="flex flex-col items-center gap-6">
      {warning === null ? null : <Note tone="warning">{warning}</Note>}
      <Button
        className={WAY_ON}
        isBusy={isBusy}
        onClick={() => {
          setBusy(true);
          // Finds the accounts that came back, and the language of their house.
          void initialise().finally(resetFirstRun);
        }}
      >
        {t('maintenance.signIn', 'Sign in')}
        <AppIcon id="arrow-right" size={17} />
      </Button>
    </div>
  );
}
