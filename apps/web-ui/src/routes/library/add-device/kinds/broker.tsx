/**
 * A `broker` connection: one of the platform's brokers (Matter, Bluetooth, infrared…) owns the
 * steps, and the vendor adds only how its devices are recognised (ROOT PLAN_INTEGRATIONS_V2.md
 * §5.3, §5.9). The steps are the broker's, in `broker/`.
 */
import { BrokerFlow } from '@/routes/library/add-device/kinds/broker/flow';
import type { KindProps } from '@/routes/library/add-device/kinds/kind';

/**
 * The steps of a `broker` connection.
 *
 * @param props - See {@link KindProps}.
 * @returns The current step, or nothing for a connection that names no broker.
 */
export function BrokerKind(props: KindProps) {
  const { broker } = props.connection;

  return broker === null ? null : (
    <BrokerFlow
      broker={broker}
      vendor={props.vendor}
      connection={props.connection}
      opening={null}
      leading={props.leading}
      footer={props.footer}
      onBack={props.onBack}
      onDone={props.onDone}
      canCreateTags={props.canCreateTags}
    />
  );
}
