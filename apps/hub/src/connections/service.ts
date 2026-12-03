/**
 * A `service` connection: no address and no recognition (ROOT PLAN_INTEGRATIONS_V2.md §5.3, D9).
 *
 * What the owner typed - a place, a key - is the device: the connection's one driver, its one
 * model when it has one, and an id of its own, since each place typed is a device of its own (two
 * OpenWeather locations are two devices).
 */
import { randomUUID } from 'node:crypto';

import type { PairingRunner } from '../services/pairing.js';

import {
  NO_IDENTITY,
  unknownModelOf,
  type ConnectionContext,
  type OnRecognised,
} from './candidates.js';

/**
 * What adds a device through a `service` connection: connected at once.
 *
 * @param context - The connection.
 * @param onRecognised - What the flow's owner makes of the device.
 * @param externalId - The device's id: a new one when adding, the device's own when changing it.
 * @returns The runner.
 */
export function serviceRunner(
  context: ConnectionContext,
  onRecognised: OnRecognised,
  externalId: string = randomUUID(),
): PairingRunner {
  const { vendor, connection } = context;

  return {
    vendorId: vendor.manifest.id,
    canAddAnywayOnError: false,

    /**
     * Connects at once: there is nothing to recognise.
     *
     * @returns The `connected` step.
     */
    begin: () =>
      Promise.resolve({
        kind: 'connected',

        /**
         * Hands the device to the flow's owner.
         *
         * @param values - What was typed, sealed.
         * @returns The last step.
         */
        finish: async (values) =>
          onRecognised(
            [
              {
                identity: { ...NO_IDENTITY, externalId },
                association: unknownModelOf(vendor, connection),
              },
            ],
            values,
          ),
      }),

    /**
     * Never called: nothing is asked.
     *
     * @returns A failure.
     */
    answer: () => Promise.reject(new Error('A service connection asks nothing')),
  };
}
