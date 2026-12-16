/**
 * The parts every step of the Add device wizard is made of (ROOT PLAN_INTEGRATIONS_V2.md §5.9):
 * the stepper with the step's title and what to do, the footer with Back and the step's own
 * button, and the card that says what was recognised.
 *
 * The wizard's dialog is one, from the first step to the last; each step puts its buttons in the
 * dialog's footer through a portal, so the step that knows what Continue does is the one that
 * draws it.
 */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import type { DeviceView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  cn,
  IconWell,
  ModalActions,
  Pill,
  WizardSteps,
  type UiIconId,
} from '@nebulahome/ui';

import { InsetList, InsetRow } from '@/routes/library/inset-list';

/** What a step's head needs. */
export type StepHeadProps = {
  /** The stepper's labels, every step of the flow as it stands. */
  readonly steps: readonly string[];

  /** Which of them this one is. */
  readonly current: number;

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
                    index < current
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

/** What the card of a recognised device needs. */
export type DeviceSummaryProps = {
  /** Its icon. */
  readonly icon: ReactNode;

  /** What it is: "Shelly Plug S Gen3". */
  readonly title: string;

  /** What is known of it, in mono: address, MAC, firmware. */
  readonly facts: readonly string[];

  /** The badge on the right: "Recognised", "Found", "Paired". */
  readonly badge: string;
};

/**
 * The card at the top of Details: the device that was recognised, and what is known of it.
 *
 * @param props - See {@link DeviceSummaryProps}.
 * @returns The card.
 */
export function DeviceSummary(props: DeviceSummaryProps) {
  return (
    <div className="flex items-center gap-3.5 rounded-inner border border-success/35 bg-success/8 px-4 py-3">
      <IconWell size={40} tone="success">
        {props.icon}
      </IconWell>
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span className="truncate text-ui font-medium text-foreground">{props.title}</span>
        {props.facts.length === 0 ? null : (
          <span className="truncate font-mono text-mono-caption text-foreground-muted">
            {props.facts.join(' · ')}
          </span>
        )}
      </span>
      <Pill tone="success">{props.badge}</Pill>
    </div>
  );
}

/** What the list of the devices added needs. */
export type AddedDevicesProps = {
  readonly devices: readonly DeviceView[];

  /** More rows after them: how many are not shown, what is still waited for. */
  readonly children?: ReactNode;
};

/**
 * The devices a gateway or an account brought into the house, each ticked.
 *
 * @param props - See {@link AddedDevicesProps}.
 * @returns The list.
 */
export function AddedDevices(props: AddedDevicesProps) {
  const { t } = useTranslation();

  return (
    <InsetList>
      {props.devices.map((device) => (
        <InsetRow key={device.id}>
          <span className="flex min-w-0 grow flex-col">
            <span className="truncate text-ui font-medium text-foreground">{device.name}</span>
            <span className="truncate text-ui-sm text-foreground-muted">
              {device.model ?? device.driverName}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-ui-sm text-success">
            <AppIcon id="check" size={14} />
            {t('library.addDevice.addedMark', 'Added')}
          </span>
        </InsetRow>
      ))}
      {props.children}
    </InsetList>
  );
}

/**
 * The last row of that list while more are waited for.
 *
 * @param props - What it says.
 * @param props.children - "Waiting for its devices".
 * @returns The row.
 */
export function WaitingRow(props: { readonly children: ReactNode }) {
  return (
    <InsetRow>
      <span role="status" className="flex items-center gap-2.5 text-ui-sm text-foreground-muted">
        <AppIcon id="loader-circle" size={14} className="animate-spin text-primary" />
        {props.children}
      </span>
    </InsetRow>
  );
}
