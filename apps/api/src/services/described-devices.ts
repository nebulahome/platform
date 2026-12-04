/**
 * A device described again because it was set up differently: a Bot switched from press to
 * switch mode in its vendor's app.
 *
 * `core` removes the entities it no longer has and adds the new ones, and says so on the bus.
 * What follows here is what the house needs besides: a line in the device's Activity - kept in
 * the audit log, which the Activity reads beside the state history - and, on a linked device, the
 * new readings linked to the other ways' readings of the same key, as linking the two did.
 *
 * A device added as a second way into one already in the house (D12) is linked when it is added,
 * but has no entities until `core` first registers it, which is said as `added` - seconds later,
 * or once a sleeping device wakes. Its readings are linked then, the same way.
 */
import { and, eq, isNotNull } from 'drizzle-orm';

import { ulid, type BusClient, type BusSubscription } from '@nebulahome/bus';
import { busSubjects, deviceEventSchema, type DeviceEventPayload } from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';

import type { AuditLog } from './audit.js';
import type { DevicesContext } from './devices.js';
import { linkDescribedWay, syncLinksOnCore } from './links.js';

/** The audit action a device described again is recorded under. */
export const DESCRIBED_ACTION = 'device.describe';

/** What following described devices needs. */
export type DescribedDevicesOptions = {
  /**
   * The collaborators, for one device.
   *
   * @param traceId - The unit of work.
   * @returns The context.
   */
  readonly contextFor: (traceId: string) => DevicesContext;
  readonly audit: Pick<AuditLog, 'record'>;
};

/**
 * Records one device described again and links its new readings.
 *
 * @param options - See {@link DescribedDevicesOptions}.
 * @param event - What `core` said.
 * @returns Once done; a failure is logged, not thrown.
 */
export async function onDescribed(
  options: DescribedDevicesOptions,
  event: DeviceEventPayload,
): Promise<void> {
  const { described } = event;

  // Described again with the same entities: nothing happened that the Activity could say.
  if (described === undefined || described.added.length + described.removed.length === 0) {
    return;
  }

  const context = options.contextFor(ulid());

  try {
    await options.audit.record({
      action: DESCRIBED_ACTION,
      resourceType: 'device',
      resourceId: event.deviceId,
      result: 'success',
      isSystem: true,
      traceId: context.traceId,
      details: described,
    });
    await syncLinksOnCore(context, await linkDescribedWay(context, event.deviceId));
  } catch (error: unknown) {
    context.logger.warn(
      { err: error, deviceId: event.deviceId },
      'Could not follow a device described again',
    );
  }
}

/**
 * Links the readings of a second way into a device, once `core` registered it for the first time.
 *
 * @param options - See {@link DescribedDevicesOptions}.
 * @param event - What `core` said.
 * @returns Once done; a failure is logged, not thrown.
 */
export async function onAdded(
  options: DescribedDevicesOptions,
  event: DeviceEventPayload,
): Promise<void> {
  const context = options.contextFor(ulid());

  try {
    const { devices } = schema.registry;
    // Only a way into another device: every other device added has nothing to link.
    const [way] = await context.db
      .select({ id: devices.id })
      .from(devices)
      .where(and(eq(devices.slug, event.deviceId), isNotNull(devices.linkedTo)))
      .limit(1);

    if (way !== undefined) {
      await syncLinksOnCore(context, await linkDescribedWay(context, event.deviceId));
    }
  } catch (error: unknown) {
    context.logger.warn(
      { err: error, deviceId: event.deviceId },
      'Could not link the readings of a device added as a second way in',
    );
  }
}

/**
 * Follows the devices `core` adds and describes again.
 *
 * @param client - The bus.
 * @param options - See {@link DescribedDevicesOptions}.
 * @returns The subscription to both.
 */
export function followDescribedDevices(
  client: BusClient,
  options: DescribedDevicesOptions,
): BusSubscription {
  const subscriptions = [
    client.subscribe(busSubjects.deviceEvent('updated'), deviceEventSchema, (event) => {
      void onDescribed(options, event);
    }),
    client.subscribe(busSubjects.deviceEvent('added'), deviceEventSchema, (event) => {
      void onAdded(options, event);
    }),
  ];

  return {
    /** Stops following both. */
    unsubscribe: (): void => {
      for (const subscription of subscriptions) {
        subscription.unsubscribe();
      }
    },
  };
}
