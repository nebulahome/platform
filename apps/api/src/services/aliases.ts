/**
 * Creating, changing, duplicating, deleting, importing and exporting aliases.
 *
 * An alias is an `alias.*` entity the platform owns (`source: derived`) on a device - the shared
 * virtual device "Aliases", a virtual device of the owner's, or a real device - plus a row in
 * `registry.aliases` holding what it behaves as, its parts, its code and its cases. What it reads
 * is worked out here on every save and written to `registry.alias_reads`: its parts' entities,
 * the entity ids its formulas and its code name. Every entity it reads requires `entity:read` of
 * whoever saves it; refusals never include an entity's value.
 *
 * **Where each write happens.** The API writes the rows - the entity, the alias, what it reads,
 * its capabilities and their params - and then asks `core` to take it in: `core` holds the
 * directory commands are routed by and the catalogue aliases are worked out from, and neither
 * learns about a row written behind its back. The state is never written here: `core` is the one
 * writer of entity state (ARCHITECTURE.md 4.3). Removing an alias goes through `core`, because
 * the entity must leave its memory in the same step as its rows.
 */
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';

import type { BusClient } from '@nebulahome/bus';
import {
  aliasActionReads,
  aliasCapabilities,
  aliasCapabilityParams,
  aliasCustomTypeSchema,
  aliasDisplaySchema,
  aliasEntryCode,
  aliasFileEntry,
  aliasesFile,
  aliasErrorSchema,
  aliasActionRunSchema,
  aliasPartIssues,
  aliasPartsReads,
  aliasPartsSchema,
  aliasCaseSchema,
  aliasStepTargets,
  aliasStoredValueIssues,
  aliasStoredValues,
  readStoredValues,
  aliasType,
  aliasTypeParts,
  ALIAS_FALLBACK_POLICIES,
  ALIAS_TYPE_IDS,
  busSubjects,
  ConflictError,
  CORE_REMOVE_ALIAS_METHOD,
  CORE_SERVICE,
  CORE_SET_ALIAS_VALUE_METHOD,
  CORE_SYNC_ALIAS_METHOD,
  defaultAliasParts,
  DeviceUnavailableError,
  formatEntityId,
  jsonObjectSchema,
  NotFoundError,
  packageManifestSchema,
  PermissionError,
  removeAliasReplySchema,
  replaceAliasEntity,
  setAliasValueReplySchema,
  syncAliasReplySchema,
  ValidationError,
  type AliasActionLastRun,
  type AliasActionRun,
  type AliasCreate,
  type AliasCustomField,
  type AliasCustomType,
  type AliasDetail,
  type AliasDeviceInput,
  type AliasFallbackPolicy,
  type AliasFile,
  type AliasFileEntry,
  type AliasHealth,
  type AliasInput,
  type AliasListItem,
  type AliasPartDef,
  type AliasParts,
  type AliasPartValue,
  type AliasSetupChange,
  type AliasStoredValues,
  type AliasTestTarget,
  type AliasTarget,
  type AliasTypeDef,
  type AliasTypeId,
  type AliasUpdate,
  type AliasUsedBy,
  type AliasVirtualDevice,
  type AliasView,
  type EntityId,
  type Identity,
  type JsonObject,
  referencesOfBlock,
  type AliasAction,
  ALIAS_READINGS,
  aliasPartEntities,
  partCommands,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { entityScopes, isPermitted, requirePermission } from '../auth/permissions.js';

import { checkCode } from './alias-code-check.js';
import { sanitizeAuditDetails } from './audit.js';
import { maskSecrets, sealSecrets } from './automation-secrets.js';
import { askCore } from './core-retry.js';
import { deviceViewIdOf } from './devices.js';
import { EFFECTIVE_AREA_ID, readTagKeys } from './entities.js';
import { mentions } from './links.js';

/** What the alias writes need beyond the database: the bus to `core`, and a log. */
export type AliasesContext = {
  readonly db: Database;

  /** The bus, or undefined while it is unreachable. */
  readonly bus: BusClient | undefined;

  /** The request's trace id, carried onto the bus. */
  readonly traceId: string;

  /** How long `core` has to answer. */
  readonly timeoutMs: number;

  /** Seals the Authorization header of an HTTP request a step sends. */
  readonly secretsKey: Buffer;

  readonly logger: PlatformLogger;
};

/** The shared virtual device's external id. */
const SHARED_DEVICE = 'aliases';

/** One alias as its rows hold it, before it is a view. */
type AliasRow = {
  readonly id: string;
  readonly rowId: string;
  readonly entityId: string;
  readonly name: string;
  readonly icon: string | null;
  readonly behavesAs: string;
  readonly customType: unknown;
  readonly parts: unknown;
  readonly storedValues: unknown;
  readonly code: string;
  readonly memory: unknown;
  readonly cases: unknown;
  readonly display: unknown;
  readonly debounceMs: number;
  readonly fallbackPolicy: string;
  readonly isEnabled: boolean;
  readonly lastError: unknown;
  readonly lastEvaluatedAt: Date | null;
  readonly createdAt: Date;
  readonly ownAreaId: string | null;
  readonly areaKey: string | null;
  readonly areaName: string | null;
  readonly deviceId: string | null;
  readonly deviceName: string | null;
  readonly deviceSource: string | null;
  readonly deviceExternalId: string | null;
  readonly deviceIntegrationId: string | null;
  readonly devicePackageId: string | null;
  readonly isAvailable: boolean | null;
};

/**
 * Reads alias rows with their entity, device, area and availability.
 *
 * @param db - The database.
 * @param where - Which, by a condition on the alias or its entity; all when absent.
 * @returns The rows, by name.
 */
async function aliasRows(db: Database, where?: ReturnType<typeof eq>): Promise<AliasRow[]> {
  const { aliases, entities, devices, areas, entityStates } = schema.registry;

  return db
    .select({
      id: aliases.id,
      rowId: entities.id,
      entityId: entities.entityId,
      name: entities.name,
      icon: entities.icon,
      behavesAs: aliases.behavesAs,
      customType: aliases.customType,
      parts: aliases.parts,
      storedValues: aliases.storedValues,
      code: aliases.code,
      memory: aliases.memory,
      cases: aliases.cases,
      display: aliases.display,
      debounceMs: aliases.debounceMs,
      fallbackPolicy: aliases.fallbackPolicy,
      isEnabled: aliases.isEnabled,
      lastError: aliases.lastError,
      lastEvaluatedAt: aliases.lastEvaluatedAt,
      createdAt: aliases.createdAt,
      ownAreaId: entities.areaId,
      areaKey: areas.key,
      areaName: areas.name,
      deviceId: devices.id,
      deviceName: devices.name,
      deviceSource: devices.source,
      deviceExternalId: devices.externalId,
      deviceIntegrationId: devices.slug,
      devicePackageId: devices.packageId,
      isAvailable: entityStates.isAvailable,
    })
    .from(aliases)
    .innerJoin(entities, eq(entities.id, aliases.entityId))
    .leftJoin(devices, eq(devices.id, entities.deviceId))
    .leftJoin(areas, eq(areas.id, EFFECTIVE_AREA_ID))
    .leftJoin(entityStates, eq(entityStates.entityId, entities.id))
    .where(where)
    .orderBy(asc(entities.name));
}

/**
 * The entities each alias reads, by alias id.
 *
 * @param db - The database.
 * @param ids - The aliases.
 * @returns Their reads.
 */
async function readsOf(db: Database, ids: readonly string[]): Promise<Map<string, EntityId[]>> {
  const reads = new Map<string, EntityId[]>();

  if (ids.length === 0) {
    return reads;
  }

  const rows = await db
    .select({
      aliasId: schema.registry.aliasReads.aliasId,
      entityId: schema.registry.aliasReads.entityId,
    })
    .from(schema.registry.aliasReads)
    .where(inArray(schema.registry.aliasReads.aliasId, [...ids]))
    .orderBy(asc(schema.registry.aliasReads.entityId));

  for (const row of rows) {
    reads.set(row.aliasId, [...(reads.get(row.aliasId) ?? []), row.entityId as EntityId]);
  }

  return reads;
}

/**
 * How an alias is doing.
 *
 * @param row - Its rows.
 * @returns Off, failing, unavailable or working.
 */
function healthOf(row: AliasRow): AliasHealth {
  if (!row.isEnabled) {
    return 'off';
  }

  if (row.lastError !== null) {
    return 'failing';
  }

  return row.isAvailable === false ? 'unavailable' : 'ok';
}

/**
 * The first words of what is wrong, for the list's second line.
 *
 * @param row - Its rows.
 * @returns The words, or null while it works.
 */
function problemOf(row: AliasRow): string | null {
  const error = aliasErrorSchema.safeParse(row.lastError);

  if (!error.success) {
    return null;
  }

  const where = error.data.line === null ? '' : `Line ${String(error.data.line)} · `;
  const text = `${where}${error.data.message}`;

  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
}

/**
 * The type of an alias row, when this version knows it.
 *
 * @param behavesAs - What the row says.
 * @returns The type.
 * @throws {ValidationError} When it is not one.
 */
function typeOf(behavesAs: string): AliasTypeDef {
  if (!(ALIAS_TYPE_IDS as readonly string[]).includes(behavesAs)) {
    throw new ValidationError(`Unknown alias type ${behavesAs}`);
  }

  return aliasType(behavesAs as AliasTypeId);
}

/**
 * An alias's rows as its list item.
 *
 * @param row - Its rows.
 * @param reads - What it reads.
 * @returns The item.
 */
function toListItem(row: AliasRow, reads: readonly EntityId[]): AliasListItem {
  return {
    id: row.id,
    entityId: row.entityId as EntityId,
    name: row.name,
    icon: row.icon,
    behavesAs: typeOf(row.behavesAs).id,
    area:
      row.areaKey === null || row.areaName === null
        ? null
        : { key: row.areaKey, name: row.areaName },
    device: {
      id:
        row.deviceId === null || row.deviceSource === null
          ? '00000000-0000-0000-0000-000000000000'
          : deviceViewIdOf({
              rowId: row.deviceId,
              source: row.deviceSource,
              integrationId: row.deviceIntegrationId,
              packageId: row.devicePackageId,
              externalId: row.deviceExternalId,
              name: row.deviceName ?? '',
            }),
      name: row.deviceName ?? 'Aliases',
      isVirtual: row.deviceSource === 'virtual',
      isShared: row.deviceSource === 'virtual' && row.deviceExternalId === SHARED_DEVICE,
    },
    isEnabled: row.isEnabled,
    health: healthOf(row),
    problem: problemOf(row),
    reads: [...reads],
  };
}

/**
 * An alias's rows as its whole view. Its sealed headers are still in it: {@link served} is what may
 * leave the server.
 *
 * @param row - Its rows.
 * @param reads - What it reads.
 * @returns The view.
 */
function toView(row: AliasRow, reads: readonly EntityId[]): AliasView {
  const custom = aliasCustomTypeSchema.nullable().safeParse(row.customType ?? null);
  const parts = aliasPartsSchema.safeParse(row.parts);
  // jsonb sorts keys by length: give them back in the type's order (a custom type's keep theirs).
  const order = typeOf(row.behavesAs).parts.map((def) => def.key);

  /**
   * Where a part goes.
   *
   * @param key - The part's key.
   * @returns Its place in the type, unknown keys last.
   */
  const rank = (key: string): number => (order.includes(key) ? order.indexOf(key) : order.length);
  const memory = jsonObjectSchema.safeParse(row.memory);
  const cases = aliasCaseSchema.array().safeParse(row.cases);
  const display = aliasDisplaySchema.safeParse(row.display);
  const lastError = aliasErrorSchema.nullable().safeParse(row.lastError ?? null);

  return {
    ...toListItem(row, reads),
    key: row.entityId.split('.')[1] ?? row.entityId,
    customType: custom.success ? custom.data : null,
    parts: parts.success
      ? Object.fromEntries(
          Object.entries(parts.data).toSorted(([left], [right]) => rank(left) - rank(right)),
        )
      : {},
    values: readStoredValues(row.storedValues),
    code: row.code,
    cases: cases.success ? cases.data : [],
    memory: memory.success ? memory.data : {},
    ifOneStops: (ALIAS_FALLBACK_POLICIES as readonly string[]).includes(row.fallbackPolicy)
      ? (row.fallbackPolicy as AliasFallbackPolicy)
      : 'unavailable',
    debounceMs: row.debounceMs,
    display: display.success ? display.data : { deviceClass: null, unit: null, precision: null },
    lastError: lastError.success ? lastError.data : null,
    lastEvaluatedAt: row.lastEvaluatedAt,
    createdAt: row.createdAt,
  };
}

/**
 * Lists every alias.
 *
 * @param db - The database.
 * @param logger - Where an alias left off the list is said.
 * @returns The aliases, by name.
 */
export async function listAliases(db: Database, logger: PlatformLogger): Promise<AliasListItem[]> {
  const rows = await aliasRows(db);
  const reads = await readsOf(
    db,
    rows.map((row) => row.id),
  );

  return rows.flatMap((row) => {
    try {
      return [toListItem(row, reads.get(row.id) ?? [])];
    } catch (error: unknown) {
      logger.warn(
        { aliasId: row.id, err: error },
        'An alias cannot be read; it is left off the list',
      );

      return [];
    }
  });
}

/**
 * Reads one alias whole.
 *
 * @param db - The database.
 * @param id - The alias.
 * @returns The view.
 * @throws {NotFoundError} When there is no such alias.
 */
export async function readAlias(db: Database, id: string): Promise<AliasView> {
  const [row] = await aliasRows(db, eq(schema.registry.aliases.id, id));

  if (row === undefined) {
    throw new NotFoundError('Alias not found', { details: { id } });
  }

  const reads = await readsOf(db, [id]);

  return toView(row, reads.get(id) ?? []);
}

/**
 * An alias as it may leave the server: the headers it keeps secret are masked.
 *
 * @param alias - The alias.
 * @returns A copy fit to send.
 */
export function served(alias: AliasView): AliasView {
  return { ...alias, parts: maskSecrets(alias.parts) };
}

/**
 * One alias with what it reads and what uses it: what its page shows.
 *
 * @param db - The database.
 * @param id - The alias.
 * @returns The alias, its inputs and its users.
 * @throws {NotFoundError} When there is no such alias.
 */
export async function aliasDetail(db: Database, id: string): Promise<AliasDetail> {
  const alias = await readAlias(db, id);
  const [inputs, usedBy, developerMode, targets, lastActionRuns] = await Promise.all([
    inputsOf(db, alias.reads),
    usedByOf(db, alias.entityId),
    isDeveloperMode(db),
    targetsOf(db, alias.parts),
    lastActionRunsOf(db, id),
  ]);

  return { alias: served(alias), inputs, usedBy, developerMode, targets, lastActionRuns };
}

/**
 * What an alias's actions act on - the entities they command, the scenes they apply, the
 * automations they start - named, and whether each is in the house.
 *
 * @param db - The database.
 * @param parts - The alias's parts.
 * @returns The targets: entities first, then scenes, then automations, each by the parts naming it.
 */
async function targetsOf(db: Database, parts: AliasParts): Promise<AliasTarget[]> {
  const byKind: Record<AliasTarget['kind'], Map<string, string[]>> = {
    entity: new Map(),
    scene: new Map(),
    automation: new Map(),
  };

  for (const [part, config] of Object.entries(parts)) {
    for (const action of config.actions ?? []) {
      const found = aliasStepTargets(action.then);

      for (const [kind, ids] of [
        ['entity', found.entities],
        ['scene', found.scenes],
        ['automation', found.automations],
      ] as const) {
        for (const targetId of ids) {
          const naming = byKind[kind].get(targetId) ?? [];

          if (!naming.includes(part)) {
            naming.push(part);
          }

          byKind[kind].set(targetId, naming);
        }
      }
    }
  }

  const { entities, scenes, automations } = schema.registry;
  const entityIds = [...byKind.entity.keys()];
  const sceneKeys = [...byKind.scene.keys()];
  const automationKeys = [...byKind.automation.keys()];
  const [entityRows, sceneRows, automationRows] = await Promise.all([
    entityIds.length === 0
      ? []
      : db
          .select({ id: entities.entityId, name: entities.name })
          .from(entities)
          .where(inArray(entities.entityId, entityIds)),
    sceneKeys.length === 0
      ? []
      : db
          .select({ id: scenes.key, name: scenes.name })
          .from(scenes)
          .where(inArray(scenes.key, sceneKeys)),
    automationKeys.length === 0
      ? []
      : db
          .select({ id: automations.key, name: automations.name })
          .from(automations)
          .where(inArray(automations.key, automationKeys)),
  ]);
  /**
   * Names by id.
   *
   * @param rows - The rows found.
   * @returns Their names.
   */
  const named = (rows: readonly { id: string; name: string }[]) =>
    new Map(rows.map((row) => [row.id, row.name]));
  const names = {
    entity: named(entityRows),
    scene: named(sceneRows),
    automation: named(automationRows),
  };

  return (['entity', 'scene', 'automation'] as const).flatMap((kind) =>
    [...byKind[kind]].map(([targetId, naming]) => ({
      kind,
      id: targetId,
      name: names[kind].get(targetId) ?? targetId,
      isPresent: names[kind].has(targetId),
      parts: naming,
    })),
  );
}

/**
 * How the last run of each of an alias's actions went.
 *
 * @param db - The database.
 * @param id - The alias.
 * @returns One per action that has run, newest first.
 */
async function lastActionRunsOf(db: Database, id: string): Promise<AliasActionLastRun[]> {
  const runs = schema.history.aliasActionRuns;
  const rows = await db
    .selectDistinctOn([runs.part, runs.actionId], {
      part: runs.part,
      actionId: runs.actionId,
      time: runs.time,
      result: runs.result,
      error: runs.error,
    })
    .from(runs)
    .where(eq(runs.aliasId, id))
    .orderBy(runs.part, runs.actionId, desc(runs.time));

  return rows
    .map((row) => ({
      part: row.part,
      actionId: row.actionId,
      at: row.time,
      result: row.result as AliasActionLastRun['result'],
      error: row.error,
    }))
    .toSorted((left, right) => right.at.getTime() - left.at.getTime());
}

/**
 * The runs of an alias's actions over the last days, newest first, with who sent each.
 *
 * @param db - The database.
 * @param id - The alias.
 * @param days - How many days back.
 * @returns The runs, at most 200.
 * @throws {NotFoundError} When there is no such alias.
 */
export async function actionRuns(
  db: Database,
  id: string,
  days: number,
): Promise<AliasActionRun[]> {
  await readAlias(db, id);

  const { aliasActionRuns } = schema.history;
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db
    .select()
    .from(aliasActionRuns)
    .where(and(eq(aliasActionRuns.aliasId, id), gte(aliasActionRuns.time, since)))
    .orderBy(desc(aliasActionRuns.time))
    .limit(200);
  const origins = await originNames(
    db,
    rows.map((row) => row.origin),
  );

  return rows.map((row) => {
    const origin = row.origin as { type?: unknown; id?: unknown };
    const originId = typeof origin.id === 'string' ? origin.id : null;

    return aliasActionRunSchema.parse({
      id: row.id,
      aliasId: row.aliasId,
      part: row.part,
      actionId: row.actionId,
      time: row.time.toISOString(),
      when: row.when,
      origin: {
        type: typeof origin.type === 'string' ? origin.type : 'alias',
        id: originId,
        name: originId === null ? null : (origins.get(originId) ?? null),
      },
      result: row.result,
      finishedAt: row.finishedAt?.toISOString() ?? null,
      durationMs: row.durationMs,
      trace: row.trace,
      error: row.error,
    });
  });
}

/**
 * The names of what sent the commands: a person, an automation (by the id of its run), a scene,
 * an alias. Anything else has no name to give.
 *
 * @param db - The database.
 * @param origins - The change contexts, as stored.
 * @returns The names, by id.
 */
async function originNames(
  db: Database,
  origins: readonly unknown[],
): Promise<Map<string, string>> {
  /**
   * The ids of one kind of origin, each once.
   *
   * @param type - The kind: user, automation, scene, alias.
   * @returns The ids.
   */
  const ids = (type: string) => [
    ...new Set(
      origins.flatMap((origin) => {
        const context = origin as { type?: unknown; id?: unknown };

        return context.type === type && typeof context.id === 'string' ? [context.id] : [];
      }),
    ),
  ];
  const { users } = schema.auth;
  const { scenes, automations, aliases, entities } = schema.registry;
  const [userIds, runIds, sceneIds, aliasIds] = [
    ids('user'),
    ids('automation'),
    ids('scene'),
    ids('alias'),
  ];
  const [userRows, runRows, sceneRows, aliasRows] = await Promise.all([
    userIds.length === 0
      ? []
      : db
          .select({ id: users.id, name: users.displayName })
          .from(users)
          .where(inArray(users.id, userIds)),
    runIds.length === 0
      ? []
      : db
          .select({ id: schema.history.automationRuns.id, name: automations.name })
          .from(schema.history.automationRuns)
          .innerJoin(automations, eq(automations.id, schema.history.automationRuns.automationId))
          .where(inArray(schema.history.automationRuns.id, runIds)),
    sceneIds.length === 0
      ? []
      : db
          .select({ id: scenes.id, name: scenes.name })
          .from(scenes)
          .where(inArray(scenes.id, sceneIds)),
    aliasIds.length === 0
      ? []
      : db
          .select({ id: aliases.id, name: entities.name })
          .from(aliases)
          .innerJoin(entities, eq(entities.id, aliases.entityId))
          .where(inArray(aliases.id, aliasIds)),
  ]);

  return new Map(
    [...userRows, ...runRows, ...sceneRows, ...aliasRows].map((row) => [row.id, row.name]),
  );
}

/**
 * The virtual devices an alias can go on: the shared one first, then the owner's by name.
 *
 * @param db - The database.
 * @returns The devices.
 */
export async function virtualDevices(db: Database): Promise<AliasVirtualDevice[]> {
  const { devices } = schema.registry;
  const rows = await db
    .select({ id: devices.id, name: devices.name, externalId: devices.externalId })
    .from(devices)
    .where(eq(devices.source, 'virtual'))
    .orderBy(devices.name);

  return rows
    .map((row) => ({ id: row.id, name: row.name, isShared: row.externalId === SHARED_DEVICE }))
    .toSorted((left, right) => Number(right.isShared) - Number(left.isShared));
}

/**
 * The entities an alias reads, named and placed, and whether each is in the house.
 *
 * @param db - The database.
 * @param reads - Their ids.
 * @returns One input per id, in the same order.
 */
async function inputsOf(db: Database, reads: readonly string[]): Promise<AliasInput[]> {
  if (reads.length === 0) {
    return [];
  }

  const { entities, devices, areas } = schema.registry;
  const rows = await db
    .select({ entityId: entities.entityId, name: entities.name, areaName: areas.name })
    .from(entities)
    .leftJoin(devices, eq(devices.id, entities.deviceId))
    .leftJoin(areas, eq(areas.id, EFFECTIVE_AREA_ID))
    .where(inArray(entities.entityId, [...reads]));
  const byId = new Map(rows.map((row) => [row.entityId, row]));

  return reads.map((entityId) => {
    const row = byId.get(entityId);

    return {
      entityId: entityId as EntityId,
      name: row?.name ?? entityId,
      areaName: row?.areaName ?? null,
      isPresent: row !== undefined,
    };
  });
}

/** What uses some entities, by kind, with the aliases that read them apart from those that command them. */
export type EntityUsers = {
  readonly automations: { readonly id: string; readonly name: string }[];
  readonly scenes: { readonly id: string; readonly name: string }[];
  readonly dashboards: { readonly id: string; readonly name: string }[];

  /** Aliases that read one of them: what they work out to would mean nothing without it. */
  readonly readers: { readonly id: string; readonly name: string }[];

  /** Aliases whose actions command one of them, and read none. */
  readonly commanders: { readonly id: string; readonly name: string }[];
};

/**
 * What uses some entities: the automations, scenes and dashboards that name one of them, the
 * aliases that read one and those whose actions command one. What stops working if they go.
 *
 * @param db - The database.
 * @param entityIds - The entities, by address.
 * @returns What uses them, by kind, each once.
 */
export async function entityUsersOf(
  db: Database,
  entityIds: readonly string[],
): Promise<EntityUsers> {
  if (entityIds.length === 0) {
    return { automations: [], scenes: [], dashboards: [], readers: [], commanders: [] };
  }

  const { automations, scenes, entities, dashboards, aliases, aliasReads } = schema.registry;
  const addresses = [...entityIds];
  const [automationRows, sceneRows, dashboardRows, readerRows, aliasRows] = await Promise.all([
    db
      .select({ id: automations.id, name: automations.name, definition: automations.definition })
      .from(automations),
    db.select({ id: scenes.id, name: scenes.name, members: scenes.members }).from(scenes),
    db
      .select({ id: dashboards.id, name: dashboards.name, layout: dashboards.layout })
      .from(dashboards),
    db
      .selectDistinct({ id: aliases.id, name: entities.name })
      .from(aliasReads)
      .innerJoin(aliases, eq(aliases.id, aliasReads.aliasId))
      .innerJoin(entities, eq(entities.id, aliases.entityId))
      .where(inArray(aliasReads.entityId, addresses)),
    db
      .select({ id: aliases.id, name: entities.name, parts: aliases.parts })
      .from(aliases)
      .innerJoin(entities, eq(entities.id, aliases.entityId)),
  ]);
  /**
   * Whether a definition or a layout names one of the entities.
   *
   * @param value - The JSON to look through.
   * @returns True when it names one.
   */
  const names = (value: unknown): boolean =>
    addresses.some((address) => mentions(value, address) > 0);
  const commanders = aliasRows.filter(
    (row) =>
      !readerRows.some((reader) => reader.id === row.id) &&
      Object.values(aliasPartsSchema.safeParse(row.parts).data ?? {}).some((config) =>
        (config.actions ?? []).some((action) =>
          aliasStepTargets(action.then).entities.some((target) => addresses.includes(target)),
        ),
      ),
  );

  return {
    automations: automationRows
      .filter((row) => names(row.definition))
      .map((row) => ({ id: row.id, name: row.name })),
    scenes: sceneRows
      .filter((row) => names(row.members))
      .map((row) => ({ id: row.id, name: row.name })),
    dashboards: dashboardRows
      .filter((row) => names(row.layout))
      .map((row) => ({ id: row.id, name: row.name })),
    readers: readerRows.map((row) => ({ id: row.id, name: row.name })),
    commanders: commanders.map((row) => ({ id: row.id, name: row.name })),
  };
}

/**
 * What uses an entity: the automations, scenes and dashboards that name it, and the aliases that
 * read it or command it. What stops working if it goes.
 *
 * @param db - The database.
 * @param entityId - The entity.
 * @returns What uses it, by kind.
 */
export async function usedByOf(db: Database, entityId: string): Promise<AliasUsedBy> {
  const users = await entityUsersOf(db, [entityId]);

  return {
    automations: users.automations,
    scenes: users.scenes,
    dashboards: users.dashboards,
    aliases: [...users.readers, ...users.commanders],
  };
}

/**
 * The fields of a package's entity type, for a custom alias.
 *
 * @param db - The database.
 * @param custom - The package entity type.
 * @returns Its state fields.
 * @throws {NotFoundError} When the package does not define it.
 */
async function customFieldsOf(db: Database, custom: AliasCustomType): Promise<AliasCustomField[]> {
  const [row] = await db
    .select({ manifest: schema.system.packages.manifest })
    .from(schema.system.packages)
    .where(eq(schema.system.packages.id, custom.packageId));
  const manifest = packageManifestSchema.safeParse(row?.manifest);
  const type = manifest.success
    ? manifest.data.entityTypes.find((candidate) => candidate.id === custom.type)
    : undefined;

  if (type === undefined) {
    throw new NotFoundError('No package defines that entity type', { details: { ...custom } });
  }

  return type.state;
}

/**
 * Ensures the caller may read every entity an alias reads, and that each is in the house.
 * Refusals never include an entity's value.
 *
 * @param db - The database.
 * @param identity - Who is asking.
 * @param reads - The entity ids.
 * @throws {NotFoundError} When one is not in the house.
 * @throws {PermissionError} When the caller may not read one of them.
 */
async function requireReadable(
  db: Database,
  identity: Identity,
  reads: readonly string[],
): Promise<void> {
  await requirePermitted(db, identity, reads, 'entity:read');
}

/**
 * Ensures the caller holds a permission on every one of some entities, and that each is in the
 * house: `entity:read` on what an alias reads, `entity:control` on what its actions command (who
 * can command the alias can then command them). Refusals never include an entity's value.
 *
 * @param db - The database.
 * @param identity - Who is asking.
 * @param reads - The entity ids.
 * @param permission - The permission each needs.
 * @throws {NotFoundError} When one is not in the house.
 * @throws {PermissionError} When the caller lacks the permission on one of them.
 */
async function requirePermitted(
  db: Database,
  identity: Identity,
  reads: readonly string[],
  permission: 'entity:read' | 'entity:control',
): Promise<void> {
  if (reads.length === 0) {
    return;
  }

  const rows = await db
    .select({
      rowId: schema.registry.entities.id,
      entityId: schema.registry.entities.entityId,
      deviceId: schema.registry.entities.deviceId,
      areaKey: schema.registry.areas.key,
    })
    .from(schema.registry.entities)
    .leftJoin(
      schema.registry.devices,
      eq(schema.registry.devices.id, schema.registry.entities.deviceId),
    )
    .leftJoin(schema.registry.areas, eq(schema.registry.areas.id, EFFECTIVE_AREA_ID))
    .where(inArray(schema.registry.entities.entityId, [...reads]));
  const byId = new Map(rows.map((row) => [row.entityId, row]));
  const tags = await readTagKeys(db, rows);

  for (const entityId of reads) {
    const row = byId.get(entityId);

    if (row === undefined) {
      throw new NotFoundError(`${entityId} is not in this house`, { details: { entityId } });
    }

    if (
      !isPermitted(
        identity.permissions,
        permission,
        entityScopes(row.entityId, row.areaKey, tags.get(row.rowId) ?? []),
      )
    ) {
      throw new PermissionError(
        permission === 'entity:read'
          ? 'This action requires entity:read on every entity an alias reads'
          : 'This action requires entity:control on every entity the actions of an alias command',
        { details: { permission, entityId } },
      );
    }
  }
}

/**
 * Finds a cycle among alias → read edges.
 *
 * @param edges - An alias entity id reads an entity id.
 * @returns The cycle path with the first node repeated at the end, or null.
 */
export function findCycle(
  edges: readonly { readonly alias: string; readonly reads: string }[],
): string[] | null {
  const adjacency = new Map<string, string[]>();

  for (const edge of edges) {
    adjacency.set(edge.alias, [...(adjacency.get(edge.alias) ?? []), edge.reads]);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  /**
   * Walks from one node, depth first.
   *
   * @param node - Where to start.
   * @returns The cycle found under it, or null.
   */
  const visit = (node: string): string[] | null => {
    if (visited.has(node)) {
      return null;
    }

    if (visiting.has(node)) {
      return [...stack.slice(stack.indexOf(node)), node];
    }

    visiting.add(node);
    stack.push(node);

    for (const next of adjacency.get(node) ?? []) {
      const cycle = adjacency.has(next) ? visit(next) : null;

      if (cycle !== null) {
        return cycle;
      }
    }

    stack.pop();
    visiting.delete(node);
    visited.add(node);

    return null;
  };

  for (const node of adjacency.keys()) {
    const cycle = visit(node);

    if (cycle !== null) {
      return cycle;
    }
  }

  return null;
}

/**
 * Refuses reads that would make an alias read itself, through other aliases or directly.
 *
 * @param db - The database.
 * @param aliasEntityId - The alias.
 * @param reads - What it would read.
 * @throws {ValidationError} Naming the cycle, when there would be one.
 */
async function assertNoCycle(
  db: Database,
  aliasEntityId: string,
  reads: readonly string[],
): Promise<void> {
  const rows = await db
    .select({
      alias: schema.registry.entities.entityId,
      reads: schema.registry.aliasReads.entityId,
    })
    .from(schema.registry.aliasReads)
    .innerJoin(
      schema.registry.aliases,
      eq(schema.registry.aliases.id, schema.registry.aliasReads.aliasId),
    )
    .innerJoin(
      schema.registry.entities,
      eq(schema.registry.entities.id, schema.registry.aliases.entityId),
    );
  const cycle = findCycle([
    ...rows.filter((row) => row.alias !== aliasEntityId),
    ...reads.map((read) => ({ alias: aliasEntityId, reads: read })),
  ]);

  if (cycle !== null) {
    throw new ValidationError('The alias would read itself', { details: { path: cycle } });
  }
}

/**
 * Whether developer mode is on: code can be written only then.
 *
 * @param db - The database.
 * @returns True when it is.
 */
async function isDeveloperMode(db: Database): Promise<boolean> {
  const [row] = await db
    .select({ value: schema.system.settings.value })
    .from(schema.system.settings)
    .where(eq(schema.system.settings.key, 'system.developer_mode'));

  return row?.value === true;
}

/** An alias's setup, checked and worked out, ready to write. */
type Prepared = {
  readonly defs: readonly AliasPartDef[];
  readonly parts: AliasParts;
  readonly code: string;
  readonly reads: readonly string[];
  readonly capabilities: ReturnType<typeof aliasCapabilities>;
  readonly params: Record<string, JsonObject>;
};

/**
 * Checks an alias's parts and code against its type and the house, and works out what it reads
 * and the params of its capabilities.
 *
 * @param db - The database.
 * @param identity - Who saves it.
 * @param aliasEntityId - The alias.
 * @param type - What it behaves as.
 * @param custom - For a custom alias, its package entity type.
 * @param parts - Its parts.
 * @param code - Its code.
 * @returns The setup to write.
 * @throws {ValidationError} When a part or the code is wrong for the type, or it reads itself.
 * @throws {NotFoundError} When it reads an entity that is not in the house.
 * @throws {PermissionError} When the caller may not read one it reads.
 */
async function prepare(
  db: Database,
  identity: Identity,
  aliasEntityId: string,
  type: AliasTypeDef,
  custom: AliasCustomType | null,
  parts: AliasParts,
  code: string,
): Promise<Prepared> {
  const fields = custom === null ? undefined : await customFieldsOf(db, custom);
  const defs = aliasTypeParts(type, fields);
  const issues = aliasPartIssues(type, parts, fields);

  if (issues.length > 0) {
    throw new ValidationError(issues[0]?.message ?? 'The parts do not fit the type', {
      details: {
        issues: issues.map((issue) => ({
          path: `parts.${issue.part ?? ''}`,
          message: issue.message,
        })),
      },
    });
  }

  const partReads = aliasPartsReads(parts);

  // The code reads entities only by literal id: a first pass names them, so only those are
  // looked up rather than every entity in the house.
  const named = checkCode(code, parts, defs, () => true).reads;
  const known = new Set(
    named.length === 0
      ? []
      : (
          await db
            .select({ entityId: schema.registry.entities.entityId })
            .from(schema.registry.entities)
            .where(inArray(schema.registry.entities.entityId, [...named]))
        ).map((row) => row.entityId),
  );
  const checked = checkCode(code, parts, defs, (entityId) => known.has(entityId));

  if (checked.problems.length > 0) {
    const [first] = checked.problems;

    throw new ValidationError(
      first === undefined
        ? 'The code has problems'
        : `Line ${String(first.line)}: ${first.message}`,
      {
        details: {
          issues: checked.problems.map((problem) => ({
            path: `code.${String(problem.line)}`,
            message: problem.message,
          })),
        },
      },
    );
  }

  const reads = [...new Set([...partReads, ...checked.reads])].sort();
  const actions = Object.values(parts).flatMap((config) => config.actions ?? []);
  const commanded = [
    ...new Set(actions.flatMap((action) => aliasStepTargets(action.then).entities)),
  ].sort();

  // What the actions read - in their conditions, their waits, their formulas - is read as they run,
  // not to work the alias out: it must be there and readable, but it is no input and makes no cycle.
  const actionReads = actions.flatMap(aliasActionReads);

  await requireReadable(db, identity, [...new Set([...reads, ...actionReads])].sort());
  await requirePermitted(db, identity, commanded, 'entity:control');
  requireActs(identity, actions);

  const capabilities = aliasCapabilities(type, Object.keys(parts));
  const entityParams = await capabilityParamsOf(db, reads);

  // A command to the alias goes on to what its parts follow: who makes it has to be able to send it.
  const followed = defs.flatMap((def) => {
    const config = parts[def.key];

    if (
      (config?.from !== 'entity' && config?.from !== 'entities') ||
      partCommands(defs, parts, def.key).length === 0
    ) {
      return [];
    }

    return aliasPartEntities(config).filter(
      (entityId) =>
        !ALIAS_READINGS.has(def.capability) ||
        entityParams.get(`${entityId}\u0000sensor_text`)?.['canSet'] === true,
    );
  });

  await requirePermitted(db, identity, [...new Set(followed)].sort(), 'entity:control');
  await assertNoCycle(db, aliasEntityId, reads);

  return {
    defs,
    parts,
    code,
    reads,
    capabilities,
    params: aliasCapabilityParams(
      capabilities,
      parts,
      defs,
      (entityId, capability) => entityParams.get(`${entityId}\u0000${capability}`) ?? null,
      custom ?? undefined,
    ),
  };
}

/**
 * The params of the capabilities of some entities, by entity id and capability.
 *
 * @param db - The database.
 * @param entityIds - The entities.
 * @returns Their params.
 */
async function capabilityParamsOf(
  db: Database,
  entityIds: readonly string[],
): Promise<Map<string, JsonObject>> {
  const params = new Map<string, JsonObject>();

  if (entityIds.length === 0) {
    return params;
  }

  const rows = await db
    .select({
      entityId: schema.registry.entities.entityId,
      capability: schema.registry.entityCapabilities.capability,
      params: schema.registry.entityCapabilities.params,
    })
    .from(schema.registry.entityCapabilities)
    .innerJoin(
      schema.registry.entities,
      eq(schema.registry.entities.id, schema.registry.entityCapabilities.entityId),
    )
    .where(inArray(schema.registry.entities.entityId, [...entityIds]));

  for (const row of rows) {
    const parsed = jsonObjectSchema.safeParse(row.params);
    params.set(`${row.entityId}\u0000${row.capability}`, parsed.success ? parsed.data : {});
  }

  return params;
}

/**
 * An object id for a new alias, from its name, not yet taken.
 *
 * @param db - The database.
 * @param name - The alias's name.
 * @returns The object id.
 */
async function freeObjectId(db: Database, name: string): Promise<string> {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '_')
      .replace(/^_+|_+$/gu, '')
      .replace(/^(?=[0-9])/u, 'alias_')
      .slice(0, 56) || 'alias';
  const taken = new Set(
    (
      await db
        .select({ entityId: schema.registry.entities.entityId })
        .from(schema.registry.entities)
        .where(sql`${schema.registry.entities.entityId} LIKE ${`alias.${base}%`}`)
    ).map((row) => row.entityId),
  );
  let candidate = base;

  for (let n = 2; taken.has(`alias.${candidate}`); n += 1) {
    candidate = `${base}_${String(n)}`;
  }

  return candidate;
}

/**
 * The device a new alias goes on.
 *
 * @param db - The database.
 * @param device - Which: the shared one, one by id, or a new virtual one.
 * @returns Its row id and whether it is virtual.
 * @throws {NotFoundError} When the device named is not there.
 */
async function deviceFor(
  db: Database,
  device: AliasDeviceInput,
): Promise<{ readonly id: string; readonly isVirtual: boolean }> {
  const { devices } = schema.registry;

  if (device.kind === 'new') {
    const [row] = await db
      .insert(devices)
      .values({
        source: 'virtual',
        name: device.name,
        icon: 'layers',
        manufacturer: 'Nebula',
        model: 'Virtual device',
      })
      .returning({ id: devices.id });

    if (row === undefined) {
      throw new ConflictError('Could not make the virtual device');
    }

    return { id: row.id, isVirtual: true };
  }

  // A device is named by its id in the devices list, which is its row id only when virtual; the
  // house has few enough devices to read them all.
  const rows = await db
    .select({
      rowId: devices.id,
      source: devices.source,
      integrationId: devices.slug,
      packageId: devices.packageId,
      externalId: devices.externalId,
      name: devices.name,
    })
    .from(devices)
    .where(
      device.kind === 'shared'
        ? and(eq(devices.source, 'virtual'), eq(devices.externalId, SHARED_DEVICE))
        : undefined,
    );
  const found =
    device.kind === 'shared'
      ? rows[0]
      : rows.find(
          (each) => each.rowId === device.deviceId || deviceViewIdOf(each) === device.deviceId,
        );
  const row = found === undefined ? undefined : { id: found.rowId, source: found.source };

  if (row === undefined) {
    throw new NotFoundError('That device is not there', { details: { ...device } });
  }

  return { id: row.id, isVirtual: row.source === 'virtual' };
}

/**
 * An area's row, by its key.
 *
 * @param db - The database.
 * @param key - The area's key, or null.
 * @returns Its row id, or null.
 * @throws {NotFoundError} When there is no such area.
 */
async function areaIdOf(db: Pick<Database, 'select'>, key: string | null): Promise<string | null> {
  if (key === null) {
    return null;
  }

  const [row] = await db
    .select({ id: schema.registry.areas.id })
    .from(schema.registry.areas)
    .where(eq(schema.registry.areas.key, key));

  if (row === undefined) {
    throw new NotFoundError('No such area', { details: { area: key } });
  }

  return row.id;
}

/**
 * Writes an alias's reads and capabilities, replacing what was there.
 *
 * @param tx - The transaction.
 * @param aliasId - The alias.
 * @param rowId - Its entity row.
 * @param prepared - Its setup.
 */
async function writeDerived(
  tx: Parameters<Parameters<Database['transaction']>[0]>[0],
  aliasId: string,
  rowId: string,
  prepared: Prepared,
): Promise<void> {
  await tx
    .delete(schema.registry.aliasReads)
    .where(eq(schema.registry.aliasReads.aliasId, aliasId));

  if (prepared.reads.length > 0) {
    await tx
      .insert(schema.registry.aliasReads)
      .values(prepared.reads.map((entityId) => ({ aliasId, entityId })));
  }

  await tx
    .delete(schema.registry.entityCapabilities)
    .where(eq(schema.registry.entityCapabilities.entityId, rowId));
  await tx.insert(schema.registry.entityCapabilities).values(
    prepared.capabilities.map((capability) => ({
      entityId: rowId,
      capability,
      params: prepared.params[capability] ?? {},
    })),
  );
}

/**
 * Asks `core` to take in an alias whose rows were just written. Best effort: a `core` that does
 * not answer is logged and asked again in the background, and loads the alias when it next starts.
 *
 * @param context - The bus, the trace id and the log.
 * @param entityId - The alias entity.
 */
async function syncOnCore(context: AliasesContext, entityId: EntityId): Promise<void> {
  const { bus } = context;

  if (bus === undefined) {
    context.logger.warn(
      { entityId },
      'The bus is away; core will load the alias on its next start',
    );

    return;
  }

  await askCore(
    async () => {
      await bus.request(
        busSubjects.service(CORE_SERVICE, CORE_SYNC_ALIAS_METHOD),
        { entityId },
        syncAliasReplySchema,
        { traceId: context.traceId, timeoutMs: context.timeoutMs },
      );
    },
    (error) => {
      context.logger.warn(
        { entityId, err: error },
        'Core did not take the alias in; it is asked again',
      );
    },
  );
}

/**
 * Checks the values given for a new alias's Stored parts, and fills in the rest.
 *
 * @param prepared - The alias's setup.
 * @param given - The values given.
 * @returns A value for every Stored part that holds one.
 * @throws {ValidationError} When one is for a part that is not Stored, or does not fit it.
 */
function startingValues(prepared: Prepared, given: AliasStoredValues): AliasStoredValues {
  const [issue] = aliasStoredValueIssues(prepared.defs, prepared.parts, given);

  if (issue !== undefined) {
    throw new ValidationError(issue.message, {
      details: { issues: [{ path: `values.${issue.part ?? ''}`, message: issue.message }] },
    });
  }

  return aliasStoredValues(prepared.defs, prepared.parts, given);
}

/** What a copy or an import brings beyond what a new alias is made with. */
type AliasSetup = Pick<AliasUpdate, 'code' | 'cases' | 'ifOneStops' | 'debounceMs' | 'display'>;

/**
 * Creates an alias: every required part Stored unless the body says otherwise.
 *
 * @param context - The database, the bus and the log.
 * @param body - What to create, with the code and the rest of a copied or imported setup.
 * @param identity - Who is creating it.
 * @returns The alias as stored.
 */
export async function createAlias(
  context: AliasesContext,
  body: AliasCreate & AliasSetup,
  identity: Identity,
): Promise<AliasView> {
  const { db } = context;
  const type = aliasType(body.behavesAs);
  const custom = type.id === 'custom' ? body.customType : null;

  if (type.id === 'custom' && custom === null) {
    throw new ValidationError('A custom alias names its package entity type');
  }

  const fields = custom === null ? undefined : await customFieldsOf(db, custom);
  const parts = body.parts ?? defaultAliasParts(type, fields);
  const objectId = await freeObjectId(db, body.name);
  const entityId = formatEntityId('alias', objectId);
  const prepared = await prepare(db, identity, entityId, type, custom, parts, body.code ?? '');
  const storedValues = startingValues(prepared, body.values ?? {});
  const device = await deviceFor(db, body.device);
  const areaId = device.isVirtual ? await areaIdOf(db, body.area) : null;
  const display = body.display;

  const id = await db.transaction(async (tx) => {
    const [entity] = await tx
      .insert(schema.registry.entities)
      .values({
        entityId,
        source: 'derived',
        name: body.name,
        icon: body.icon,
        areaId,
        deviceId: device.id,
        isEnabled: body.isEnabled,
        ...(display === undefined
          ? {}
          : {
              unitOfMeasurement: display.unit,
              deviceClass: display.deviceClass,
              displayDecimals: display.precision,
            }),
      })
      .returning({ id: schema.registry.entities.id });

    if (entity === undefined) {
      throw new ConflictError('Could not write the alias entity');
    }

    const [alias] = await tx
      .insert(schema.registry.aliases)
      .values({
        entityId: entity.id,
        behavesAs: type.id,
        customType: custom,
        parts: prepared.parts,
        storedValues,
        code: prepared.code,
        ...(body.cases === undefined ? {} : { cases: body.cases }),
        ...(body.ifOneStops === undefined ? {} : { fallbackPolicy: body.ifOneStops }),
        ...(body.debounceMs === undefined ? {} : { debounceMs: body.debounceMs }),
        ...(display === undefined ? {} : { display }),
        isEnabled: body.isEnabled,
        createdBy: identity.userId,
      })
      .returning({ id: schema.registry.aliases.id });

    if (alias === undefined) {
      throw new ConflictError('Could not write the alias');
    }

    await writeDerived(tx, alias.id, entity.id, prepared);

    return alias.id;
  });

  await syncOnCore(context, entityId);

  return readAlias(db, id);
}

/**
 * Changes an alias. Its type and its entity id never change, and what its Stored parts hold only
 * where the new setup asks for it: a value outside a narrower range is brought inside, a part that
 * has become Stored starts from its type's value.
 *
 * @param context - The database, the bus and the log.
 * @param id - The alias.
 * @param body - What to change.
 * @param identity - Who is changing it.
 * @returns The alias before and after, for the audit's Diff.
 * @throws {PermissionError} When the code changes while developer mode is off.
 */
export async function updateAlias(
  context: AliasesContext,
  id: string,
  body: AliasUpdate,
  identity: Identity,
): Promise<{ readonly before: AliasView; readonly after: AliasView }> {
  const { db } = context;
  const before = await readAlias(db, id);
  const type = aliasType(before.behavesAs);
  const parts = body.parts ?? before.parts;
  const code = body.code ?? before.code;
  /**
   * Which parts come from which function, as one text to compare.
   *
   * @param from - The parts.
   * @returns The code parts and their functions.
   */
  const codeParts = (from: AliasParts): string =>
    JSON.stringify(
      Object.entries(from)
        .filter(([, config]) => config.from === 'code')
        .map(([key, config]) => [key, config.from === 'code' ? config.function : '']),
    );

  if (
    (code !== before.code || codeParts(parts) !== codeParts(before.parts)) &&
    !(await isDeveloperMode(db))
  ) {
    throw new PermissionError('Code can be changed only in developer mode', {
      details: { setting: 'system.developer_mode' },
    });
  }

  const prepared =
    body.parts === undefined && body.code === undefined
      ? undefined
      : await prepare(db, identity, before.entityId, type, before.customType, parts, code);
  const display = body.display ?? before.display;

  await db.transaction(async (tx) => {
    // Locked until this is written: `core` puts the value of a command in this same row.
    const [row] = await tx
      .select({
        rowId: schema.registry.aliases.entityId,
        storedValues: schema.registry.aliases.storedValues,
      })
      .from(schema.registry.aliases)
      .where(eq(schema.registry.aliases.id, id))
      .for('update');

    if (row === undefined) {
      throw new NotFoundError('Alias not found', { details: { id } });
    }

    await tx
      .update(schema.registry.aliases)
      .set({
        ...(prepared === undefined
          ? {}
          : {
              parts: prepared.parts,
              code: prepared.code,
              storedValues: aliasStoredValues(
                prepared.defs,
                prepared.parts,
                readStoredValues(row.storedValues),
              ),
            }),
        ...(body.cases === undefined ? {} : { cases: body.cases }),
        ...(body.memory === undefined ? {} : { memory: body.memory }),
        ...(body.isEnabled === undefined ? {} : { isEnabled: body.isEnabled }),
        ...(body.ifOneStops === undefined ? {} : { fallbackPolicy: body.ifOneStops }),
        ...(body.debounceMs === undefined ? {} : { debounceMs: body.debounceMs }),
        display,
        ...(prepared === undefined && body.isEnabled !== false ? {} : { lastError: null }),
      })
      .where(eq(schema.registry.aliases.id, id));

    const areaId =
      body.area === undefined || !before.device.isVirtual
        ? undefined
        : await areaIdOf(tx, body.area);

    await tx
      .update(schema.registry.entities)
      .set({
        ...(body.name === undefined ? {} : { name: body.name }),
        ...(body.icon === undefined ? {} : { icon: body.icon }),
        ...(areaId === undefined ? {} : { areaId }),
        ...(body.isEnabled === undefined ? {} : { isEnabled: body.isEnabled }),
        unitOfMeasurement: display.unit,
        deviceClass: display.deviceClass,
        displayDecimals: display.precision,
        updatedAt: new Date(),
      })
      .where(eq(schema.registry.entities.id, row.rowId));

    if (prepared !== undefined) {
      await writeDerived(tx, id, row.rowId, prepared);
    }
  });

  await syncOnCore(context, before.entityId);

  return { before, after: await readAlias(db, id) };
}

/**
 * Makes an alias a person asked for. One that brings code is new code, which only developer mode
 * lets anybody write; a copy or a file goes through {@link createAlias}, with checks of its own.
 *
 * @param context - The database, the bus and the log.
 * @param body - What to make.
 * @param identity - Who is making it.
 * @returns The alias.
 * @throws {PermissionError} When it brings code while developer mode is off.
 */
export async function createNewAlias(
  context: AliasesContext,
  body: AliasCreate,
  identity: Identity,
): Promise<AliasView> {
  const hasCode =
    (body.code ?? '') !== '' ||
    Object.values(body.parts ?? {}).some((config) => config.from === 'code');

  if (hasCode && !(await isDeveloperMode(context.db))) {
    throw new PermissionError('Code can be written only in developer mode', {
      details: { setting: 'system.developer_mode' },
    });
  }

  return createAlias(context, body, identity);
}

/**
 * Makes a copy of an alias on the same device, under another name; its code's memory starts
 * empty.
 *
 * @param context - The database, the bus and the log.
 * @param id - The alias to copy.
 * @param name - The copy's name.
 * @param identity - Who is copying it.
 * @returns The copy.
 */
export async function duplicateAlias(
  context: AliasesContext,
  id: string,
  name: string,
  identity: Identity,
): Promise<AliasView> {
  const source = await readAlias(context.db, id);

  // The code goes in as the original's, with no developer mode: copying is not writing new code.
  return createAlias(
    context,
    {
      name,
      icon: source.icon,
      area: source.area?.key ?? null,
      behavesAs: source.behavesAs,
      customType: source.customType,
      device: { kind: 'device', deviceId: source.device.id },
      parts: source.parts,
      values: source.values,
      // Both would follow the same devices and run the same actions: the copy waits to be changed.
      isEnabled: false,
      code: source.code,
      cases: source.cases,
      ifOneStops: source.ifOneStops,
      debounceMs: source.debounceMs,
      display: source.display,
    },
    identity,
  );
}

/**
 * Puts a value in one Stored part of an alias, through `core`, which alone writes them. It is no
 * change of the setup: nothing is saved, and it takes the right to command the alias.
 *
 * @param context - The database, the bus and the log.
 * @param id - The alias.
 * @param part - The part's key.
 * @param value - Its new value.
 * @param identity - Who is setting it.
 * @returns The alias, and the value it holds now.
 * @throws {PermissionError} When the caller may not command the alias.
 * @throws {DeviceUnavailableError} When `core` cannot be reached.
 */
export async function setAliasValue(
  context: AliasesContext,
  id: string,
  part: string,
  value: AliasPartValue,
  identity: Identity,
): Promise<{ readonly alias: AliasView; readonly value: AliasPartValue }> {
  const alias = await readAlias(context.db, id);

  await requirePermitted(context.db, identity, [alias.entityId], 'entity:control');

  if (context.bus === undefined) {
    throw new DeviceUnavailableError('Core is not reachable to set the alias', {
      details: { entityId: alias.entityId },
    });
  }

  const reply = await context.bus.request(
    busSubjects.service(CORE_SERVICE, CORE_SET_ALIAS_VALUE_METHOD),
    { entityId: alias.entityId, part, value, userId: identity.userId },
    setAliasValueReplySchema,
    { traceId: context.traceId, timeoutMs: context.timeoutMs },
  );

  return { alias, value: reply.value };
}

/**
 * Checks that somebody may apply the scenes and run the automations some actions name: an alias
 * must not do for them what they may not do themselves.
 *
 * @param identity - Who is asking.
 * @param actions - The actions.
 * @throws {PermissionError} When they may not.
 */
function requireActs(identity: Identity, actions: readonly Pick<AliasAction, 'then'>[]): void {
  const targets = actions.map((action) => aliasStepTargets(action.then));

  if (targets.some((each) => each.scenes.length > 0)) {
    requirePermission(identity, 'scene:apply');
  }

  if (targets.some((each) => each.automations.length > 0)) {
    requirePermission(identity, 'automation:trigger');
  }
}

/**
 * Checks that who tests a block of an alias's action may do what it does and read what it reads.
 *
 * @param db - The database.
 * @param identity - Who is testing it.
 * @param target - The block.
 * @throws {PermissionError} When they may not command or read one of its entities.
 * @throws {ValidationError} When a trigger names a room or a tag, which no action of an alias does.
 */
export async function requireTestable(
  db: Database,
  identity: Identity,
  target: AliasTestTarget,
): Promise<void> {
  if (target.kind === 'trigger') {
    const { entityIds, areaKeys, tagKeys } = referencesOfBlock(target.trigger);

    if (areaKeys.size + tagKeys.size > 0) {
      throw new ValidationError('An alias acts on named devices only');
    }

    await requirePermitted(db, identity, [...entityIds], 'entity:read');

    return;
  }

  const action =
    target.kind === 'condition'
      ? { if: [target.condition], then: [] }
      : { if: [], then: [target.step] };

  await requirePermitted(db, identity, aliasActionReads(action), 'entity:read');
  await requirePermitted(db, identity, aliasStepTargets(action.then).entities, 'entity:control');
  requireActs(identity, [action]);
}

/**
 * Deletes an alias through `core`, saying what stopped working.
 *
 * @param context - The database, the bus and the log.
 * @param id - The alias.
 * @returns What it was, and what used it.
 * @throws {DeviceUnavailableError} When `core` cannot be reached: it must forget the alias in
 * the same step as its rows go.
 */
export async function deleteAlias(
  context: AliasesContext,
  id: string,
): Promise<{ readonly alias: AliasView; readonly usedBy: AliasUsedBy }> {
  const alias = await readAlias(context.db, id);
  const usedBy = await usedByOf(context.db, alias.entityId);

  if (context.bus === undefined) {
    throw new DeviceUnavailableError('Core is not reachable to delete the alias', {
      details: { entityId: alias.entityId },
    });
  }

  await context.bus.request(
    busSubjects.service(CORE_SERVICE, CORE_REMOVE_ALIAS_METHOD),
    { entityId: alias.entityId },
    removeAliasReplySchema,
    { traceId: context.traceId, timeoutMs: context.timeoutMs },
  );

  return { alias, usedBy };
}

/**
 * An alias's entry in a file.
 *
 * @param alias - The alias.
 * @returns The entry.
 */
export function entryOf(alias: AliasView): AliasFileEntry {
  return aliasFileEntry(alias, alias.device.isVirtual ? (alias.area?.key ?? null) : null);
}

/**
 * The file of some aliases, or of all. A header kept secret is masked in it: another house asks for
 * it again.
 *
 * @param db - The database.
 * @param ids - The aliases; all when empty.
 * @returns The file.
 */
export async function exportAliases(db: Database, ids: readonly string[]): Promise<AliasFile> {
  const rows = await aliasRows(
    db,
    ids.length === 0 ? undefined : inArray(schema.registry.aliases.id, [...ids]),
  );
  const reads = await readsOf(
    db,
    rows.map((row) => row.id),
  );

  return aliasesFile(rows.map((row) => entryOf(served(toView(row, reads.get(row.id) ?? [])))));
}

/** What an import takes: the file, the aliases picked from it, and replacements for entities. */
export type AliasImport = {
  readonly file: AliasFile;
  readonly picks: readonly string[];
  readonly replacements: Readonly<Record<string, string>>;
};

/**
 * Imports aliases from a file: each picked one replaces the alias of its key, or is created.
 *
 * @param context - The database, the bus and the log.
 * @param body - The file, the picks and the replacements.
 * @param identity - Who is importing.
 * @param written - Called as each alias is written, with what it was (null when new) and is:
 * an import that stops part way keeps the audit of what it already wrote.
 * @returns How many were created and replaced, with the views.
 */
export async function importAliases(
  context: AliasesContext,
  body: AliasImport,
  identity: Identity,
  written: (before: AliasView | null, after: AliasView) => Promise<void>,
): Promise<{
  readonly created: AliasView[];
  readonly replaced: { before: AliasView; after: AliasView }[];
}> {
  const created: AliasView[] = [];
  const replaced: { before: AliasView; after: AliasView }[] = [];
  const picked = body.file.aliases.filter((entry) => body.picks.includes(entry.key));

  if (
    picked.some((entry) => aliasEntryCode(entry) !== '') &&
    !(await isDeveloperMode(context.db))
  ) {
    throw new PermissionError('Aliases with code can be imported only in developer mode', {
      details: { setting: 'system.developer_mode' },
    });
  }

  // Before anything is written: a file that cannot go in whole leaves the house as it was.
  const sealed: AliasFileEntry[] = [];

  for (const entry of picked) {
    try {
      // eslint-disable-next-line no-await-in-loop -- one at a time, to name the one that fails
      const [replacedRow] = await aliasRows(
        context.db,
        eq(schema.registry.entities.entityId, formatEntityId('alias', entry.key)),
      );

      sealed.push(
        // eslint-disable-next-line no-await-in-loop -- as above
        await sealSecrets(context.db, entry, context.secretsKey, {
          alias: replacedRow?.id ?? null,
        }),
      );
    } catch (cause: unknown) {
      throw new ValidationError(
        `${entry.name}: its Authorization header is not in the file. Type it there and import again`,
        { details: { alias: entry.key }, cause },
      );
    }
  }

  for (const original of sealed) {
    let entry = original;

    for (const [from, to] of Object.entries(body.replacements)) {
      entry = replaceAliasEntity(entry, from, to);
    }

    // eslint-disable-next-line no-await-in-loop -- one alias at a time, each checked on its own
    const [existing] = await aliasRows(
      context.db,
      eq(schema.registry.entities.entityId, formatEntityId('alias', entry.key)),
    );

    if (existing !== undefined) {
      // eslint-disable-next-line no-await-in-loop -- as above
      const pair = await updateAlias(
        context,
        existing.id,
        {
          name: entry.name,
          icon: entry.icon,
          ...(entry.area === null ? {} : { area: entry.area }),
          isEnabled: entry.isEnabled,
          parts: entry.parts,
          code: aliasEntryCode(entry),
          cases: entry.cases,
          ifOneStops: entry.ifOneStops,
          debounceMs: entry.debounceMs,
          display: entry.display,
        },
        identity,
      );

      replaced.push(pair);
      // eslint-disable-next-line no-await-in-loop -- as above
      await written(pair.before, pair.after);
      continue;
    }

    // eslint-disable-next-line no-await-in-loop -- as above
    const device = await deviceOfEntry(context.db, entry);
    // eslint-disable-next-line no-await-in-loop -- as above
    const view = await createAlias(
      context,
      {
        name: entry.name,
        icon: entry.icon,
        area: entry.area,
        behavesAs: entry.behavesAs,
        customType: entry.customType,
        device,
        parts: entry.parts,
        values: entry.values,
        isEnabled: entry.isEnabled,
        code: aliasEntryCode(entry),
        cases: entry.cases,
        ifOneStops: entry.ifOneStops,
        debounceMs: entry.debounceMs,
        display: entry.display,
      },
      identity,
    );

    created.push(view);
    // eslint-disable-next-line no-await-in-loop -- as above
    await written(null, view);
  }

  return { created, replaced };
}

/**
 * The device an entry of a file goes on: the shared one, a virtual one by name (made when it is
 * not there), or a real one by name (the shared one when it is not in the house).
 *
 * @param db - The database.
 * @param entry - The entry.
 * @returns The device.
 */
async function deviceOfEntry(db: Database, entry: AliasFileEntry): Promise<AliasDeviceInput> {
  if (entry.device === 'aliases') {
    return { kind: 'shared' };
  }

  const isVirtual = 'virtual' in entry.device;
  const name = 'virtual' in entry.device ? entry.device.virtual : entry.device.device;
  const [row] = await db
    .select({ id: schema.registry.devices.id })
    .from(schema.registry.devices)
    .where(
      and(
        eq(schema.registry.devices.name, name),
        isVirtual
          ? eq(schema.registry.devices.source, 'virtual')
          : sql`${schema.registry.devices.source} <> 'virtual'`,
      ),
    );

  if (row !== undefined) {
    return { kind: 'device', deviceId: row.id };
  }

  return isVirtual ? { kind: 'new', name } : { kind: 'shared' };
}

/**
 * The changes made to an alias's setup, newest first, from the audit trail.
 *
 * @param db - The database.
 * @param id - The alias.
 * @param since - From when.
 * @returns The changes.
 */
export async function setupHistory(
  db: Database,
  id: string,
  since: Date,
): Promise<AliasSetupChange[]> {
  const rows = await db
    .select({
      time: schema.system.auditLog.time,
      actorLabel: schema.system.auditLog.actorLabel,
      actorType: schema.system.auditLog.actorType,
      action: schema.system.auditLog.action,
      details: schema.system.auditLog.details,
    })
    .from(schema.system.auditLog)
    .where(
      and(
        eq(schema.system.auditLog.resourceType, 'alias'),
        eq(schema.system.auditLog.resourceId, id),
        eq(schema.system.auditLog.result, 'success'),
        inArray(schema.system.auditLog.action, ['alias.create', 'alias.update', 'alias.import']),
        sql`${schema.system.auditLog.time} >= ${since.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(desc(schema.system.auditLog.time))
    .limit(200);

  return rows.map((row) => {
    // As every reader of the audit does: what was written before a rule existed obeys it too.
    const details = jsonObjectSchema.safeParse(sanitizeAuditDetails(row.details));
    const before = details.success
      ? jsonObjectSchema.nullable().safeParse(details.data['before'] ?? null)
      : undefined;
    const after = details.success
      ? jsonObjectSchema.nullable().safeParse(details.data['after'] ?? null)
      : undefined;

    return {
      at: row.time,
      by: row.actorType === 'user' ? row.actorLabel : null,
      action:
        row.action === 'alias.create'
          ? 'create'
          : row.action === 'alias.import'
            ? 'import'
            : 'update',
      before: before?.success === true ? before.data : null,
      after: after?.success === true ? after.data : null,
    };
  });
}

/**
 * An alias's setup as the audit keeps it: its file entry, as JSON, without what its Stored parts
 * hold, which is no part of a change to it.
 *
 * @param alias - The alias.
 * @returns The entry, as a JSON object.
 */
export function auditEntryOf(alias: AliasView): JsonObject {
  return JSON.parse(JSON.stringify({ ...entryOf(alias), values: {} })) as JsonObject;
}
