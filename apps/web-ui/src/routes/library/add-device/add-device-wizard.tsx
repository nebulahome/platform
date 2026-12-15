/**
 * The Add device wizard (ROOT PLAN_INTEGRATIONS_V2.md §5.9, D1): it starts from the connection,
 * then each kind of connection has its steps (`kinds/`), all ending on Details.
 *
 * One dialog from the first step to the last, one thing per step, one column, and it works on a
 * phone. The Connection step shows only when the vendor has more than one connection a person
 * adds devices through. It opens from the vendor page, from a broker page already inside its
 * connection, and from the Found tab straight on Details.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  ConnectionView,
  DiscoveredDevice,
  IntegrationVendorView,
} from '@nebulahome/contracts';
import { AppIcon, ChoiceCard, Modal } from '@nebulahome/ui';

import {
  addableConnections,
  connectionIcon,
  connectionLabel,
  connectionNote,
} from '@/library/connections';
import { KINDS } from '@/routes/library/add-device/kinds';
import { BrokerFlow } from '@/routes/library/add-device/kinds/broker/flow';
import type { BrokerOpening } from '@/routes/library/add-device/kinds/broker/props';
import { ContinueButton, StepFooter, StepHead } from '@/routes/library/add-device/wizard-parts';
import { BrokerMark } from '@/routes/library/brokers-page';
import { VendorLogo } from '@/routes/library/vendor-card';

/** What the wizard needs. */
export type AddDeviceWizardProps = {
  /** The vendor whose device is added; the wizard is shut while it is null, unless `broker`. */
  readonly vendor: IntegrationVendorView | null;

  /** Opens it from a broker's page, with no vendor: inside the broker, with what the page picked. */
  readonly broker?: BrokerOpening;

  /** Opens it inside this connection: a broker page's. */
  readonly connectionId?: string;

  /** A device the hub found, adopted from the Found tab: straight to Details. */
  readonly found?: DiscoveredDevice;

  /** Whether tags may be made in Details. */
  readonly canCreateTags: boolean;

  /** Shuts it. */
  readonly onClose: () => void;
};

/**
 * The connection the wizard opens on, when it does not ask.
 *
 * @param vendor - The vendor.
 * @param connections - Its addable connections.
 * @param props - What it was opened with.
 * @returns The connection, or null to ask.
 */
const openingConnection = (
  vendor: IntegrationVendorView,
  connections: readonly ConnectionView[],
  props: AddDeviceWizardProps,
): ConnectionView | null => {
  const wanted = props.found?.connectionId ?? props.connectionId;

  if (wanted !== undefined) {
    return vendor.connections.find((connection) => connection.id === wanted) ?? null;
  }

  return connections.length === 1 ? (connections[0] ?? null) : null;
};

/**
 * Renders the wizard. Mounted fresh each time it opens (the caller gives it a key), so it starts
 * at its first step.
 *
 * @param props - See {@link AddDeviceWizardProps}.
 * @returns The wizard.
 */
export function AddDeviceWizard(props: AddDeviceWizardProps) {
  const { t } = useTranslation();
  const { vendor, broker, onClose } = props;
  const connections = vendor === null ? [] : addableConnections(vendor);
  const isAsked =
    connections.length > 1 && props.connectionId === undefined && props.found === undefined;
  const [chosen, setChosen] = useState<ConnectionView | null>(() =>
    vendor === null ? null : openingConnection(vendor, connections, props),
  );
  const [picked, setPicked] = useState<string>(() => connections[0]?.id ?? '');
  // The dialog's footer, where each step puts its buttons (a portal): known once it is drawn.
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  // The line under the title a broker's steps give it, opened from the broker's page.
  const [line, setLine] = useState<string | null>(null);
  const connectionStep = t('library.addDevice.stepConnection', 'Connection');
  const Kind = chosen === null ? null : KINDS[chosen.kind];
  const name = vendor?.name ?? '';
  const title =
    broker?.broker === 'infrared'
      ? t('library.addDevice.addARemote', 'Add a remote')
      : broker?.broker === 'serial'
        ? t('library.addDevice.useAPort', 'Use a port')
        : broker !== undefined
          ? t('library.addDevice.addADevice', 'Add a device')
          : chosen?.kind === 'cloud'
            ? t('library.addDevice.addVendorDevices', 'Add {{vendor}} devices', { vendor: name })
            : /^[aeiou]/iu.test(name)
              ? t('library.addDevice.addAnVendorDevice', 'Add an {{vendor}} device', {
                  vendor: name,
                })
              : t('library.addDevice.addAVendorDevice', 'Add a {{vendor}} device', {
                  vendor: name,
                });
  const brokerLine =
    broker?.broker === 'serial'
      ? t('library.addDevice.serialBroker', 'Serial broker')
      : (line ?? undefined);

  return (
    <Modal
      isOpen={vendor !== null || broker !== undefined}
      onClose={onClose}
      layout="card"
      size="form"
      // A phone gets the whole screen, Back and Continue at its foot (board AD-Phone).
      className="max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:[&>div]:max-h-none"
      title={title}
      {...(vendor === null
        ? broker === undefined
          ? {}
          : {
              lead: <BrokerMark broker={broker.broker} size={40} isLit />,
              ...(brokerLine === undefined ? {} : { description: brokerLine }),
            }
        : { lead: <VendorLogo vendor={vendor} size={40} /> })}
      footer={<div ref={setFooter} className="contents" />}
    >
      {/* Each step fades in as it takes the place of the one before; the stepper stays. */}
      <div className="step-body flex flex-col gap-5">
        {vendor === null ? (
          broker === undefined ? null : (
            <BrokerFlow
              broker={broker.broker}
              vendor={null}
              connection={null}
              opening={broker}
              leading={[]}
              footer={footer}
              onDone={onClose}
              canCreateTags={props.canCreateTags}
              onLine={setLine}
            />
          )
        ) : Kind !== null && chosen !== null ? (
          <Kind
            key={chosen.id}
            vendor={vendor}
            connection={chosen}
            leading={isAsked ? [connectionStep] : []}
            footer={footer}
            {...(isAsked
              ? {
                  /** Back to the Connection step. */
                  onBack: () => {
                    setChosen(null);
                  },
                }
              : {})}
            onDone={onClose}
            {...(props.found === undefined ? {} : { found: props.found })}
            canCreateTags={props.canCreateTags}
          />
        ) : (
          <>
            <StepHead
              steps={[connectionStep, t('library.addDevice.stepDetails', 'Details')]}
              current={0}
              title={connectionStep}
              description={t(
                'library.addDevice.connectionNote',
                'How Nebula reaches the device. A second way can be added later and joins the same device.',
              )}
            />
            <div role="radiogroup" aria-label={connectionStep} className="flex flex-col gap-2">
              {connections.map((connection) => (
                <ChoiceCard
                  key={connection.id}
                  isChosen={picked === connection.id}
                  onSelect={() => {
                    setPicked(connection.id);
                  }}
                  className="py-3.5"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-field border border-border bg-surface-raised text-primary">
                    <AppIcon id={connectionIcon(connection)} size={16} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-ui font-medium text-foreground">
                      {connectionLabel(connection)}
                    </span>
                    <span className="text-ui-sm text-foreground-muted">
                      {connectionNote(connection)}
                    </span>
                  </span>
                </ChoiceCard>
              ))}
            </div>
            <StepFooter host={footer}>
              <ContinueButton
                onClick={() => {
                  setChosen(connections.find((connection) => connection.id === picked) ?? null);
                }}
                disabled={picked === ''}
              />
            </StepFooter>
          </>
        )}
      </div>
    </Modal>
  );
}
