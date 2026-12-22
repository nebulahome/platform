/**
 * Registering a device with `core`, which is the only writer of the registry.
 *
 * The API creates a device - the instance that reaches it and the registry row that names it -
 * and `hub` identifies it: hears from the hardware, learns its serial and what it exposes, and
 * asks `core` to complete the row and write the entities. `hub` writes neither table itself.
 * `core` writes, and updates the in-memory directory it routes commands against; two writers
 * would mean a directory that is stale for as long as it takes `core` to notice, and a command
 * routed at an entity `core` has not heard of.
 *
 * Defined in ARCHITECTURE.md 4.1.
 */
import { z } from 'zod';

import { aliasPartKeySchema, aliasPartValueSchema } from './alias-parts.js';
import { CAPABILITY_DEFINITIONS, capabilityNameSchema } from './capabilities.js';
import { entityIdSchema, entityIndexSchema, entityKeySchema } from './entity-id.js';
import { entityStateSchema, sourceRefSchema } from './entity-state.js';
import { ConflictError } from './errors.js';
import { iconIdSchema } from './icons.js';
import { integrationIdSchema } from './integrations.js';
import { jsonObjectSchema } from './json.js';
import { packageIdSchema } from './package-id.js';
import {
  canDisplay,
  entityDisplaySchema,
  resolveStateClass,
  sensorRegistrationIssue,
} from './sensor-classes.js';

/** The bus service name `core` answers registration on. */
export const CORE_SERVICE = 'core';

/** Registers a device and its entities. */
export const CORE_REGISTER_METHOD = 'register';

/** Releases a device: its entities, its identity row and its instance row, in one transaction. */
export const CORE_UNREGISTER_METHOD = 'unregister';

/** Writes down what a running device now says about itself: the firmware it runs. */
export const CORE_DEVICE_INFO_METHOD = 'device_info';

/** Takes in an alias the API has just written or changed. */
export const CORE_SYNC_ALIAS_METHOD = 'sync_alias';

/** Puts a value in a Stored part of an alias. */
export const CORE_SET_ALIAS_VALUE_METHOD = 'set_alias_value';

/** Deletes an alias and forgets it, in one step. */
export const CORE_REMOVE_ALIAS_METHOD = 'remove_alias';

/** Takes in the links between entities the API has just written, made or undone. */
export const CORE_SYNC_LINKS_METHOD = 'sync_links';

/** What each source of a linked entity last said, for its page. */
export const CORE_LINK_SOURCES_METHOD = 'link_sources';

/** Reads again whether an entity the API has just enabled or disabled is in use. */
export const CORE_SYNC_ENTITY_METHOD = 'sync_entity';

/** Reads the system monitor: the host, the recent samples, the disk (system-monitor.ts). */
export const CORE_SYSTEM_MONITOR_METHOD = 'system_monitor';

/**
 * Takes in every container the supervisor sees, as devices and entities, and removes the
 * devices of the containers that are gone (supervisor.ts).
 */
export const CORE_SYNC_CONTAINERS_METHOD = 'sync_containers';

/**
 * Takes in every device and entity one package has, whole, and removes those it no longer has.
 * Asked by the package's own process, through the package SDK (`ctx.devices.sync`).
 */
export const CORE_SYNC_PACKAGE_METHOD = 'sync_package';

/**
 * Releases every device and entity a package has, before the packet-manager deletes its row: the
 * row cannot go while they name it. Refused while an alias reads one of the entities.
 */
export const CORE_REMOVE_PACKAGE_METHOD = 'remove_package';

/**
 * Reads the recorded changes of some entities over a window, whole and oldest first. Asked by a
 * package's process, through the package SDK (`ctx.history.states`; history-reads.ts).
 */
export const CORE_HISTORY_STATES_METHOD = 'history_states';

/** Reads the numeric readings of some entities over a window (`ctx.history.telemetry`). */
export const CORE_HISTORY_TELEMETRY_METHOD = 'history_telemetry';

/**
 * Reads the house as the owner arranged it - areas, devices, entities with their names and
 * capabilities - for a package's process (`ctx.house`; house-read.ts).
 */
export const CORE_HOUSE_METHOD = 'house';

/**
 * How history should aggregate a numeric entity.
 *
 * `total_increasing` is the one that matters: energy consumed over a day is last minus first,
 * not a sum of averages, and only the integration knows which kind of counter it is reading.
 */
export const ENTITY_STATE_CLASSES = ['measurement', 'total', 'total_increasing'] as const;

/** How history should aggregate a numeric entity. */
export type EntityStateClass = (typeof ENTITY_STATE_CLASSES)[number];

/**
 * What an entity declares it can do, with the device's own limits for each.
 *
 * A partial record rather than a full one: an entity declares the capabilities it has, not every
 * capability that exists. Each capability's parameters are checked against that capability's own
 * schema, because `core` later validates commands against them - `color_temp` without its mired
 * range would be accepted here and then reject every `set_color_temp` for a reason the owner
 * cannot act on.
 */
export const declaredCapabilitiesSchema = z
  .partialRecord(capabilityNameSchema, jsonObjectSchema)
  .refine((declared) => Object.keys(declared).length > 0, {
    message: 'An entity must declare at least one capability',
  })
  .superRefine((declared, ctx) => {
    for (const [capability, params] of Object.entries(declared)) {
      const definition = CAPABILITY_DEFINITIONS[capability as keyof typeof CAPABILITY_DEFINITIONS];
      const result = definition.params.safeParse(params);

      if (!result.success) {
        ctx.addIssue({
          code: 'custom',
          path: [capability],
          message: `Parameters do not match the ${capability} capability`,
        });
      }
    }
  });

/** What an entity declares it can do, with the device's own limits for each. */
export type DeclaredCapabilities = z.output<typeof declaredCapabilitiesSchema>;

/**
 * Where a reading sits in Matter's terms: the endpoint, the cluster and the attribute. A Matter
 * entity carries its own; an entity of another transport may carry the one that reads the same
 * thing, so the two are linked when the device is reached both ways.
 */
export const matterReferenceSchema = z.strictObject({
  endpoint: z.int().min(0).max(65_535),
  cluster: z.int().min(0),
  attribute: z.int().min(0),
});

/** Where a reading sits in Matter's terms. */
export type MatterReference = z.output<typeof matterReferenceSchema>;

/**
 * What lets an entity be told apart from the same reading reached another way: where it sits in
 * Matter. Its key and index say the rest.
 */
export const entityLinkHintSchema = z.strictObject({
  /** Where it sits in Matter: its own place, or, for another transport, its Matter twin's. */
  matter: matterReferenceSchema.optional(),
});

/** What lets an entity be told apart from the same reading reached another way. */
export type EntityLinkHint = z.output<typeof entityLinkHintSchema>;

/**
 * Whether an entity's class is a reading's, held to the catalogue's units: a sensor's or a
 * number's. A binary sensor's `battery` says the battery is low, and has no unit.
 *
 * @param entityId - The entity.
 * @returns True for a sensor or a number.
 */
function isMeasured(entityId: string): boolean {
  const domain = entityId.slice(0, entityId.indexOf('.'));

  return domain === 'sensor' || domain === 'number';
}

/** One entity a device exposes. */
export const entityRegistrationSchema = z
  .object({
    entityId: entityIdSchema,

    /**
     * What the entity is on its device (ROOT PLAN_INTEGRATIONS_V2.md §5.5). An integration's
     * entities always have one; a package's is its object id, which `core` reads off `entityId`.
     */
    key: entityKeySchema.optional(),

    /** Which repetition of the key, from 1, when the key repeats on the device. */
    index: entityIndexSchema.optional(),

    /** The keys this entity had before: the entity keeps its id and its history under the new one. */
    renamedFrom: z.array(entityKeySchema).max(16).optional(),

    name: z.string().min(1).max(128),
    capabilities: declaredCapabilitiesSchema,

    /** The catalogue icon the entity starts with; the owner's choice, once made, outlives it. */
    icon: iconIdSchema.optional(),
    unitOfMeasurement: z.string().max(32).optional(),
    deviceClass: z.string().max(64).optional(),
    stateClass: z.enum(ENTITY_STATE_CLASSES).optional(),
    displayPrecision: z.int().min(0).max(6).optional(),

    /**
     * Kept in the entity's `config.display`: how the bundle has its number shown. One that means
     * nothing is left out: it is no reason to refuse the device.
     */
    display: entityDisplaySchema.optional(),

    /** Kept in the entity's `config.link`: what links it to its twin on another transport. */
    link: entityLinkHintSchema.optional(),

    /**
     * False for an entity few houses want - a diagnostic, a raw register: it is created disabled,
     * left out of pickers and of history until the owner enables it. Read when the entity is first
     * created only; the owner's choice outlives every later registration.
     */
    isEnabledByDefault: z.boolean().optional(),
  })
  .superRefine((entity, ctx) => {
    const issue = isMeasured(entity.entityId) ? sensorRegistrationIssue(entity) : undefined;

    if (issue !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['unitOfMeasurement'],
        message: issue,
      });
    }
  })
  .transform((entity) => {
    if (canDisplay(entity)) {
      return entity;
    }

    const kept: typeof entity = { ...entity };

    delete kept.display;

    return kept;
  })
  .transform((entity) => {
    if (!isMeasured(entity.entityId)) {
      return entity;
    }

    const stateClass = resolveStateClass(entity.deviceClass, entity.stateClass);

    if (stateClass === undefined || stateClass === entity.stateClass) {
      return entity;
    }

    return { ...entity, stateClass };
  });

/** One entity a device exposes. */
export type EntityRegistration = z.output<typeof entityRegistrationSchema>;

/**
 * Asks `core` to complete the device an instance has identified.
 *
 * Strict, so that what the hardware says about itself cannot reach the fields the owner set:
 * the row already has the name and the icon the owner chose, and a request carrying a `name`
 * is refused rather than quietly dropped.
 */
export const registerDeviceRequestSchema = z.strictObject({
  /** The instance that owns it - which is the device's own id - and that `core` routes to. */
  integrationId: integrationIdSchema,

  /** The hardware's own identifier: the serial on the broker, the id the relay answers with. */
  externalId: z.string().min(1).max(256),

  manufacturer: z.string().max(128).optional(),
  model: z.string().max(128).optional(),
  swVersion: z.string().max(64).optional(),
  hwVersion: z.string().max(64).optional(),

  /** The hardware's MAC address, as {@link normalizeMac} writes it, when it says one. */
  mac: z.string().min(1).max(64).optional(),

  /** The hardware's serial number, when it says one. */
  serialNumber: z.string().min(1).max(256).optional(),

  /**
   * The `externalId` of the device of the same vendor this one is part of, when the integration
   * says: the inverter an EPS output belongs to. Left out, the device is part of nothing, even if
   * it was before.
   */
  parentExternalId: z.string().min(1).max(256).optional(),

  /**
   * What the owner needs to find the device again after a restart.
   *
   * Kept in `registry.devices.config` and handed back to nobody but the owner: for `hub` it is
   * the claim - how the transport addresses the device and what it was recognised from - which
   * is what lets an instance bind its device again when it starts, rather than listening for
   * it a second time. Opaque to `core`.
   */
  config: jsonObjectSchema.default({}),

  /**
   * At least one: a device row nothing points at is a device the interface cannot explain. Each
   * has a key; a key appears once without an index or several times with distinct indexes, and
   * is the device's whatever the entity's domain.
   */
  entities: z
    .array(entityRegistrationSchema)
    .min(1)
    .superRefine((entities, ctx) => {
      const issue = entityKeysIssue(entities);

      if (issue !== undefined) {
        ctx.addIssue({ code: 'custom', message: issue });
      }
    }),

  /**
   * Whether these are all the entities the device has now - it was described again, set up
   * differently - so any other it had is removed, with its history. Left out, an entity is only
   * ever added or updated: a device heard again after a restart keeps what it had.
   */
  replacesEntities: z.boolean().optional(),
});

/**
 * What is wrong with the keys of one device's entities, if anything.
 *
 * @param entities - The device's entities.
 * @returns Why they are refused, or nothing.
 */
export function entityKeysIssue(
  entities: readonly Pick<EntityRegistration, 'entityId' | 'key' | 'index'>[],
): string | undefined {
  const indexes = new Map<string, (number | undefined)[]>();

  for (const entity of entities) {
    if (entity.key === undefined) {
      return `${entity.entityId} has no key`;
    }

    indexes.set(entity.key, [...(indexes.get(entity.key) ?? []), entity.index]);
  }

  for (const [key, list] of indexes) {
    if (list.length > 1 && (list.includes(undefined) || new Set(list).size !== list.length)) {
      return `Key ${key} repeats: give every one a distinct index`;
    }
  }

  return undefined;
}

/** Asks `core` to complete the device an instance has identified. */
export type RegisterDeviceRequest = z.output<typeof registerDeviceRequestSchema>;

/** What every package device's public id starts with, so no device the owner adds can take it. */
export const PACKAGE_DEVICE_PREFIX = 'package-';

/** The longest a device's public id is: an instance id's length. */
const MAXIMUM_DEVICE_ID_LENGTH = 64;

/**
 * A short digest of some text, to tell two ids apart that were cut to the same length. FNV-1a,
 * so the browser and every service make the same one without a crypto library.
 *
 * @param text - The text.
 * @returns Eight hexadecimal digits.
 */
function shortDigest(text: string): string {
  let hash = 0x81_1c_9d_c5;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
}

/**
 * The public id of a package's device: what the devices page lists it under.
 *
 * @param packageId - The package.
 * @param externalId - The device's own id at the package.
 * @returns `package-<package>-<slug>`, cut to 64 characters with a digest when it is longer.
 */
export function packageDeviceId(packageId: string, externalId: string): string {
  const slug =
    externalId
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-+|-+$/g, '') || 'device';
  const whole = `${PACKAGE_DEVICE_PREFIX}${packageId}-${slug}`;

  if (whole.length <= MAXIMUM_DEVICE_ID_LENGTH) {
    return whole;
  }

  const digest = shortDigest(externalId);

  return `${whole.slice(0, MAXIMUM_DEVICE_ID_LENGTH - digest.length - 1).replace(/-+$/, '')}-${digest}`;
}

/**
 * What the entities of a package's devices are called after their domain: the package's id, so
 * one package cannot take another's entities, or an integration's.
 *
 * @param packageId - The package.
 * @returns `<package>_`, dashes as underscores.
 */
export function packageObjectPrefix(packageId: string): string {
  return `${packageId.replaceAll('-', '_')}_`;
}

/** One device a package has, with its entities. */
export const packageDeviceRegistrationSchema = z.object({
  /** The device's own id at the package: stable, what finds it again. */
  externalId: z.string().min(1).max(256),

  /** What the device starts as called; the owner's name, once given, outlives it. */
  name: z.string().min(1).max(128),

  icon: iconIdSchema.optional(),
  manufacturer: z.string().max(128).optional(),
  model: z.string().max(128).optional(),
  swVersion: z.string().max(64).optional(),

  /** Its entities, each named `<domain>.<package>_<object>` (packageObjectPrefix). */
  entities: z.array(entityRegistrationSchema).max(256).default([]),
});

/** One device a package has. */
export type PackageDeviceRegistration = z.output<typeof packageDeviceRegistrationSchema>;

/** Every device a package has, whole: what is not in it is removed. */
export const syncPackageRequestSchema = z.strictObject({
  packageId: packageIdSchema,
  devices: z
    .array(packageDeviceRegistrationSchema)
    .max(512)
    .refine(
      (devices) => new Set(devices.map((device) => device.externalId)).size === devices.length,
      { message: 'Each device needs an externalId of its own' },
    ),
});

/** Every device a package has. */
export type SyncPackageRequest = z.output<typeof syncPackageRequestSchema>;

/** What `core` did with a package's devices. */
export const syncPackageReplySchema = z.object({
  devices: z.array(
    z.object({
      deviceId: z.string().min(1).max(64),
      externalId: z.string().min(1).max(256),
      entityIds: z.array(entityIdSchema),
    }),
  ),

  /** Entities it did not write, and why: an id another owner has, one outside the package's. */
  refused: z.array(z.object({ entityId: z.string().max(128), reason: z.string().max(256) })),

  /** Devices gone from the list but kept, because an alias reads one of their entities. */
  kept: z.array(z.string().max(256)),
});

/** What `core` did with a package's devices. */
export type SyncPackageReply = z.output<typeof syncPackageReplySchema>;

/** Asks `core` to release everything a package being removed has. */
export const removePackageRequestSchema = z.strictObject({ packageId: packageIdSchema });

/** Asks `core` to release everything a package being removed has. */
export type RemovePackageRequest = z.output<typeof removePackageRequestSchema>;

/** What `core` released: the package's devices, by their public ids. */
export const removePackageReplySchema = z.object({
  deviceIds: z.array(z.string().min(1).max(64)),
});

/** What `core` released. */
export type RemovePackageReply = z.output<typeof removePackageReplySchema>;

/** What `core` wrote. */
export const registerDeviceReplySchema = z.object({
  deviceId: z.uuid(),

  /**
   * One per entity sent, in the same order: the id the entity has. The one `hub` composed for a
   * new entity; the one it was created with for an entity found by its key, or by a key it had
   * before (`renamedFrom`), since an entity id is never composed again.
   */
  entityIds: z.array(entityIdSchema).min(1),

  /**
   * The entities this registration wrote for the first time - every one on a device's first
   * identification, adopted or typed in, none when it is heard again: what `hub` imports a
   * device's past for.
   */
  createdEntityIds: z.array(entityIdSchema).default([]),
});

/** What `core` wrote. */
export type RegisterDeviceReply = z.output<typeof registerDeviceReplySchema>;

/** Why a device went without the owner removing it: it was the same hardware as another. */
export const DEVICE_REMOVAL_REASONS = ['duplicate'] as const;

/** Why a device went without the owner removing it. */
export type DeviceRemovalReason = (typeof DEVICE_REMOVAL_REASONS)[number];

/** The device already in the house that another turned out to be, by its public id and name. */
export const duplicateOfSchema = z.object({
  id: integrationIdSchema,
  name: z.string().min(1).max(128),
});

/** The device already in the house that another turned out to be. */
export type DuplicateOf = z.output<typeof duplicateOfSchema>;

/**
 * The details of the `ConflictError` `core` answers a registration with when another device of
 * the same vendor already has the `externalId`: the hardware is in the house already. `hub` reads
 * them to stop the instance and have it removed, rather than asking again.
 */
export const duplicateDeviceDetailsSchema = z.object({
  reason: z.literal('duplicate'),
  duplicateOf: duplicateOfSchema,
});

/** What `core` says about a device that is another already in the house. */
export type DuplicateDeviceDetails = z.output<typeof duplicateDeviceDetailsSchema>;

/**
 * What a refusal says about hardware already in the house, when that is what an error is: `core`
 * completing a device, or `api` adding one found.
 *
 * @param error - What was thrown.
 * @returns The details naming the device it already is, or nothing for any other error.
 */
export function duplicateOf(error: unknown): DuplicateDeviceDetails | undefined {
  if (!(error instanceof ConflictError)) {
    return undefined;
  }

  const parsed = duplicateDeviceDetailsSchema.safeParse(error.details);

  return parsed.success ? parsed.data : undefined;
}

/**
 * Asks `core` to release a device the owner is removing.
 *
 * Strict, and only the id: which rows go is not the caller's to choose. `core` deletes the
 * entities, the identity row and the instance row together, because the entities restrict the
 * instance's deletion and the directory it routes by must forget them in the same step.
 */
export const unregisterDeviceRequestSchema = z.strictObject({
  integrationId: integrationIdSchema,

  /**
   * Why it goes, when nobody asked: `duplicate`, sent by `hub` for a device added by hand that
   * turned out to be one already in the house. Carried into the `removed` event.
   */
  reason: z.enum(DEVICE_REMOVAL_REASONS).optional(),

  /** With `duplicate`: the device it was. */
  duplicateOf: duplicateOfSchema.optional(),
});

/** Asks `core` to release a device the owner is removing. */
export type UnregisterDeviceRequest = z.output<typeof unregisterDeviceRequestSchema>;

/** What `core` released: the identity row, when the device had been identified, and every entity. */
export const unregisterDeviceReplySchema = z.object({
  deviceId: z.uuid().nullable(),
  entityIds: z.array(entityIdSchema),
});

/** What `core` released. */
export type UnregisterDeviceReply = z.output<typeof unregisterDeviceReplySchema>;

/**
 * Asks `core` to write down the firmware a running device now reports.
 *
 * What identification read is what the device ran then; an update changes it, and the device
 * says so in what it reports afterwards. Only the two versions, and only when they changed:
 * everything else on the row is the owner's or identification's.
 */
export const deviceInfoRequestSchema = z.strictObject({
  integrationId: integrationIdSchema,
  swVersion: z.string().min(1).max(64).optional(),
  hwVersion: z.string().min(1).max(64).optional(),
});

/** Asks `core` to write down the firmware a running device now reports. */
export type DeviceInfoRequest = z.output<typeof deviceInfoRequestSchema>;

/** Whether the row changed; false when it already said so, or there is no row. */
export const deviceInfoReplySchema = z.object({ isChanged: z.boolean() });

/** Whether the row changed. */
export type DeviceInfoReply = z.output<typeof deviceInfoReplySchema>;

/**
 * Asks `core` to take in an alias the API has just written or changed.
 *
 * The API writes an alias's rows - the entity, the definition, its sources and capabilities -
 * and `core` holds what it routes and recomputes by: the directory, the alias catalogue, the
 * live state. This is the step that brings the second in line with the first, the way a
 * device's completion does. `core` reads the rows back itself rather than being handed them,
 * so what it runs is what was committed.
 */
export const syncAliasRequestSchema = z.strictObject({ entityId: entityIdSchema });

/** Asks `core` to take in an alias the API has just written or changed. */
export type SyncAliasRequest = z.output<typeof syncAliasRequestSchema>;

/** Whether `core` found the alias to take in; false when its rows are already gone. */
export const syncAliasReplySchema = z.object({ isLoaded: z.boolean() });

/**
 * Asks `core` to take in the links of some entities the API has just made, undone or changed -
 * which entity reads through which, and which way it prefers - for the reason an alias is synced:
 * the API writes the rows, `core` routes and records by them. Named by entity row, every one whose
 * link changed, both sides of each pair.
 */
export const syncLinksRequestSchema = z.strictObject({
  entityRowIds: z.array(z.uuid()).min(1).max(1024),
});

/** Asks `core` to take in the links of some entities. */
export type SyncLinksRequest = z.output<typeof syncLinksRequestSchema>;

/** How many of the entities `core` still had. */
export const syncLinksReplySchema = z.object({ synced: z.int().min(0) });

/**
 * Asks `core` to read again whether an entity is enabled, after the API has changed it: `core`
 * refuses commands to a disabled entity and records none of its states, from its own directory.
 */
export const syncEntityRequestSchema = z.strictObject({ entityId: entityIdSchema });

/** Asks `core` to read an entity's enabled flag again. */
export type SyncEntityRequest = z.output<typeof syncEntityRequestSchema>;

/** Whether `core` had the entity; false when it is not registered with it. */
export const syncEntityReplySchema = z.object({ isLoaded: z.boolean() });

/** Whether `core` had the entity. */
export type SyncEntityReply = z.output<typeof syncEntityReplySchema>;

/** Asks what each source of a linked entity last said. */
export const linkSourcesRequestSchema = z.strictObject({ entityId: entityIdSchema });

/** What each source last said, the leading entity first; empty for an entity not linked. */
export const linkSourcesReplySchema = z.object({
  items: z.array(
    z.object({
      entityId: entityIdSchema,

      /** The instance it comes through. */
      source: z.string(),
      isActive: z.boolean(),
      state: entityStateSchema.nullable(),
    }),
  ),
});

/** What each source of a linked entity last said. */
export type LinkSourcesReply = z.output<typeof linkSourcesReplySchema>;

/** Whether `core` found the alias to take in. */
export type SyncAliasReply = z.output<typeof syncAliasReplySchema>;

/**
 * Asks `core` to put a value in a Stored part of an alias, on behalf of a person.
 *
 * `core` alone writes what these parts hold: a command and a person setting one pass through the
 * same place, so neither can undo the other. For a part no command sets (a title, a thermostat's
 * action) this is the only way in; where a command exists, commanding it also runs its actions.
 */
export const setAliasValueRequestSchema = z.strictObject({
  entityId: entityIdSchema,
  part: aliasPartKeySchema,
  value: aliasPartValueSchema,
  userId: z.uuid(),
});

/** Asks `core` to put a value in a Stored part of an alias. */
export type SetAliasValueRequest = z.output<typeof setAliasValueRequestSchema>;

/** What `core` holds for the part now. */
export const setAliasValueReplySchema = z.object({ value: aliasPartValueSchema });

/** What `core` holds for the part now. */
export type SetAliasValueReply = z.output<typeof setAliasValueReplySchema>;

/**
 * Asks `core` to delete an alias: its entity row, which takes the definition with it, and
 * everything `core` holds about it, in one step - for the reason a device's release is one.
 * Refused with a conflict naming the aliases that still read it.
 */
export const removeAliasRequestSchema = z.strictObject({ entityId: entityIdSchema });

/** Asks `core` to delete an alias. */
export type RemoveAliasRequest = z.output<typeof removeAliasRequestSchema>;

/** What `core` deleted. */
export const removeAliasReplySchema = z.object({ entityId: entityIdSchema });

/** What `core` deleted. */
export type RemoveAliasReply = z.output<typeof removeAliasReplySchema>;

/**
 * What can happen to a device that everyone else needs to hear about.
 *
 * `updated` is everything else a list shows that changed on its own, without anyone editing the
 * device: its instance found it and is running, its firmware version changed. It carries no
 * entities - they did not change - and a reader reads the device again; or the device was set up
 * differently and described again, when it carries the entities it has now and `described`.
 */
export const DEVICE_EVENTS = ['added', 'removed', 'offline', 'updated'] as const;

/** What can happen to a device that everyone else needs to hear about. */
export type DeviceEvent = (typeof DEVICE_EVENTS)[number];

/**
 * What a device lifecycle event carries.
 *
 * Enough for a browser to update a list without asking for it again: which device, who owns it,
 * what it is called, and which entities went with it. `offline` names the whole device rather
 * than each entity, because a hub losing power takes twenty entities with it and twenty
 * unavailability events say the same thing twenty times without saying why.
 */
export const deviceEventSchema = z.object({
  /** The device's public id - the instance id it is listed under, not the registry row. */
  deviceId: integrationIdSchema,

  /** The integration instance or package that owns it. */
  source: sourceRefSchema,

  name: z.string().min(1).max(128),
  entityIds: z.array(entityIdSchema),

  /**
   * On `updated`, for a device described again because it was set up differently: the entities
   * removed and added, each by its address and its name then.
   */
  described: z
    .object({
      added: z.array(z.object({ entityId: entityIdSchema, name: z.string().max(128) })),
      removed: z.array(z.object({ entityId: entityIdSchema, name: z.string().max(128) })),
    })
    .optional(),

  /** On `removed`, when nobody asked: why it went. */
  reason: z.enum(DEVICE_REMOVAL_REASONS).optional(),

  /** On `removed` with `duplicate`: the device it was, which the owner is offered to open. */
  duplicateOf: duplicateOfSchema.optional(),
});

/** What a device lifecycle event carries. */
export type DeviceEventPayload = z.output<typeof deviceEventSchema>;

/**
 * Narrows a subject token to a device event.
 *
 * The last token of `nebula.v1.event.device.*` is a string as far as the bus is concerned. This
 * is what turns it back into the union without a cast, the way `isEntityId` does for identifiers.
 *
 * @param value - The token to check.
 * @returns True when it names a device event.
 */
export function isDeviceEvent(value: string): value is DeviceEvent {
  return (DEVICE_EVENTS as readonly string[]).includes(value);
}
