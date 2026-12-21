/**
 * The Add device wizard's own parts (ROOT PLAN_INTEGRATIONS_V2.md §5.9): the card that says what
 * was recognised, and the devices added. The stepper and the footer every wizard shares are in
 * `components/wizard-parts.tsx`.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { DeviceView } from '@nebulahome/contracts';
import { AppIcon, IconWell, Pill } from '@nebulahome/ui';

import { InsetList, InsetRow } from '@/routes/library/inset-list';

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
