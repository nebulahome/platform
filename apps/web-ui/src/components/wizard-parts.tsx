/**
 * The parts every wizard dialog is made of - Add device, Add location, Upload a backup: the
 * stepper with the step's title and what to do, the footer with Back and the step's own button.
 *
 * The wizard's dialog is one, from the first step to the last; each step puts its buttons in the
 * dialog's footer through a portal, so the step that knows what Continue does is the one that
 * draws it.
 */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, cn, ModalActions, WizardSteps, type UiIconId } from '@nebulahome/ui';

/** What a step's head needs. */
export type StepHeadProps = {
  /** The stepper's labels, every step of the flow as it stands. */
  readonly steps: readonly string[];

  /** Which of them this one is. */
  readonly current: number;

  /** The step that failed: its circle a cross in danger. */
  readonly failedIndex?: number;

  /** The step's title: a label, never a question. */
  readonly title: string;

  /** The line under it: what to do. */
  readonly description?: string;
};

/**
 * The stepper, then the step's title and what to do.
 *
 * @param props - See {@link StepHeadProps}.
 * @returns The head.
 */
export function StepHead(props: StepHeadProps) {
  const { t } = useTranslation();
  const { steps, current } = props;

  return (
    <div className="flex flex-col gap-5">
      {steps.length > 1 ? (
        <>
          <WizardSteps
            steps={steps}
            current={current}
            {...(props.failedIndex === undefined ? {} : { failedIndex: props.failedIndex })}
            layout="stacked"
            className="px-10 max-sm:hidden"
          />
          {/* A phone has no room for the circles: the step's name, where it is, and a bar. */}
          <div aria-hidden="true" className="flex flex-col gap-2 sm:hidden">
            <span className="flex items-center justify-between text-ui-sm">
              <span className="font-medium text-foreground">{steps[current]}</span>
              <span className="text-foreground-subtle">
                {t('library.addDevice.stepOf', 'Step {{at}} of {{total}}', {
                  at: current + 1,
                  total: steps.length,
                })}
              </span>
            </span>
            <span className="flex gap-1.5">
              {steps.map((step, index) => (
                <span
                  key={step}
                  className={cn(
                    'h-1 grow rounded-full',
                    index === props.failedIndex
                      ? 'bg-danger'
                      : index < current
                        ? 'bg-success/55'
                        : index === current
                          ? 'bg-primary'
                          : 'bg-border-strong',
                  )}
                />
              ))}
            </span>
          </div>
        </>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <h3 className="text-title font-medium text-foreground">{props.title}</h3>
        {props.description === undefined ? null : (
          <p className="text-ui leading-relaxed text-foreground-muted">{props.description}</p>
        )}
      </div>
    </div>
  );
}

/** What a step's footer needs. */
export type StepFooterProps = {
  /** The dialog's footer, where the buttons go; nothing is drawn while it is not there yet. */
  readonly host: HTMLElement | null;

  /** Goes back a step; no Back button when absent. */
  readonly onBack?: (() => void) | undefined;

  /** A quiet note beside Back: "Waits 3 minutes". */
  readonly note?: string;

  /** The step's own buttons. */
  readonly children?: ReactNode;
};

/**
 * Puts a step's buttons in the dialog's footer: Back at the start, the step's at the end.
 *
 * @param props - See {@link StepFooterProps}.
 * @returns The portal, or null before the footer exists.
 */
export function StepFooter(props: StepFooterProps) {
  const { t } = useTranslation();

  if (props.host === null) {
    return null;
  }

  return createPortal(
    <ModalActions
      start={
        <span className="flex items-center gap-3">
          {props.onBack === undefined ? null : (
            <Button variant="ghost" onClick={props.onBack}>
              <AppIcon id="chevron-left" size={15} />
              {t('common.back', 'Back')}
            </Button>
          )}
          {props.note === undefined ? null : (
            <span className="text-ui-sm text-foreground-subtle max-sm:hidden">{props.note}</span>
          )}
        </span>
      }
    >
      {props.children}
    </ModalActions>,
    props.host,
  );
}

/** What the Continue button needs. */
export type ContinueButtonProps = {
  /** Moves on. */
  readonly onClick: () => void;

  /** Whether the step is busy; the button spins. */
  readonly isBusy?: boolean;

  /** Whether it cannot move on yet. */
  readonly disabled?: boolean;

  /** Its words; "Continue" when absent. */
  readonly label?: string;

  /** Its icon; the arrow when absent. */
  readonly icon?: UiIconId;
};

/**
 * The button that moves a step on.
 *
 * @param props - See {@link ContinueButtonProps}.
 * @returns The button.
 */
export function ContinueButton(props: ContinueButtonProps) {
  const { t } = useTranslation();
  const icon = props.icon ?? 'arrow-right';
  const isLead = icon === 'plus' || icon === 'check';

  return (
    <Button
      isBusy={props.isBusy === true}
      disabled={props.disabled === true || props.isBusy === true}
      onClick={props.onClick}
    >
      {isLead ? <AppIcon id={icon} size={15} /> : null}
      {props.label ?? t('common.continue', 'Continue')}
      {isLead ? null : <AppIcon id={icon} size={15} />}
    </Button>
  );
}
