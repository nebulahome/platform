/**
 * A `gateway` connection: a bridge added like any device, whose devices then all arrive through
 * it on their own (ROOT PLAN_INTEGRATIONS_V2.md D7, D25). Pairing it may ask for its button.
 */
import { useTranslation } from 'react-i18next';

import { connectionLabel } from '@/library/connections';
import type { KindProps } from '@/routes/library/add-device/kinds/kind';
import { RecognisedFlow } from '@/routes/library/add-device/recognised-flow';

/**
 * The steps of a `gateway` connection.
 *
 * @param props - See {@link KindProps}.
 * @returns The current step.
 */
export function GatewayKind(props: KindProps) {
  const { t } = useTranslation();
  const name = connectionLabel(props.connection);

  return (
    <RecognisedFlow
      {...props}
      config={{
        fieldsLabel: name,
        fieldsTitle: name,
        fieldsDescription: t(
          'library.addDevice.gatewayNote',
          'Pick the one found on your network, or type its address. Its devices are added once it is.',
        ),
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
        hasChildren: true,
        isRecognised: true,
      }}
    />
  );
}
