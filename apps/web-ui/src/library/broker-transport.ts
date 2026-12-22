/**
 * Which of the platform's brokers a device is reached through, from the transport its driver names.
 */
import { BROKER_IDS, MQTT_HOUSE_TRANSPORT, type BrokerId } from '@nebulahome/contracts';

/**
 * The broker a transport is, when the platform runs it.
 *
 * @param transport - The transport, as a driver names it: `bluetooth`, `switchbot/cloud`.
 * @returns The broker; undefined for a vendor's own transport.
 */
export function brokerOf(transport: string): BrokerId | undefined {
  const id = transport === MQTT_HOUSE_TRANSPORT ? 'mqtt' : transport;

  return BROKER_IDS.find((broker) => broker === id);
}
