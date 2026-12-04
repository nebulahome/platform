/**
 * Adding on its own what a vendor adds on its own: which devices, under which names, and what
 * happens when one cannot be added. Their ids are `addDevice`'s to make, tested with it.
 *
 * The hub's list and the adding are stand-ins: what `createDevice` checks is the devices routes'
 * to test, and what is asserted here is what the service decides.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  discoveredDeviceSchema,
  type DeviceView,
  type DiscoveredDevice,
  type DiscoveryAdopt,
} from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';

import { AutoAdoption } from './auto-adoption.js';
import type { DevicesContext } from './devices.js';

/**
 * A Zigbee device just paired, as the hub proposes it.
 *
 * @param id - The candidate's id.
 * @param name - What it called itself.
 * @param adoption - Who adds it.
 * @returns The candidate.
 */
function paired(id: string, name: string | null, adoption = 'automatic'): DiscoveredDevice {
  return discoveredDeviceSchema.parse({
    id,
    connectionId: 'mqtt',
    vendorId: 'zigbee2mqtt',
    driverId: 'device',
    kind: 'zigbee2mqtt/device',
    source: 'module',
    address: 'zigbee2mqtt',
    externalId: `0x00158d000${id.slice(0, 7)}`,
    name,
    model: 'Zigbee device',
    modelChoices: ['Zigbee device'],
    modelCode: 'device',
    swVersion: null,
    transportConfig: {},
    adoption,
    firstSeenAt: '2026-09-28T10:00:00.000Z',
    lastSeenAt: '2026-09-28T10:00:00.000Z',
  });
}

/**
 * The service over stand-ins, and what it did.
 *
 * @param candidates - What the hub proposes.
 * @param refuse - Why adding a candidate fails, by its id.
 * @param rehomed - The Matter devices handed to an integration installed since.
 * @returns The service, what it added and what it recorded.
 */
function service(
  candidates: DiscoveredDevice[],
  refuse: Record<string, string> = {},
  rehomed: { deviceId: string; kind: string }[] = [],
) {
  const added: { candidateId: string; body: DiscoveryAdopt }[] = [];
  const record = vi.fn(async () => Promise.resolve());
  const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });
  const warn = vi.spyOn(logger, 'warn');
  const adoption = new AutoAdoption({
    contextFor: (traceId) => ({ logger, traceId }) as unknown as DevicesContext,
    audit: { record },
    list: async () => Promise.resolve(candidates),
    rehome: async () => Promise.resolve(rehomed),

    /**
     * Adds a device, or fails the way it was told to.
     *
     * @param context - Unused.
     * @param candidateId - Which.
     * @param body - What with.
     * @returns The device added.
     */
    adopt: async (context, candidateId, body) => {
      const reason = refuse[candidateId];

      if (reason !== undefined) {
        throw new Error(reason);
      }

      added.push({ candidateId, body });

      const candidate = candidates.find((each) => each.id === candidateId);

      if (candidate === undefined) {
        throw new Error('fixture');
      }

      // What the service reads of the device added; the rest is the devices routes' to test.
      const view = { id: candidateId, kind: candidate.kind, model: candidate.model };

      return Promise.resolve({
        deviceId: candidateId,
        kind: candidate.kind,
        model: candidate.model ?? '',
        device: view as unknown as DeviceView,
        candidate,
      });
    },
  });

  return { adoption, added, record, warn };
}

describe('AutoAdoption', () => {
  it('adds what a vendor adds on its own, named as it named itself, and leaves the rest', async () => {
    const { adoption, added, record } = service([
      paired('aaaaaaaaaaaaaaaa', 'Aqara MCCGQ11LM'),
      paired('bbbbbbbbbbbbbbbb', 'Hall lamp'),
      paired('cccccccccccccccc', 'A printer', 'owner'),
    ]);

    await adoption.settle();

    expect(added.map((each) => [each.candidateId, each.body.name])).toEqual([
      ['aaaaaaaaaaaaaaaa', 'Aqara MCCGQ11LM'],
      ['bbbbbbbbbbbbbbbb', 'Hall lamp'],
    ]);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'device.create', isSystem: true }),
    );
  });

  it('adds before it hands devices over or looks for twins, so a twin added now is offered', async () => {
    const steps: string[] = [];
    const candidate = paired('aaaaaaaaaaaaaaaa', 'Bot');
    const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });
    const adoption = new AutoAdoption({
      contextFor: (traceId) => ({ logger, traceId }) as unknown as DevicesContext,
      audit: { record: async () => Promise.resolve() },
      list: async () => Promise.resolve([candidate]),
      rehome: async () => {
        steps.push('rehome');

        return Promise.resolve([]);
      },
      offerTwins: async () => {
        steps.push('twins');

        return Promise.resolve(0);
      },
      adopt: async (context, candidateId, body) => {
        steps.push('adopt');

        return Promise.resolve({
          deviceId: 'zigbee2mqtt-bot',
          kind: candidate.kind,
          model: 'Zigbee device',
          device: {
            id: 'zigbee2mqtt-bot',
            name: body.name,
            kind: candidate.kind,
          } as unknown as DeviceView,
          candidate,
        });
      },
    });

    await adoption.settle();

    expect(steps).toEqual(['adopt', 'rehome', 'twins']);
  });

  it('hands a Matter device to the integration installed since, and records it', async () => {
    const { adoption, record } = service([], {}, [
      { deviceId: 'matter-plug', kind: 'shelly/matter' },
    ]);

    await adoption.settle();

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'device.update',
        resourceId: 'matter-plug',
        details: { via: 'discovery', kind: 'shelly/matter' },
      }),
    );
  });

  it('names one that said nothing by its model', async () => {
    const { adoption, added } = service([paired('aaaaaaaaaaaaaaaa', null)]);

    await adoption.settle();

    expect(added[0]?.body.name).toBe('Zigbee device');
  });

  it('keeps going past one it cannot add, and says why once, not every time', async () => {
    const { adoption, added, warn } = service(
      [paired('aaaaaaaaaaaaaaaa', 'Broken'), paired('bbbbbbbbbbbbbbbb', 'Fine')],
      { aaaaaaaaaaaaaaaa: 'Set up Zigbee2MQTT first' },
    );

    await adoption.settle();
    await adoption.settle();

    expect(added.map((each) => each.body.name)).toEqual(['Fine', 'Fine']);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
