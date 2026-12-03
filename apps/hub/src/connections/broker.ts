/**
 * A `broker` connection: one of the platform's brokers runs the steps (ROOT
 * PLAN_INTEGRATIONS_V2.md §5.3).
 *
 * Matter commissioning, Bluetooth, Modbus, MQTT, serial ports and infrared remotes keep their own
 * flows and routes; the vendor adds only its recognition rules, which discovery reads as each
 * broker hands its devices over (`origin: broker`). Nothing of it is paired through here.
 */
import { ValidationError } from '@nebulahome/contracts';

import type { LoadedConnection } from '../services/bundles.js';

/** Each broker's page, as the owner knows it. */
const BROKER_PAGES = {
  matter: 'Matter',
  bluetooth: 'Bluetooth',
  modbus: 'Modbus',
  mqtt: 'MQTT',
  serial: 'Serial',
  infrared: 'Infrared',
} as const;

/**
 * Refuses to pair through a broker connection, saying where its devices are added.
 *
 * @param connection - The broker connection.
 * @throws {ValidationError} Always.
 */
export function refuseBroker(connection: LoadedConnection): never {
  const page = connection.file.kind === 'broker' ? BROKER_PAGES[connection.file.use] : 'broker';

  throw new ValidationError(`This connection is added from the ${page} page`, {
    details: { connectionId: connection.file.id },
  });
}
