/**
 * The broker's steps, picked by its broker: each broker is one file in this folder and one line
 * here (ROOT PLAN_INTEGRATIONS_V2.md §5.9, "Broker flows move into kinds/broker/*").
 */
import type { ComponentType } from 'react';

import type { ConnectionBroker } from '@nebulahome/contracts';

import { BluetoothFlow } from '@/routes/library/add-device/kinds/broker/bluetooth';
import { InfraredFlow } from '@/routes/library/add-device/kinds/broker/infrared';
import { MatterFlow } from '@/routes/library/add-device/kinds/broker/matter';
import { ModbusFlow } from '@/routes/library/add-device/kinds/broker/modbus';
import { MqttFlow } from '@/routes/library/add-device/kinds/broker/mqtt';
import type { BrokerFlowProps } from '@/routes/library/add-device/kinds/broker/props';
import { SerialFlow } from '@/routes/library/add-device/kinds/broker/serial';

/** Each broker's steps. */
const BROKER_FLOWS: Readonly<Record<ConnectionBroker, ComponentType<BrokerFlowProps>>> = {
  matter: MatterFlow,
  bluetooth: BluetoothFlow,
  modbus: ModbusFlow,
  mqtt: MqttFlow,
  serial: SerialFlow,
  infrared: InfraredFlow,
};

/**
 * Renders the steps of the broker it is given.
 *
 * @param props - See {@link BrokerFlowProps}.
 * @returns The broker's current step.
 */
export function BrokerFlow(props: BrokerFlowProps) {
  const Flow = BROKER_FLOWS[props.broker];

  return <Flow {...props} />;
}
