/**
 * A `service` connection: fields and nothing to recognise, a place or a price zone (ROOT
 * PLAN_INTEGRATIONS_V2.md D9). The hub connects at once and Details follows.
 */
import { useTranslation } from 'react-i18next';

import { connectionLabel } from '@/library/connections';
import type { KindProps } from '@/routes/library/add-device/kinds/kind';
import { RecognisedFlow } from '@/routes/library/add-device/recognised-flow';

/**
 * The steps of a `service` connection.
 *
 * @param props - See {@link KindProps}.
 * @returns The current step.
 */
export function ServiceKind(props: KindProps) {
  const { t } = useTranslation();
  const name = connectionLabel(props.connection);

  return (
    <RecognisedFlow
      {...props}
      config={{
        fieldsLabel: name,
        fieldsTitle: name,
        fieldsDescription: t(
          'library.addDevice.serviceNote',
          'What {{vendor}} needs to know; what it gives back becomes sensors.',
          { vendor: props.vendor.name },
        ),
        /**
         * What the wait says.
         *
         * @returns The line.
         */
        asking: () => t('library.addDevice.connecting', 'Connecting…'),
        hasSuggestions: false,
        hasChildren: false,
        isRecognised: false,
      }}
    />
  );
}
