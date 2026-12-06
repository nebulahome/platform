/**
 * A `device` connection: one address, one device, recognised by asking it (ROOT
 * PLAN_INTEGRATIONS_V2.md §5.3). The address suggests the devices heard on the network.
 */
import { useTranslation } from 'react-i18next';

import type { KindProps } from '@/routes/library/add-device/kinds/kind';
import { RecognisedFlow } from '@/routes/library/add-device/recognised-flow';

/**
 * The steps of a `device` connection.
 *
 * @param props - See {@link KindProps}.
 * @returns The current step.
 */
export function DeviceKind(props: KindProps) {
  const { t } = useTranslation();
  const hasSecret = props.connection.fields.some((field) => field.type === 'secret');

  return (
    <RecognisedFlow
      {...props}
      config={{
        fieldsLabel: t('library.addDevice.stepAddress', 'Address'),
        fieldsTitle: t('library.addDevice.networkAddress', 'Network address'),
        fieldsDescription: hasSecret
          ? t(
              'library.addDevice.addressAndPassword',
              'Where the device answers on your network and, if you set one, its password.',
            )
          : t('library.addDevice.addressOnly', 'Where the device answers on your network.'),
        /**
         * What the wait says.
         *
         * @param address - What is asked.
         * @returns The line.
         */
        asking: (address) =>
          t('library.addDevice.askingWhatItIs', 'Nebula is asking {{address}} what it is.', {
            address,
          }),
        hasSuggestions: true,
        hasChildren: false,
        isRecognised: true,
      }}
    />
  );
}
