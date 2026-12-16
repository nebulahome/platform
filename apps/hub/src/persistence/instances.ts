/**
 * Reading the integration instances an owner configured, and reporting what became of them.
 *
 * An instance is an integration device: a `registry.devices` row with a slug, which is the id
 * `hub` knows it by. Configuration is written by `api` on the owner's behalf and read here;
 * runtime status is written here and read by everyone else. The grant says the same thing -
 * `nebula_hub` may select from the table and update three columns of it - so a mistake in this
 * file fails against the database rather than quietly overwriting an owner's settings.
 */
import { and, eq, isNotNull } from 'drizzle-orm';

import {
  integrationStateSchema,
  type IntegrationState,
  type JsonObject,
  type ReloadReply,
} from '@nebulahome/contracts';
import { openSecrets, schema, type Database } from '@nebulahome/db';

/** One configured instance, as `hub` needs it. */
export type IntegrationInstance = {
  /** The device's slug: the bus's `integrationId`, and what its entity ids start with. */
  readonly id: string;

  /** What its owner called it, as it was when the instance started. */
  readonly name: string;

  /** The bundle providing the driver. */
  readonly kind: string;
  readonly kindVersion: string;
  readonly transport: string;
  readonly transportConfig: JsonObject;
  readonly options: JsonObject;
  readonly isEnabled: boolean;

  /** Which of its vendor's connections reaches it. */
  readonly connectionId: string | null;
};

/** The columns an instance is built from. */
const INSTANCE_COLUMNS = {
  id: schema.registry.devices.slug,
  name: schema.registry.devices.name,
  kind: schema.registry.devices.kind,
  kindVersion: schema.registry.devices.kindVersion,
  transport: schema.registry.devices.transport,
  transportConfig: schema.registry.devices.transportConfig,
  options: schema.registry.devices.options,
  isEnabled: schema.registry.devices.isEnabled,
  connectionId: schema.registry.devices.connectionId,
};

/** One row, as {@link INSTANCE_COLUMNS} selects it. */
type InstanceRow = Readonly<Record<'id' | 'kind' | 'kindVersion' | 'transport', string | null>> & {
  readonly name: string;
  readonly transportConfig: unknown;
  readonly options: unknown;
  readonly isEnabled: boolean;
  readonly connectionId: string | null;
};

/**
 * Types one row's columns.
 *
 * The four text columns are nullable on `registry.devices` as a whole, but
 * `devices_integration_columns` sets all of them on every row that has a slug, and only rows
 * with a slug are read here: the empty answer narrows the types and is never given.
 *
 * @param row - As selected.
 * @returns The instance, alone.
 */
function asInstance(row: InstanceRow): IntegrationInstance[] {
  const { id, kind, kindVersion, transport } = row;

  return id === null || kind === null || kindVersion === null || transport === null
    ? []
    : [
        {
          id,
          name: row.name,
          kind,
          kindVersion,
          transport,
          transportConfig: row.transportConfig as JsonObject,
          options: row.options as JsonObject,
          isEnabled: row.isEnabled,
          connectionId: row.connectionId,
        },
      ];
}

/**
 * Reads every configured instance: every device with a slug.
 *
 * Disabled ones are read too rather than filtered in SQL: `hub` reports a status for each, and an
 * instance that vanished from the list would leave whatever it last said standing in the
 * interface forever.
 *
 * @param db - A connected database handle.
 * @returns The instances, oldest first.
 */
export async function loadInstances(db: Database): Promise<IntegrationInstance[]> {
  const rows = await db
    .select(INSTANCE_COLUMNS)
    .from(schema.registry.devices)
    .where(isNotNull(schema.registry.devices.slug))
    .orderBy(schema.registry.devices.createdAt);

  return rows.flatMap(asInstance);
}

/**
 * Reads one configured instance.
 *
 * @param db - A connected database handle.
 * @param id - Which instance.
 * @returns The instance, or undefined when no row has that id - a row the owner deleted between
 * asking for a reload and the reload happening.
 */
export async function loadInstance(
  db: Database,
  id: string,
): Promise<IntegrationInstance | undefined> {
  const [row] = await db
    .select(INSTANCE_COLUMNS)
    .from(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, id))
    .limit(1);

  return row === undefined ? undefined : asInstance(row)[0];
}

/**
 * Opens the secrets an instance was stored with.
 *
 * `api` seals a password before it reaches the row; the transport needs it as typed. This is the
 * one place the two meet, and it is called when an instance starts rather than when the rows are
 * read, so that a key which no longer opens one instance's secrets fails that instance - with a
 * message naming the key - and not the whole load.
 *
 * @param instance - As read from the registry.
 * @param secretsKey - The installation's key.
 * @returns The same instance with every sealed value replaced by what it held.
 * @throws {ConfigurationError} When a value was sealed with another key.
 */
export function openInstance(
  instance: IntegrationInstance,
  secretsKey: Buffer,
): IntegrationInstance {
  return {
    ...instance,
    transportConfig: openSecrets(instance.transportConfig, secretsKey),
    options: openSecrets(instance.options, secretsKey),
  };
}

/**
 * Reads back where an instance ended up.
 *
 * @param db - A connected database handle.
 * @param id - Which instance.
 * @returns Its state and last error - `stopped` and nothing when no row has that id.
 */
export async function readStatus(db: Database, id: string): Promise<ReloadReply> {
  const [row] = await db
    .select({
      state: schema.registry.devices.state,
      lastError: schema.registry.devices.lastError,
    })
    .from(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, id))
    .limit(1);

  return row === undefined
    ? { state: 'stopped', lastError: null }
    : { state: integrationStateSchema.parse(row.state), lastError: row.lastError };
}

/** How long a reason written next to the state may be: a sentence, not a stack trace. */
const MAXIMUM_REASON_LENGTH = 512;

/**
 * Records why an instance still listening has not heard its device, next to the state.
 *
 * Only while the row says `identifying`: a reason landing after the device was found, or after
 * the instance was stopped, would describe something that is no longer happening. The state is
 * left alone - the search goes on - and the next state written clears the reason.
 *
 * @param db - A connected database handle.
 * @param id - The instance.
 * @param reason - Why, in an owner's words.
 * @returns A promise that settles once the row is written, or found not listening.
 */
export async function recordListening(db: Database, id: string, reason: string): Promise<void> {
  await db
    .update(schema.registry.devices)
    .set({ lastError: reason.slice(0, MAXIMUM_REASON_LENGTH) })
    .where(
      and(eq(schema.registry.devices.slug, id), eq(schema.registry.devices.state, 'identifying')),
    );
}

/**
 * Records what became of an instance.
 *
 * @param db - A connected database handle.
 * @param id - The instance.
 * @param state - What it is doing now.
 * @param lastError - Why, when it failed. Cleared on any other state, so that a message from an
 * hour ago cannot be read as describing what is happening now.
 * @returns A promise that settles once the row is written.
 */
export async function recordStatus(
  db: Database,
  id: string,
  state: IntegrationState,
  lastError?: string,
): Promise<void> {
  await db
    .update(schema.registry.devices)
    .set({
      state: integrationStateSchema.parse(state),
      lastError: state === 'failed' ? (lastError ?? 'Failed for an unrecorded reason') : null,
      ...(state === 'running' ? { lastStartedAt: new Date() } : {}),
    })
    .where(eq(schema.registry.devices.slug, id));
}
