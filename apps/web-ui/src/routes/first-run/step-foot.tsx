/**
 * The foot of a step's card: the way back at the start, the step's own button at the end.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button } from '@nebulahome/ui';

import { goTo, type FirstRunScreen } from '@/routes/first-run/store';

/** What the foot needs. */
export type StepFootProps = {
  /** The screen before this one. */
  readonly back: FirstRunScreen;

  /** The button that goes on. */
  readonly children?: ReactNode;
};

/**
 * Renders the foot.
 *
 * @param props - See {@link StepFootProps}.
 * @returns The foot.
 */
export function StepFoot(props: StepFootProps) {
  const { t } = useTranslation();
  const { back, children } = props;

  return (
    <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
      <Button
        variant="bare"
        onClick={() => {
          goTo(back);
        }}
      >
        <AppIcon id="chevron-left" size={15} />
        {t('firstRun.back', 'Back')}
      </Button>
      {children}
    </div>
  );
}
