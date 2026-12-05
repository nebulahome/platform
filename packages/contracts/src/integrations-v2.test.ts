/**
 * The schemas integrations v2 adds (ROOT PLAN_INTEGRATIONS_V2.md §5.3, §5.6, §5.7, §5.11): one
 * test each for what they accept and what they refuse.
 */
import { describe, expect, it } from 'vitest';

import { dashboardCardSchema } from './api-dashboards.js';
import { connectionIdSchema, connectionViewSchema } from './connections.js';
import { pairingBeginRequestSchema, pairingStepSchema } from './pairing.js';
import { declaredFieldSchema, resolveField } from './standard-fields.js';

describe('connectionViewSchema', () => {
  it('takes a connection with its fields and transports', () => {
    const parsed = connectionViewSchema.parse({
      id: 'local',
      kind: 'device',
      name: null,
      isAddable: true,
      account: null,
      broker: null,
      fields: [],
      constants: { port: 80 },
      transports: ['http'],
      driverIds: ['plug'],
      adoption: 'owner',
    });

    expect(parsed.kind).toBe('device');
    expect(parsed.constants).toEqual({ port: 80 });
  });

  it('refuses an id that is not a lower-case slug, and a connection with no transport', () => {
    expect(connectionIdSchema.safeParse('Local').success).toBe(false);
    expect(
      connectionViewSchema.safeParse({
        id: 'cloud',
        kind: 'cloud',
        name: 'Cloud',
        isAddable: true,
        account: 'required',
        broker: null,
        fields: [],
        constants: {},
        transports: [],
        driverIds: [],
        adoption: 'automatic',
      }).success,
    ).toBe(false);
  });

  it('says who adds what a connection finds, the owner or the platform', () => {
    const view = {
      id: 'cloud',
      kind: 'cloud',
      name: null,
      isAddable: true,
      account: 'required',
      broker: null,
      fields: [],
      constants: {},
      transports: ['http'],
      driverIds: ['plug'],
    };

    expect(connectionViewSchema.parse({ ...view, adoption: 'automatic' }).adoption).toBe(
      'automatic',
    );
    expect(connectionViewSchema.safeParse({ ...view, adoption: 'judge' }).success).toBe(false);
    expect(connectionViewSchema.safeParse(view).success).toBe(false);
  });
});

describe('pairing', () => {
  it('starts a flow for a connection of a vendor', () => {
    const parsed = pairingBeginRequestSchema.parse({
      target: { owner: 'connection', vendorId: 'acme', connectionId: 'local' },
      values: { host: '192.168.1.60' },
    });

    expect(parsed.target.owner).toBe('connection');
  });

  it('says why a flow failed, and whether the device may only be asleep', () => {
    const step = pairingStepSchema.parse({
      kind: 'failed',
      message: 'Nothing answered at 192.168.1.60',
      field: 'host',
      canAddAnyway: true,
    });

    expect(step.kind === 'failed' && step.canAddAnyway).toBe(true);
    expect(pairingStepSchema.safeParse({ kind: 'choose', flowId: 'x' }).success).toBe(false);
  });
});

describe('resolveField', () => {
  it('spells out a standard field, keeping the integration help and required flag', () => {
    const field = resolveField({ key: 'host', use: 'host', help: 'The bridge', isRequired: true });

    expect(field).toMatchObject({
      key: 'host',
      type: 'text',
      label: 'Address',
      help: 'The bridge',
      isRequired: true,
      use: 'host',
    });
  });

  it('refuses a spelled-out field that names a standard one', () => {
    const declared = { key: 'host', use: 'host', type: 'text', label: 'Host', pattern: '.*' };

    expect(declaredFieldSchema.safeParse(declared).success).toBe(false);
    expect(declaredFieldSchema.safeParse({ key: 'host', use: 'host' }).success).toBe(true);
  });

  it('passes a field written out in full through as it is', () => {
    const field = resolveField({
      key: 'pin',
      type: 'text',
      label: 'PIN',
      isRequired: false,
      maxLength: 8,
    });

    expect(field).toMatchObject({ key: 'pin', label: 'PIN' });
  });
});

describe('the extension card', () => {
  const card = {
    id: 'c4rd0001',
    x: 0,
    y: 0,
    w: 2,
    h: 2,
    type: 'extension',
    cardId: 'duo',
    title: null,
    options: { device: 'acme-duo' },
  };

  it('names its source: a package or an integration', () => {
    for (const source of [
      { kind: 'package', id: 'music' },
      { kind: 'integration', id: 'acme' },
    ]) {
      expect(dashboardCardSchema.safeParse({ ...card, source }).success, source.kind).toBe(true);
    }
  });

  it('is the only way a package card is written', () => {
    expect(
      dashboardCardSchema.safeParse({ ...card, type: 'package', packageId: 'music' }).success,
    ).toBe(false);
  });
});
