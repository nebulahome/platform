import { describe, expect, it } from 'vitest';

import {
  connectionFileSchema,
  connectionModulesOf,
  listsDriver,
  transportsOf,
  type ConnectionFile,
} from './connection.js';

/** A device on the local network, recognised by a probe. */
const LAN = {
  id: 'lan',
  kind: 'device',
  transports: ['http', { name: 'lan', module: './transport.js', wires: ['udp'] }],
  fields: [{ key: 'host', use: 'host', isRequired: true }],
  identify: {
    probe: { transport: 'http', op: 'get', args: { path: '/info' } },
    identity: { externalId: 'id', model: 'model' },
  },
};

/**
 * The messages a connection is refused with.
 *
 * @param connection - The `connection.json`.
 * @returns Each issue's message; none when it holds.
 */
function problemsOf(connection: Record<string, unknown>): string[] {
  const parsed = connectionFileSchema.safeParse(connection);

  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
}

/**
 * Reads a connection that holds.
 *
 * @param connection - The `connection.json`.
 * @returns It, parsed.
 */
function parse(connection: Record<string, unknown>): ConnectionFile {
  return connectionFileSchema.parse(connection);
}

describe('connectionFileSchema', () => {
  it('reads a device connection, addable and adopted by the owner unless it says otherwise', () => {
    expect(parse(LAN)).toMatchObject({ isAddable: true, adopt: 'owner', constants: {} });
  });

  it('refuses a field it does not know, and an id a folder could not have', () => {
    expect(problemsOf({ ...LAN, discovery: {} })).not.toEqual([]);
    expect(problemsOf({ ...LAN, id: 'Lan' })).not.toEqual([]);
  });

  it('holds a transport of its own to a bare name, which the vendor qualifies', () => {
    expect(
      problemsOf({ ...LAN, transports: [{ name: 'acme/lan', module: './transport.js' }] }),
    ).not.toEqual([]);
  });

  it('refuses fields on a broker connection: the broker asks', () => {
    expect(
      problemsOf({
        id: 'matter',
        kind: 'broker',
        use: 'matter',
        match: { match: [{ path: 'vendorId', equals: 1 }] },
        fields: [{ key: 'host', use: 'host' }],
      }),
    ).toEqual(['A broker connection asks nothing']);
  });

  it('refuses a cloud connection whose account is only optional', () => {
    const cloud = {
      id: 'cloud',
      kind: 'cloud',
      transports: ['acme/cloud'],
      find: [{ module: './a.js' }],
    };

    expect(problemsOf({ ...cloud, account: 'optional' })).toEqual([
      'A cloud connection always needs its account',
    ]);
    expect(problemsOf({ ...cloud, account: 'required' })).toEqual([]);
  });

  it('refuses an addable device connection that does not recognise the device', () => {
    const unrecognised = { ...LAN, identify: undefined };

    expect(problemsOf(unrecognised)).toHaveLength(1);
    expect(problemsOf({ ...unrecognised, isAddable: false })).toEqual([]);
    expect(problemsOf({ ...unrecognised, identify: { module: './identify.js' } })).toEqual([]);
  });

  it('refuses rules that do not probe on an addable connection: a typed address announces nothing', () => {
    expect(problemsOf({ ...LAN, identify: { identity: { model: 'model' } } })).toEqual([
      'A typed address has no announcement to read: the rules must probe the device',
    ]);
  });

  it('needs where the announcement names the model from a listening connection that does not probe', () => {
    const listening = { ...LAN, isAddable: false, find: [{ mdns: '_acme._tcp' }] };

    expect(problemsOf({ ...listening, identify: { identity: { name: 'instance' } } })).toEqual([
      'A connection that listens and does not probe must say where the announcement names the model',
    ]);
    expect(problemsOf({ ...listening, identify: { identity: { model: 'txt.md' } } })).toEqual([]);
  });

  it('refuses asking for a field the connection does not have', () => {
    const ask = [
      { when: { path: 'auth', equals: true }, fields: ['password'], message: 'Password' },
    ];

    expect(problemsOf({ ...LAN, identify: { ...LAN.identify, ask } })).toEqual([
      'password is not a field of the connection',
    ]);
    expect(
      problemsOf({
        ...LAN,
        fields: [...LAN.fields, { key: 'password', use: 'password' }],
        identify: { ...LAN.identify, ask },
      }),
    ).toEqual([]);
  });

  it("needs somewhere to hear a gateway's children", () => {
    expect(problemsOf({ ...LAN, kind: 'gateway', children: { find: [] } })).not.toEqual([]);
    expect(
      problemsOf({ ...LAN, kind: 'gateway', children: { find: [{ module: './children.js' }] } }),
    ).toEqual([]);
  });
});

describe('transportsOf and listsDriver', () => {
  it('qualifies a transport declared here, and reaches the drivers on what it lists', () => {
    const lan = parse(LAN);

    expect(transportsOf('acme', lan)).toEqual(['http', 'acme/lan']);
    expect(listsDriver('acme', lan, { kind: 'declarative', transport: 'acme/lan' })).toBe(true);
    expect(listsDriver('acme', lan, { kind: 'declarative', transport: 'matter' })).toBe(false);
  });

  it("reaches a broker's drivers: by its transport, or by kind for serial and infrared", () => {
    const matter = parse({
      id: 'matter',
      kind: 'broker',
      use: 'matter',
      match: { match: [{ path: 'vendorId', equals: 1 }] },
    });
    const serial = parse({
      id: 'usb',
      kind: 'broker',
      use: 'serial',
      match: { match: [{ path: 'vendorId', equals: '10c4' }] },
      transports: [{ name: 'line', module: './line.js' }],
    });
    const relay = { kind: 'serial', transport: 'acme/line' };

    expect(transportsOf('acme', matter)).toEqual(['matter']);
    expect(listsDriver('acme', matter, { kind: 'matter', transport: 'matter' })).toBe(true);
    expect(listsDriver('acme', serial, relay)).toBe(true);
    expect(listsDriver('acme', serial, { kind: 'code', transport: 'acme/line' })).toBe(false);
    expect(transportsOf('acme', serial)).toEqual(['acme/line']);
    expect(transportsOf('acme', parse({ id: 'ir', kind: 'broker', use: 'infrared' }))).toEqual([
      'infrared',
    ]);
  });

  it('lets only the serial broker list transports: what is spoken over the port it hands', () => {
    const usb = {
      id: 'usb',
      kind: 'broker',
      use: 'serial',
      match: { match: [{ path: 'vendorId', equals: '10c4' }] },
    };

    expect(problemsOf(usb)).not.toEqual([]);
    expect(problemsOf({ ...usb, transports: [] })).not.toEqual([]);
    expect(problemsOf({ ...usb, transports: ['acme/line'] })).toEqual([]);
    expect(
      problemsOf({
        id: 'matter',
        kind: 'broker',
        use: 'matter',
        match: { match: [{ path: 'vendorId', equals: 1 }] },
        transports: ['matter'],
      }),
    ).not.toEqual([]);
  });
});

describe('connectionModulesOf', () => {
  it('names every module, each once: transports, streams, listeners, judge and identify', () => {
    expect(
      connectionModulesOf(
        parse({
          ...LAN,
          streams: [{ name: 'camera', module: './camera.js' }],
          find: [{ mdns: '_acme._tcp' }, { module: './listen.js' }],
          identify: { module: './identify.js' },
          adopt: { module: './listen.js' },
        }),
      ),
    ).toEqual(['./listen.js', './transport.js', './camera.js', './identify.js']);
  });

  it("names the serial broker's own transport", () => {
    expect(
      connectionModulesOf(
        parse({
          id: 'usb',
          kind: 'broker',
          use: 'serial',
          match: { match: [{ path: 'vendorId', equals: '10c4' }] },
          transports: [{ name: 'line', module: './line.js' }],
        }),
      ),
    ).toEqual(['./line.js']);
  });
});
