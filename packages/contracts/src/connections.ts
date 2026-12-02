/**
 * Connections: the ways an integration's devices are reached (local network, a bridge, a cloud
 * account, a service, one of the platform's brokers). An integration declares them in
 * `connections/<id>/connection.json`; the schema of that file lives with the bundle loader
 * (`package-runtime`), because it reads the discovery grammar. What is here is what crosses the
 * bus and the API: the kinds, and a connection as the interface lists it.
 */
import { z } from 'zod';

import { setupFieldSchema } from './integration-setup.js';

/**
 * The kinds of connection.
 *
 * - `device`: one address, one device, recognised by asking it.
 * - `gateway`: one address, a device whose children arrive through it, all of them.
 * - `service`: fields and nothing to recognise (a place, a price zone).
 * - `cloud`: an account; every device on it is added.
 * - `broker`: one of the platform's brokers (Matter, Bluetooth…), which owns the steps.
 */
export const CONNECTION_KINDS = ['device', 'gateway', 'service', 'cloud', 'broker'] as const;

/** A kind of connection. */
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];

/** The platform's brokers a `broker` connection uses. */
export const CONNECTION_BROKERS = [
  'matter',
  'bluetooth',
  'modbus',
  'mqtt',
  'serial',
  'infrared',
] as const;

/** One of the platform's brokers. */
export type ConnectionBroker = (typeof CONNECTION_BROKERS)[number];

/** A connection's id: unique in its integration, the name of its folder. */
export const connectionIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,31}$/u, 'Must be lower case, digits and dashes');

/** A connection, as the interface lists it on the vendor page and in the wizard. */
export const connectionViewSchema = z.object({
  id: connectionIdSchema,
  kind: z.enum(CONNECTION_KINDS),

  /** English; the interface puts its own translated kind name when the integration gives none. */
  name: z.string().min(1).max(64).nullable(),

  /** False: devices only arrive by themselves (Zigbee2MQTT); the wizard does not offer it. */
  isAddable: z.boolean(),

  /** Whether the Account step comes first. A `cloud` connection is always `required`. */
  account: z.enum(['required', 'optional']).nullable(),

  /** For a `broker` connection, which broker. */
  broker: z.enum(CONNECTION_BROKERS).nullable(),

  /** What the Fields step asks, spelled out (standard fields resolved). */
  fields: z.array(setupFieldSchema).max(16),

  /** The transports it covers; a driver belongs to every connection that lists its transport. */
  transports: z.array(z.string().min(1).max(64)).min(1),
});

/** A connection, as the interface lists it. */
export type ConnectionView = z.output<typeof connectionViewSchema>;
