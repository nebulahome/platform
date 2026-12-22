/**
 * Bluetooth's steps in the Add device wizard: Nearby, then Details.
 *
 * Nearby is the broker's list of what the house hears, kept to what an integration recognises
 * (from a vendor page, to that vendor's), the loudest first, those already in the house greyed at
 * the end. While it is open the wizard holds the broker's Nearby lease, so the proxies forward
 * everything they hear. Continue adds the one picked; Details then names it.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BluetoothClaim, BluetoothNearby } from '@nebulahome/contracts';
import { ChoiceCard, ChoiceCards, cn, Note, SignalBars } from '@nebulahome/ui';

import { Loaded } from '@/components/loaded';
import { ContinueButton, StepFooter, StepHead } from '@/components/wizard-parts';
import { signalled } from '@/lib/signalled';
import {
  addBluetoothDevice,
  BLUETOOTH_QUERY_KEYS,
  fetchBluetoothNearby,
} from '@/library/bluetooth-api';
import { BROKER_QUERY_KEYS, BROKER_REFRESH_MS } from '@/library/brokers-api';
import { AddedDetails } from '@/routes/library/add-device/kinds/broker/broker-details';
import type { BrokerFlowProps } from '@/routes/library/add-device/kinds/broker/props';
import { useNearbyLease } from '@/routes/library/broker-bluetooth/bluetooth-nearby';
import { EmptyLine, MutationErrors, rssiBars } from '@/routes/library/broker-parts';

/**
 * Renders Bluetooth's steps.
 *
 * @param props - See {@link BrokerFlowProps}.
 * @returns The current step.
 */
export function BluetoothFlow(props: BrokerFlowProps) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const vendorId = props.vendor?.id;
  const [picked, setPicked] = useState<string | null>(
    props.opening?.broker === 'bluetooth' ? (props.opening.address ?? null) : null,
  );
  const [deviceId, setDeviceId] = useState<string | null>(null);

  useNearbyLease(deviceId === null);

  const nearby = useQuery({
    queryKey: BLUETOOTH_QUERY_KEYS.nearby,
    refetchInterval: BROKER_REFRESH_MS,
    queryFn: signalled(fetchBluetoothNearby),
    enabled: deviceId === null,
  });

  /**
   * The integration that recognises an address: the vendor's, from a vendor page.
   *
   * @param item - The address heard.
   * @returns Its claim, or undefined when none is this wizard's.
   */
  const claimOf = (item: BluetoothNearby): BluetoothClaim | undefined =>
    vendorId === undefined
      ? item.claims[0]
      : item.claims.find((claim) => claim.vendorId === vendorId);

  // The ones that can be added first, the loudest first; those in the house at the end.
  const rows = (nearby.data ?? [])
    .filter(
      (item) =>
        !item.isIgnored &&
        (claimOf(item) !== undefined || (vendorId === undefined && item.deviceId !== null)),
    )
    .sort(
      (one, other) =>
        Number(one.deviceId !== null) - Number(other.deviceId !== null) || other.rssi - one.rssi,
    );
  const chosen = rows.find((item) => item.address === picked && item.deviceId === null);

  const add = useMutation({
    /**
     * Adds the device picked to the house.
     *
     * @param item - The address heard.
     * @returns Its id.
     */
    mutationFn: async (item: BluetoothNearby) =>
      addBluetoothDevice(item.address, claimOf(item)?.kind ?? undefined),
    onSuccess: setDeviceId,

    /** Reads the broker again. */
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: BROKER_QUERY_KEYS.brokers });
      void queryClient.invalidateQueries({ queryKey: BLUETOOTH_QUERY_KEYS.found });
    },
  });

  const steps = [
    ...props.leading,
    t('library.addDevice.broker.nearby', 'Nearby'),
    t('library.addDevice.stepDetails', 'Details'),
  ];

  if (deviceId !== null) {
    return (
      <AddedDetails
        deviceId={deviceId}
        steps={steps}
        footer={props.footer}
        canCreateTags={props.canCreateTags}
        badge={t('library.addDevice.broker.added', 'Added')}
        onDone={props.onDone}
      />
    );
  }

  const heardBy = chosen?.heardBy.map((each) => each.scannerName) ?? [];

  return (
    <>
      <StepHead
        steps={steps}
        current={props.leading.length}
        title={t('library.addDevice.broker.nearbyTitle', 'Nearby devices')}
        description={
          props.vendor === null
            ? t(
                'library.addDevice.broker.nearbyNote',
                'Devices an integration recognises that the house can hear now. Press a device’s button and it moves to the top.',
              )
            : t(
                'library.addDevice.broker.nearbyVendorNote',
                '{{vendor}} devices the house can hear now. Press a device’s button and it moves to the top.',
                { vendor: props.vendor.name },
              )
        }
      />
      <Note tone="accent">
        {t(
          'brokers.bluetooth.nearby.forwarding',
          'Proxies are sending everything they hear while this page is open. When you leave, they go back to the house’s own devices and the ones an integration recognises.',
        )}
      </Note>
      <Loaded query={nearby} label={t('library.addDevice.broker.listening', 'Listening…')}>
        {() =>
          rows.length === 0 ? (
            <EmptyLine>
              {t(
                'library.addDevice.broker.nothingNearby',
                'Nothing recognised is heard yet. Wake the device, or bring it closer to a scanner of the house.',
              )}
            </EmptyLine>
          ) : (
            <fieldset disabled={add.isPending} className="contents">
              <ChoiceCards
                label={t('library.addDevice.broker.nearbyTitle', 'Nearby devices')}
                className="max-h-80 min-w-0 overflow-y-auto"
              >
                {rows.map((item) => {
                  const isInHouse = item.deviceId !== null;
                  const label = claimOf(item)?.model ?? item.name;

                  return (
                    <ChoiceCard
                      key={item.address}
                      isChosen={item.address === chosen?.address}
                      isDisabled={isInHouse}
                      onSelect={() => {
                        setPicked(item.address);
                      }}
                      trailing={
                        isInHouse ? (
                          t('brokers.bluetooth.nearby.inHouse', 'In the house')
                        ) : (
                          <SignalBars
                            lit={rssiBars(item.rssi)}
                            label={t('brokers.bluetooth.dbm', '{{rssi}} dBm', { rssi: item.rssi })}
                          />
                        )
                      }
                    >
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span
                          className={cn(
                            'truncate text-ui font-medium',
                            label === null ? 'text-foreground-muted italic' : 'text-foreground',
                          )}
                        >
                          {label ?? t('brokers.bluetooth.unnamed', 'Unnamed')}
                        </span>
                        <span className="truncate font-mono text-mono-caption text-foreground-muted">
                          {item.address} ·{' '}
                          {t('brokers.bluetooth.dbm', '{{rssi}} dBm', { rssi: item.rssi })}
                        </span>
                      </span>
                    </ChoiceCard>
                  );
                })}
              </ChoiceCards>
            </fieldset>
          )
        }
      </Loaded>
      {heardBy.length === 0 ? null : (
        <p className="text-caption text-foreground-subtle">
          {t('library.addDevice.broker.heardBy', 'Heard by {{scanners}}.', {
            scanners: new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(heardBy),
          })}
        </p>
      )}
      <MutationErrors errors={[add.error]} />
      <StepFooter host={props.footer} onBack={props.onBack}>
        <ContinueButton
          disabled={chosen === undefined}
          isBusy={add.isPending}
          onClick={() => {
            if (chosen !== undefined) {
              add.mutate(chosen);
            }
          }}
        />
      </StepFooter>
    </>
  );
}
