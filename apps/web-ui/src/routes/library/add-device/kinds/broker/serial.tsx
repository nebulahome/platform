/**
 * Serial's steps in the Add device wizard: Port, Integration (from the Serial page only), then
 * Details.
 *
 * From a vendor page the port is picked with its baud rate, the rest of the line the driver's. From
 * the Serial page, the port picked there leads, held ones greyed; then whoever will use it:
 * integrations whose rule matches the cable first, then the others with serial drivers, then
 * Thread's radio, which goes on to Thread's Set up. Containers are not offered: a port given to a
 * managed container is released from the container's own page. The line follows, filled from the
 * driver. Details adds the device on the port, with the driver's options.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type {
  IntegrationVendorView,
  SerialDeviceConfig,
  SerialLine,
  SerialPort,
} from '@nebulahome/contracts';
import { ChoiceCard, ChoiceCards, GroupLabel, IconWell, Note } from '@nebulahome/ui';

import { ThreadLogo } from '@/components/brand-logos';
import { Loaded } from '@/components/loaded';
import { ContinueButton, StepFooter, StepHead } from '@/components/wizard-parts';
import { signalled } from '@/lib/signalled';
import { createDevice, fetchVendors, LIBRARY_QUERY_KEYS } from '@/library/api';
import { BROKER_QUERY_KEYS } from '@/library/brokers-api';
import { fetchSerialPorts, SERIAL_QUERY_KEYS } from '@/library/serial-api';
import { initialDetails, modelsOf } from '@/routes/library/add-device/details-step';
import {
  BrokerDetails,
  type DetailsInput,
} from '@/routes/library/add-device/kinds/broker/broker-details';
import type { BrokerFlowProps } from '@/routes/library/add-device/kinds/broker/props';
import { EmptyLine } from '@/routes/library/broker-parts';
import { DEFAULT_LINE, LineFields } from '@/routes/library/broker-serial/serial-dialogs';
import { isRecognisedBy, SerialPortFields } from '@/routes/library/serial-port-fields';

/** Who a port is used with. */
type UseWith =
  | { readonly kind: 'integration'; readonly vendor: IntegrationVendorView }
  | { readonly kind: 'thread' };

/** Where the flow stands. */
type Phase = 'port' | 'integration' | 'details';

/**
 * An integration's first serial driver: the one its `broker` connection reaches, when it has one.
 *
 * @param vendor - The integration.
 * @returns The driver, or undefined for one with none.
 */
function serialDriverOf(vendor: IntegrationVendorView) {
  const connection = vendor.connections.find((each) => each.broker === 'serial');

  return (
    vendor.drivers.find(
      (driver) =>
        driver.serial !== undefined && connection?.driverIds.includes(driver.driverId) === true,
    ) ?? vendor.drivers.find((driver) => driver.serial !== undefined)
  );
}

/**
 * The line a port starts from for an integration: its driver's, or 8N1 at 9600.
 *
 * @param vendor - The integration.
 * @returns The line.
 */
function driverLineOf(vendor: IntegrationVendorView): SerialLine {
  return serialDriverOf(vendor)?.serial ?? DEFAULT_LINE;
}

/**
 * Renders Serial's steps.
 *
 * @param props - See {@link BrokerFlowProps}.
 * @returns The current step.
 */
export function SerialFlow(props: BrokerFlowProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isFromPage = props.vendor === null;
  const opened = props.opening?.broker === 'serial' ? props.opening.port : undefined;
  const ports = useQuery({
    queryKey: SERIAL_QUERY_KEYS.ports,
    queryFn: signalled(fetchSerialPorts),
  });
  const vendors = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.vendors,
    queryFn: signalled(fetchVendors),
    enabled: isFromPage,
  });
  const [phase, setPhase] = useState<Phase>('port');
  const [picked, setPicked] = useState<UseWith | null>(null);
  const [config, setConfig] = useState<SerialDeviceConfig>(() => ({
    portId: opened?.id ?? '',
    line: props.vendor === null ? DEFAULT_LINE : driverLineOf(props.vendor),
  }));
  const [portError, setPortError] = useState<string | undefined>(undefined);
  const port = (ports.data ?? []).find((each) => each.id === config.portId) ?? opened;

  // Who may use it: integrations whose rule matches the cable first, then the others.
  const serialVendors = (vendors.data ?? []).filter(
    (vendor) =>
      vendor.origin !== 'platform' && vendor.drivers.some((driver) => driver.serial !== undefined),
  );
  const recognised = serialVendors.filter(
    (vendor) => port !== undefined && isRecognisedBy(port, vendor.id),
  );
  const others = serialVendors.filter((vendor) => !recognised.includes(vendor));
  const isRadio = port?.claims.some((claim) => claim.kind === 'broker') === true;
  const firstVendor = recognised[0] ?? others[0];
  const useWith: UseWith | null =
    picked ??
    (isRadio
      ? { kind: 'thread' }
      : firstVendor === undefined
        ? null
        : { kind: 'integration', vendor: firstVendor });
  const vendor = props.vendor ?? (useWith?.kind === 'integration' ? useWith.vendor : undefined);
  const connection =
    props.connection ?? vendor?.connections.find((each) => each.broker === 'serial');
  const models =
    vendor === undefined || connection === undefined ? [] : modelsOf(vendor, connection);
  const [onlyModel] = models.length === 1 ? models : [];

  const steps = [
    ...props.leading,
    t('library.addDevice.broker.port', 'Port'),
    ...(isFromPage ? [t('library.addDevice.broker.integration', 'Integration')] : []),
    t('library.addDevice.stepDetails', 'Details'),
  ];

  /**
   * Picks who uses the port, and starts its line from its driver's.
   *
   * @param next - The choice.
   */
  const pick = (next: UseWith): void => {
    setPicked(next);

    if (next.kind === 'integration') {
      setConfig((current) => ({ ...current, line: driverLineOf(next.vendor) }));
    }
  };

  /**
   * Adds the device on the port.
   *
   * @param input - What Details holds.
   * @returns The device.
   */
  const save = async (input: DetailsInput) => {
    const device = await createDevice({
      vendorId: vendor?.id ?? '',
      connectionId: connection?.id ?? '',
      model: onlyModel?.model ?? input.model,
      name: input.name,
      ...(input.icon === null ? {} : { icon: input.icon }),
      tagIds: [...input.tagIds],
      ...(input.areaId === null ? {} : { areaId: input.areaId }),
      values: { serial: { ...config, line: { ...config.line } } },
      options: input.options,
    });

    void queryClient.invalidateQueries({ queryKey: BROKER_QUERY_KEYS.brokers });
    void queryClient.invalidateQueries({ queryKey: SERIAL_QUERY_KEYS.ports });
    void queryClient.invalidateQueries({ queryKey: SERIAL_QUERY_KEYS.devices });

    return device;
  };

  if (phase === 'details' && vendor !== undefined && connection !== undefined) {
    const driver =
      onlyModel === undefined
        ? undefined
        : vendor.drivers.find((each) => each.id === onlyModel.kind);

    return (
      <BrokerDetails
        vendor={vendor}
        connection={connection}
        initial={{
          ...initialDetails(null, driver),
          name: onlyModel?.model ?? '',
          model: onlyModel?.model ?? '',
        }}
        needsModel={onlyModel === undefined}
        steps={steps}
        footer={props.footer}
        onBack={() => {
          setPhase(isFromPage ? 'integration' : 'port');
        }}
        canCreateTags={props.canCreateTags}
        save={save}
        onDone={props.onDone}
      />
    );
  }

  if (phase === 'integration') {
    /**
     * One integration as a choice.
     *
     * @param each - The integration.
     * @param isMatch - Whether its rule matched the port.
     * @returns The card.
     */
    const vendorCard = (each: IntegrationVendorView, isMatch: boolean) => (
      <ChoiceCard
        key={each.id}
        isChosen={useWith?.kind === 'integration' && useWith.vendor.id === each.id}
        onSelect={() => {
          pick({ kind: 'integration', vendor: each });
        }}
        className="py-3.5"
      >
        <IconWell className="font-mono text-mono-ui text-primary">
          {each.name.slice(0, 1).toUpperCase()}
        </IconWell>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-ui font-medium text-foreground">{each.name}</span>
          <span className="text-ui-sm leading-normal text-foreground-muted">
            {isMatch
              ? t('brokers.serial.useWith.matches', 'Its rule matches this cable. {{about}}', {
                  about: each.description,
                })
              : each.description}
          </span>
        </span>
      </ChoiceCard>
    );

    return (
      <>
        <StepHead
          steps={steps}
          current={props.leading.length + 1}
          title={t('library.addDevice.broker.integration', 'Integration')}
          description={t(
            'library.addDevice.broker.integrationNote',
            'Who uses {{port}}, and how it speaks.',
            { port: port?.name ?? '' },
          )}
        />
        <Loaded query={vendors}>
          {() => (
            <ChoiceCards label={t('library.addDevice.broker.integration', 'Integration')}>
              {recognised.length === 0 ? null : (
                <>
                  <GroupLabel>{t('brokers.serial.useWith.recognised', 'Recognised')}</GroupLabel>
                  {recognised.map((each) => vendorCard(each, true))}
                </>
              )}
              {others.length === 0 ? null : (
                <>
                  <GroupLabel className="mt-1.5">
                    {t('brokers.serial.useWith.others', 'Other integrations with serial drivers')}
                  </GroupLabel>
                  {others.map((each) => vendorCard(each, false))}
                </>
              )}
              <GroupLabel className="mt-1.5">
                {t('brokers.serial.useWith.brokers', 'Brokers')}
              </GroupLabel>
              <ChoiceCard
                isChosen={useWith?.kind === 'thread'}
                onSelect={() => {
                  pick({ kind: 'thread' });
                }}
                className="py-3.5"
              >
                <IconWell className="text-foreground">
                  <ThreadLogo width={18} height={18} />
                </IconWell>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-ui font-medium text-foreground">
                    {t('brokers.serial.useWith.threadRadio', 'Thread radio')}
                  </span>
                  <span className="text-ui-sm text-foreground-muted">
                    {t(
                      'brokers.serial.useWith.threadLine',
                      'For a SkyConnect or an nRF52840 dongle. Goes on to Thread’s Set up.',
                    )}
                  </span>
                </span>
              </ChoiceCard>
              <p className="text-caption leading-normal text-foreground-subtle">
                {t(
                  'brokers.serial.useWith.containers',
                  'Containers are not offered here: a port given to a managed container is released from the container’s own page.',
                )}
              </p>
            </ChoiceCards>
          )}
        </Loaded>
        {useWith?.kind === 'integration' ? (
          <LineFields
            line={config.line}
            driverLine={driverLineOf(useWith.vendor)}
            onChange={(line) => {
              setConfig((current) => ({ ...current, line }));
            }}
          />
        ) : null}
        {useWith?.kind === 'integration' && connection === undefined ? (
          <Note tone="warning">
            {t(
              'library.addDevice.broker.noSerialConnection',
              '{{vendor}} adds no device on a serial port yet.',
              { vendor: useWith.vendor.name },
            )}
          </Note>
        ) : null}
        <StepFooter
          host={props.footer}
          onBack={() => {
            setPhase('port');
          }}
        >
          <ContinueButton
            disabled={
              useWith === null || (useWith.kind === 'integration' && connection === undefined)
            }
            onClick={() => {
              if (useWith?.kind === 'thread') {
                props.onDone();
                void navigate(`/brokers/thread?setup=${config.portId}`);
              } else {
                setPhase('details');
              }
            }}
          />
        </StepFooter>
      </>
    );
  }

  return (
    <>
      <StepHead
        steps={steps}
        current={props.leading.length}
        title={t('library.serialPort.title', 'Serial port')}
        description={
          isFromPage
            ? t(
                'library.addDevice.broker.portNote',
                'The integrations that fit the port come next.',
              )
            : t(
                'library.serialPort.hint',
                'Free ports only, the ones this driver recognises first. Ports in use are on the Serial page.',
              )
        }
      />
      {isFromPage ? (
        <Loaded query={ports}>
          {(list) => {
            // The ports the Serial page shows: plugged in, held ones greyed.
            const shown = list.filter((each) => !each.isIgnored && each.isConnected);

            return shown.length === 0 ? (
              <EmptyLine>
                {t(
                  'library.serialPort.none',
                  'No free port: plug the cable in, or free one on the Serial page.',
                )}
              </EmptyLine>
            ) : (
              <ChoiceCards label={t('library.serialPort.title', 'Serial port')}>
                {shown.map((each) => (
                  <PortChoice
                    key={each.id}
                    port={each}
                    isChosen={each.id === config.portId}
                    onSelect={() => {
                      setPicked(null);
                      setConfig((current) => ({ ...current, portId: each.id }));
                    }}
                  />
                ))}
              </ChoiceCards>
            );
          }}
        </Loaded>
      ) : (
        <SerialPortFields
          vendorId={props.vendor.id}
          driverLine={driverLineOf(props.vendor)}
          value={config}
          onChange={(next) => {
            setPortError(undefined);
            setConfig(next);
          }}
          error={portError}
        />
      )}
      <StepFooter host={props.footer} onBack={props.onBack}>
        <ContinueButton
          disabled={isFromPage && port?.holder !== null}
          onClick={() => {
            if (config.portId === '') {
              setPortError(t('library.deviceDialog.pickAPort', 'Pick the serial port it is on.'));
            } else {
              setPhase(isFromPage ? 'integration' : 'details');
            }
          }}
        />
      </StepFooter>
    </>
  );
}

/**
 * A port to pick: its name, what the cable says it is and who would take it, or who holds it.
 *
 * @param props - The port, and whether it is picked.
 * @param props.port - The port.
 * @param props.isChosen - Whether it is the one picked.
 * @param props.onSelect - Picks it.
 * @returns The choice.
 */
function PortChoice(props: {
  readonly port: SerialPort;
  readonly isChosen: boolean;
  readonly onSelect: () => void;
}) {
  const { t } = useTranslation();
  const { port } = props;
  const [claim] = port.claims;
  const cable = [port.usb?.manufacturer, port.usb?.product].filter(Boolean).join(' ');

  return (
    <ChoiceCard
      isChosen={props.isChosen}
      isDisabled={port.holder !== null}
      onSelect={props.onSelect}
      {...(port.holder === null ? {} : { trailing: t('library.addDevice.broker.held', 'Held') })}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-mono text-mono-ui text-foreground">
          {port.devicePath?.replace(/^\/dev\//u, '') ?? port.name}
        </span>
        <span className="truncate text-ui-sm text-foreground-muted">
          {[
            cable === '' ? port.name : cable,
            port.holder !== null
              ? t('library.addDevice.broker.heldBy', 'held by {{holder}}', {
                  holder: port.holder.name,
                })
              : claim === undefined
                ? null
                : t('library.addDevice.broker.fits', 'fits {{name}}', {
                    name:
                      claim.kind === 'integration'
                        ? claim.vendorName
                        : (claim.model ?? claim.broker),
                  }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
    </ChoiceCard>
  );
}
