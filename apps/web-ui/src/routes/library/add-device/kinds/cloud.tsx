/**
 * A `cloud` connection: an account, and every device on it (ROOT PLAN_INTEGRATIONS_V2.md D25).
 * The person picks an account already signed in, or signs in here; the hub adds every device on
 * it by itself, and the last step lists them as they arrive. Devices the house does not need are
 * turned off later from the list.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ContinueButton, StepFooter, StepHead } from '@/components/wizard-parts';
import { signalled } from '@/lib/signalled';
import { fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { AccountStep } from '@/routes/library/add-device/account-step';
import type { KindProps } from '@/routes/library/add-device/kinds/kind';
import { AddedDevices, WaitingRow } from '@/routes/library/add-device/wizard-parts';
import { InsetRow } from '@/routes/library/inset-list';

/** How many devices the list shows before "and N more". */
const LISTED = 6;

/**
 * The steps of a `cloud` connection.
 *
 * @param props - See {@link KindProps}.
 * @returns The current step.
 */
export function CloudKind(props: KindProps) {
  const { t } = useTranslation();
  const { vendor, connection, footer, onDone } = props;
  const [account, setAccount] = useState<string | null>(null);
  const steps = [
    ...props.leading,
    t('library.addDevice.stepAccount', 'Account'),
    t('library.addDevice.stepDevices', 'Devices'),
  ];
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
    enabled: account !== null,
    refetchInterval: account === null ? false : 2000,
  });

  if (account === null) {
    return (
      <AccountStep
        vendor={vendor}
        isOptional={false}
        head={{
          steps,
          current: props.leading.length,
          title: vendor.account?.name ?? t('library.addDevice.stepAccount', 'Account'),
          description: t(
            'library.addDevice.everyDeviceOnTheAccount',
            'Every device on the account is added. Turn off the ones you don’t need later.',
          ),
        }}
        footer={footer}
        {...(props.onBack === undefined ? {} : { onBack: props.onBack })}
        onContinue={(id) => {
          setAccount(id);
        }}
      />
    );
  }

  const added = (devices.data ?? []).filter(
    (device) => device.vendorId === vendor.id && device.connectionId === connection.id,
  );
  const label = vendor.accounts.find((each) => each.id === account)?.label ?? '';

  return (
    <>
      <StepHead
        steps={steps}
        current={steps.length - 1}
        title={t('library.addDevice.devicesAdded', 'Devices added')}
        description={t(
          'library.addDevice.devicesAddedNote',
          'The devices on {{account}} are in the house. Devices you add to the account later join by themselves.',
          { account: label },
        )}
      />
      <AddedDevices devices={added.slice(0, LISTED)}>
        {added.length > LISTED ? (
          <InsetRow>
            <span className="text-ui-sm text-foreground-muted">
              {t('library.addDevice.andMore', 'and {{total}} more', {
                total: added.length - LISTED,
              })}
            </span>
          </InsetRow>
        ) : null}
        {added.length === 0 ? (
          <WaitingRow>
            {t('library.addDevice.waitingForTheAccount', 'Waiting for the account’s devices')}
          </WaitingRow>
        ) : null}
      </AddedDevices>
      <StepFooter host={footer}>
        <ContinueButton onClick={onDone} label={t('common.done', 'Done')} icon="check" />
      </StepFooter>
    </>
  );
}
