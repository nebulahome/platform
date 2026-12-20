/**
 * How the configured parts of a home read over HTTP: areas, devices, scenes, automations,
 * aliases and installed packages.
 *
 * These are configuration rather than state. They change when a person changes them, not when a
 * sensor reports, which is why they are read from the database directly rather than from the
 * registry `core` holds in memory.
 */
import { z } from 'zod';

import {
  AUTOMATION_RECENT_RUNS,
  automationLastRunSchema,
  automationRecentRunSchema,
} from './api-history.js';
import { automationPausedReasonSchema } from './auth.js';
import { automationDefinitionSchema } from './automation-definition.js';
import { capabilityStateSchema } from './capabilities.js';
import { connectionIdSchema } from './connections.js';
import { entityIdSchema } from './entity-id.js';
import { ConflictError } from './errors.js';
import { iconIdSchema } from './icons.js';
import { integrationAccountViewSchema } from './integration-accounts.js';
import {
  INTEGRATION_STATES,
  integrationIdSchema,
  integrationVendorSchema,
  VENDOR_ID_PATTERN,
} from './integrations.js';
import { jsonObjectSchema } from './json.js';
import { deviceLinkViewSchema, suggestedLinkSchema } from './links.js';
import { onFailureSchema } from './on-failure.js';
import { managedStatusSchema } from './supervisor.js';
import { TAGS_PER_ROW_MAXIMUM } from './tags.js';
import { timestampSchema } from './timestamp.js';

/**
 * Where a device comes from: an integration instance, the platform itself, one of the host's
 * containers, which the supervisor measures and controls, a package, or a virtual device that
 * only holds aliases.
 */
export const DEVICE_ORIGINS = ['integration', 'system', 'container', 'package', 'virtual'] as const;

/** Where a device comes from. */
export type DeviceOrigin = (typeof DEVICE_ORIGINS)[number];

/**
 * One device: the driver that reaches it, and what names it - one row of `registry.devices`.
 *
 * Two halves under one id. The **connection half** is the driver bound to one of its vendor's
 * connections and a transport, pointed at something, which `hub` runs and reports on; `state`,
 * `lastError` and `lastStartedAt` are its and nobody else's, which the database enforces with a
 * column-level grant. The **identity half** is what the owner called it, its icon, and what the
 * hardware said about itself once `hub` heard from it. The id is the device's slug, the token
 * every entity of the device carries as its `source`.
 *
 * Not a package. A **package** is the unit that ships and is supervised; a device is one thing
 * in the house that a driver talks to.
 */
export const deviceViewSchema = z.object({
  /** The device's slug: its public id, and what an entity of it carries as its source. */
  id: integrationIdSchema,

  /**
   * Whether an integration instance reaches it, or it is the machine the platform runs on.
   *
   * The system device has no instance: its connection half is filled with fixed values -
   * `nebula/system`, the `system` transport, always running - so a page that lists devices
   * reads it like any other, and one that edits a connection checks this first. Only its name,
   * icon, room and tags can change, and it cannot be removed.
   */
  origin: z.enum(DEVICE_ORIGINS).default('integration'),

  /** What the owner calls it. */
  name: z.string(),

  /** The catalogue icon the owner picked, or the driver's default; null for none. */
  icon: iconIdSchema.nullable(),

  /** The driver, as `vendor/driver`: `shelly/dimmer-pm`. */
  kind: z.string(),

  kindVersion: z.string(),

  /** The two halves of the kind, so a page can group by vendor without splitting a string. */
  vendorId: z.string(),
  driverId: z.string(),

  /** The driver's name as the catalogue has it, or its id when the hub is away. */
  driverName: z.string(),

  /**
   * The catalogue model: the one recognition named or the owner picked when adding the device
   * (`X1C`, `1PM Mini Gen3`). Null when neither happened.
   */
  model: z.string().nullable(),

  /** What the hardware says it is, once identified, in its own words. Null until then. */
  reportedModel: z.string().nullable(),

  /**
   * The series its model belongs to, as the driver groups its models (`X series` for an X1C);
   * null for a model the driver puts in none, or no model. What a page says the device is, beside
   * the model, in place of the driver's name.
   */
  series: z.string().nullable().default(null),

  /**
   * Which of its vendor's connections reaches it (`local`, `cloud`); null for the system
   * device, which has none.
   */
  connectionId: connectionIdSchema.nullable(),

  /** Which transport carries it: `http`, `mqtt`. */
  transport: z.string(),

  /**
   * The transport's configuration, with its secrets withheld.
   *
   * A configuration is what an owner has to see to correct it - which address, which broker -
   * and it is also where a password lives. Serving the whole of it would put that password in
   * every browser that opens the page and in every cache between here and there, to no purpose:
   * nobody reads a password back, they replace it.
   *
   * A value the bundle declared secret is stored sealed and served as `{ "$sealed": true }`: the
   * form learns that one is kept, and nothing else. Anything else with a secret-looking key name
   * is removed outright, a blunt instrument that is meant to be: a row written by hand, or by a
   * transport this service has never heard of, still gets its `password` withheld.
   */
  transportConfig: jsonObjectSchema,

  /** Whatever the bundle itself takes, with its secrets withheld the same way. */
  options: jsonObjectSchema,

  /** Whether the owner has it switched on. */
  isEnabled: z.boolean(),

  state: z.enum(INTEGRATION_STATES),

  /** Why it last failed. */
  lastError: z.string().nullable(),

  /** When it last started. */
  lastStartedAt: timestampSchema.nullable(),

  /** When one of its entities last reported. Null until one has. */
  lastUpdatedAt: timestampSchema.nullable(),

  /** The hardware's own identifier, once the instance has heard from it. Null until then. */
  externalId: z.string().nullable(),

  manufacturer: z.string().nullable(),
  swVersion: z.string().nullable(),
  hwVersion: z.string().nullable(),

  /** The room it is in, by id and by key and name; nulls for a device in no room. */
  areaId: z.uuid().nullable(),
  areaKey: z.string().nullable(),
  areaName: z.string().nullable(),

  /** The entities it exposes; empty until identified. */
  entityIds: z.array(entityIdSchema),

  /** The tags on it, by id; the tags themselves come from `GET /tags`. */
  tagIds: z.array(z.uuid()).default([]),

  /** The hardware's MAC address and serial, when it said them. */
  mac: z.string().nullable().default(null),
  serialNumber: z.string().nullable().default(null),

  /** When the house first had it. */
  createdAt: timestampSchema.nullable().default(null),

  /**
   * Every way into it, when it is reached more than one way: one device, two transports. Null for
   * a device reached one way.
   */
  linked: deviceLinkViewSchema.nullable().default(null),

  /**
   * Pairs of its entities that read the same thing and are not linked - what its Sensors list
   * suggests to link. Empty for a device reached one way.
   */
  suggestedLinks: z.array(suggestedLinkSchema).default([]),

  /**
   * The device this one is part of, when its integration says so and that device is in the house:
   * the inverter of an EPS output. Null otherwise.
   */
  parentId: integrationIdSchema.nullable().default(null),

  /** The devices that are part of this one, in the order of their names. Empty for most. */
  childIds: z.array(integrationIdSchema).default([]),
});

/** One device. */
export type DeviceView = z.output<typeof deviceViewSchema>;

/** Asks what removing some devices would take with it and stop. */
export const deviceRemovalPreviewRequestSchema = z.object({
  deviceIds: z.array(z.string().min(1).max(64)).min(1).max(500),
});

/** Asks what removing some devices would take with it and stop. */
export type DeviceRemovalPreviewRequest = z.output<typeof deviceRemovalPreviewRequestSchema>;

/** Something that uses a device's entities, by id and name. */
export const deviceRemovalUserSchema = z.object({ id: z.string(), name: z.string() });

/** One device a removal takes: one asked for, or a part that goes with its parent. */
export const deviceRemovalDeviceSchema = z.object({
  id: z.string(),
  name: z.string(),
  model: z.string().nullable(),

  /** How many entities go with it. */
  entities: z.int().min(0),

  /** The device it goes with, for a part taken with its parent; null for one asked for. */
  parentId: z.string().nullable(),
});

/** An alias that reads an entity a removal would take, which blocks it. */
export const deviceRemovalBlockerSchema = z.object({
  id: z.string(),
  name: z.string(),

  /** What it reads that would go, each with the device it belongs to. */
  reads: z.array(z.object({ entityId: entityIdSchema, name: z.string(), deviceName: z.string() })),
});

/**
 * What removing some devices would do: every device that goes, parts included; what stops
 * working until pointed elsewhere; and the aliases that read one of the entities, which block
 * the removal until they read something else.
 */
export const deviceRemovalSchema = z.object({
  devices: z.array(deviceRemovalDeviceSchema),
  usedBy: z.object({
    automations: z.array(deviceRemovalUserSchema),
    scenes: z.array(deviceRemovalUserSchema),
    dashboards: z.array(deviceRemovalUserSchema),

    /** Aliases whose actions command one of the entities: they go on, without that command. */
    aliases: z.array(deviceRemovalUserSchema),
  }),
  blockedBy: z.object({ aliases: z.array(deviceRemovalBlockerSchema) }),
});

/** What removing some devices would do. */
export type DeviceRemoval = z.output<typeof deviceRemovalSchema>;

/**
 * What the owner decides about a device being added, however it is added (the wizard's Details
 * step): its name and icon, its room and tags, and its driver's options.
 *
 * Never its id: the API makes the slug from the name (ROOT PLAN_INTEGRATIONS_V2.md D3), with
 * `-2`, `-3` for a name already taken, so it reads in a log and nobody types one.
 */
const deviceDetailsSchema = z.object({
  /** What the owner calls it; the form starts it from the model. */
  name: z.string().trim().min(1).max(128),

  /** A catalogue icon; the driver's default when omitted. */
  icon: iconIdSchema.optional(),

  /** The values its driver's `options.json` fields collected. */
  options: jsonObjectSchema.default({}),

  /** The room to put it in as it is added; none by default. */
  areaId: z.uuid().optional(),

  /** The tags to put on it as it is added; none by default. */
  tagIds: z.array(z.uuid()).max(TAGS_PER_ROW_MAXIMUM).default([]),
});

/**
 * What adding a device by hand accepts: "Add it anyway" (ROOT PLAN_INTEGRATIONS_V2.md §5.8), for a
 * device that did not answer when it was recognised. It is saved with no hardware id and stays
 * `identifying` until it answers. Every other device is added by adopting its candidate.
 *
 * The driver is the connection's driver that lists the model. `kindVersion` and `transport` are
 * not accepted: they come from the bundle, and a client that could set them could pair a driver
 * with a transport it was never written for.
 */
export const deviceCreateSchema = deviceDetailsSchema.extend({
  vendorId: z.string().regex(VENDOR_ID_PATTERN),

  /** Which of the vendor's connections reaches it. */
  connectionId: connectionIdSchema,

  /** Which model, from the models of the connection's drivers: it decides the driver. */
  model: z.string().min(1).max(64),

  /** What the connection's fields collected. */
  values: jsonObjectSchema,
});

/** What adding a device by hand accepts. */
export type DeviceCreate = z.output<typeof deviceCreateSchema>;

/**
 * What adopting a candidate accepts: what the owner decides, and nothing the device said.
 *
 * The driver, the connection and the address come from the candidate, and the API reads them from
 * the hub rather than from this body, so a client cannot adopt a device as another kind or point
 * it elsewhere.
 */
export const discoveryAdoptSchema = deviceDetailsSchema.extend({
  /**
   * Which model: one of the candidate's choices when it offers more than one, and required when
   * its `model` is null - the driver is then the connection's driver that lists it.
   */
  model: z.string().min(1).max(64).optional(),

  /**
   * For a device heard on the network: the fields of its connection discovery left empty - a
   * password. Refused for a candidate recognised in the wizard or added by the platform, whose
   * values the hub keeps.
   */
  transportConfig: jsonObjectSchema.default({}),

  /**
   * The device already in the house this one is a second way into (D12, the candidate's
   * `twinOf`): the new device is linked to it.
   */
  asTwinOf: integrationIdSchema.optional(),
});

/** What adopting a discovered device accepts. */
export type DiscoveryAdopt = z.output<typeof discoveryAdoptSchema>;

/**
 * What changing a device accepts.
 *
 * Configuration and identity only. `state`, `lastError` and `lastStartedAt` are what the hub
 * reports about a thing it is running, and letting the API write them would let a form
 * overwrite the truth with an assumption. `kind` and `transport` are absent for a different
 * reason: changing either makes it a different device, and the honest way to express that is a
 * new device beside the old one.
 *
 * `options` is opaque here: the driver's vocabulary, declared in its `options.json`, which the API
 * checks a change against once it has fetched it from the hub. The connection - the address and
 * its credentials - is not changed here: the same hardware must answer at the new one first
 * (D13), so it is changed through a pairing flow.
 */
export const deviceUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(128),

    /** A catalogue icon, or null to have none. */
    icon: iconIdSchema.nullable(),

    /** Whether the owner wants it running. */
    isEnabled: z.boolean(),

    /** A corrected pick; checked against the driver's list, as on create. */
    model: z.string().min(1).max(64),

    /** Refused, with where it is changed instead. */
    transportConfig: z.never({
      message: 'Changed through POST /api/v1/devices/:deviceId/connection/pairing',
    }),

    /** Anything the driver takes. */
    options: jsonObjectSchema,

    /** The room to put it in, or null to take it out of the one it is in. */
    areaId: z.uuid().nullable(),

    /** Every tag the device should carry - the whole set, replacing what it had. */
    tagIds: z.array(z.uuid()).max(TAGS_PER_ROW_MAXIMUM),

    /** For a linked device: the way in its entities are read through first. */
    preferredTransport: integrationIdSchema,
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to change' });

/** What changing a device accepts. */
export type DeviceUpdate = z.output<typeof deviceUpdateSchema>;

/** One entity's target state inside a scene. */
export const sceneMemberSchema = z.object({
  entityId: entityIdSchema,

  /** The name the interface shows, so a scene reads without a second request. */
  entityName: z.string(),

  /** What this entity should be set to. */
  targetState: jsonObjectSchema,
});

/** One entity's target state inside a scene. */
export type SceneMember = z.output<typeof sceneMemberSchema>;

/**
 * A member whose entity did not exist when the scene was written - typically one brought in from
 * a file. It is kept by address, with what it was going to set, until somebody picks the entity
 * it stands for; a scene holding any cannot be applied. The target state is not checked against
 * capabilities, since there is no entity to check it against yet.
 */
export const sceneUnresolvedMemberSchema = z.object({
  entityId: entityIdSchema,
  targetState: jsonObjectSchema,
});

/** A member whose entity did not exist when the scene was written. */
export type SceneUnresolvedMember = z.output<typeof sceneUnresolvedMemberSchema>;

/**
 * Refuses to apply a scene that still has members waiting for an entity: half a scene is not the
 * scene somebody saved. Shared by the API, which answers the Apply button, and `core`, which
 * applies a scene for an automation.
 *
 * @param unresolvedMembers - The scene's stored list.
 * @throws {ConflictError} When it is not empty.
 */
export function assertSceneResolved(unresolvedMembers: unknown): void {
  if (Array.isArray(unresolvedMembers) && unresolvedMembers.length > 0) {
    const addresses = unresolvedMembers
      .map((member: unknown) =>
        typeof member === 'object' && member !== null && 'entityId' in member
          ? String(member.entityId)
          : '?',
      )
      .join(', ');

    throw new ConflictError(`The scene names entities that do not exist: ${addresses}`, {
      details: { unresolved: unresolvedMembers.length },
    });
  }
}

/** A saved set of entity states. */
export const sceneViewSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  icon: z.string().nullable(),
  areaKey: z.string().nullable(),

  /** What happens when one member fails to apply. */
  onFailure: onFailureSchema,

  /** What it sets. */
  members: z.array(sceneMemberSchema),

  /** Members waiting for an entity; while there is any the scene cannot be applied. */
  unresolvedMembers: z.array(sceneUnresolvedMemberSchema),
});

/** A saved set of entity states. */
export type SceneView = z.output<typeof sceneViewSchema>;

/**
 * One entity to set when a scene is created or rewritten.
 *
 * `entityId` is the address (`light.kitchen`); the row stores the registry uuid behind it.
 */
export const sceneMemberInputSchema = z.object({
  entityId: entityIdSchema,
  targetState: capabilityStateSchema,
});

/** One entity to set when a scene is created or rewritten. */
export type SceneMemberInput = z.output<typeof sceneMemberInputSchema>;

/** How an automation handles a second trigger while it is still running. */
export const AUTOMATION_MODES = ['single', 'restart', 'queued', 'parallel'] as const;

/** How an automation handles a second trigger while it is still running. */
export type AutomationMode = (typeof AUTOMATION_MODES)[number];

/**
 * The stable identifier a person types once and code refers to forever.
 *
 * Separate from the name for the same reason an entity's address is separate from its label:
 * renaming "Evening lights" to "Dusk lights" must not break the automation that runs it. Snake
 * case because it is also what a permission scope is written in.
 */
export const libraryKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,62}$/, 'Must be lower case letters, digits and underscores');

/**
 * What creating a scene needs.
 *
 * Members are validated as writable target states here; resolving them to rows and checking
 * each entity actually declares those capabilities is the service's job, because that needs
 * the registry.
 */
export const sceneCreateSchema = z.object({
  key: libraryKeySchema,
  name: z.string().trim().min(1).max(120),
  icon: z.string().trim().min(1).max(64).nullable().optional(),
  areaId: z.uuid().nullable().optional(),
  onFailure: onFailureSchema.default('partial'),
  members: z.array(sceneMemberInputSchema).max(200).default([]),
  unresolvedMembers: z.array(sceneUnresolvedMemberSchema).max(200).default([]),
});

/** What creating a scene needs. */
export type SceneCreate = z.output<typeof sceneCreateSchema>;

/**
 * What changing a scene accepts.
 *
 * A partial map without the key: the identifier other things refer to cannot move. When
 * `members` is present it replaces the whole set, rather than merging, so a save from the
 * editor is exactly what ends up stored.
 */
export const sceneUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    icon: z.string().trim().min(1).max(64).nullable(),
    areaId: z.uuid().nullable(),
    onFailure: onFailureSchema,
    members: z.array(sceneMemberInputSchema).max(200),
    unresolvedMembers: z.array(sceneUnresolvedMemberSchema).max(200),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Nothing to change',
  });

/** What changing a scene accepts. */
export type SceneUpdate = z.output<typeof sceneUpdateSchema>;

/** How one member of a scene fared when it was applied. */
export const sceneApplyMemberResultSchema = z.object({
  entityId: entityIdSchema,
  ok: z.boolean(),
  error: z.string().nullable(),
});

/** How one member of a scene fared when it was applied. */
export type SceneApplyMemberResult = z.output<typeof sceneApplyMemberResultSchema>;

/**
 * What applying a scene produced.
 *
 * Per-entity outcomes rather than a single success: one lamp that did not answer must not
 * hide that the others did, and a rollback is recorded on the members it touched.
 */
export const sceneApplyResultSchema = z.object({
  sceneId: z.uuid(),
  applied: z.int().min(0),
  failed: z.int().min(0),
  members: z.array(sceneApplyMemberResultSchema),
});

/** What applying a scene produced. */
export type SceneApplyResult = z.output<typeof sceneApplyResultSchema>;

/** Minimal account metadata for the user who created an automation. */
export const automationCreatorSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  username: z.string(),
  isActive: z.boolean(),
});

/** Minimal account metadata for the user who created an automation. */
export type AutomationCreator = z.output<typeof automationCreatorSchema>;

/** A rule: when this happens, if these hold, do this. */
export const automationViewSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  description: z.string(),

  /** A catalogue icon id; null draws the default glyph. */
  icon: z.string().nullable(),

  /** The trigger, if, and then, as the engine stores them. */
  definition: jsonObjectSchema,

  mode: z.enum(AUTOMATION_MODES),

  /** How long one run may take before it is abandoned. */
  maxRuntimeMs: z.int().min(0),

  isEnabled: z.boolean(),

  /** When it last fired. Null means never. */
  lastTriggeredAt: timestampSchema.nullable(),

  /** How its latest recorded run went. Null when it has none on record. */
  lastRun: automationLastRunSchema.nullable(),

  /** Its latest runs, oldest first and newest last; empty when it has never run. */
  recentRuns: z.array(automationRecentRunSchema).max(AUTOMATION_RECENT_RUNS),

  /**
   * The entities, areas and tags it names that do not exist. While any list is non-empty it does
   * not run: the engine refuses the run rather than fail halfway through it.
   */
  missing: z.object({
    entities: z.array(entityIdSchema),
    areas: z.array(z.string()),
    tags: z.array(z.string()),
  }),

  /** The user who created this automation, or null when unattributed. */
  createdBy: automationCreatorSchema.nullable().optional(),

  /** Why this automation was paused automatically, or null when not auto-paused. */
  pausedReason: automationPausedReasonSchema.nullable().optional(),
});

/** A rule. */
export type AutomationView = z.output<typeof automationViewSchema>;

/**
 * What creating an automation needs.
 *
 * The definition is validated in full rather than accepted as opaque JSON: the column has always
 * claimed to hold a document of a known shape, and the only moment anybody can be told it does
 * not is while they are still looking at the form.
 */
export const automationCreateSchema = z.object({
  key: libraryKeySchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2_000).default(''),
  icon: z.string().trim().min(1).max(64).nullable().optional(),
  definition: automationDefinitionSchema,
  mode: z.enum(AUTOMATION_MODES).default('single'),

  /**
   * A day is the ceiling, as the column's. A run that waits for the evening is an automation;
   * one that waits for next week is a schedule.
   */
  maxRuntimeMs: z.int().min(1_000).max(86_400_000).default(300_000),
  isEnabled: z.boolean().default(true),
});

/** What creating an automation needs. */
export type AutomationCreate = z.output<typeof automationCreateSchema>;

/**
 * What changing one accepts.
 *
 * A partial map, and the key is not in it. Two people editing different fields do not overwrite
 * each other, and the identifier other automations refer to cannot move underneath them.
 */
export const automationUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2_000),
    icon: z.string().trim().min(1).max(64).nullable(),
    definition: automationDefinitionSchema,
    mode: z.enum(AUTOMATION_MODES),
    maxRuntimeMs: z.int().min(1_000).max(86_400_000),
    isEnabled: z.boolean(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Nothing to change',
  });

/** What changing an automation accepts. */
export type AutomationUpdate = z.output<typeof automationUpdateSchema>;

/**
 * What the automation editor needs to know of the house: the time zone its clocks run in and
 * where it stands, for the next runs of a schedule and the times of the sun.
 *
 * A route of its own, behind `automation:read`, because the setting and the house row sit behind
 * permissions somebody who writes automations need not have.
 */
export const automationHouseSchema = z.object({
  timeZone: z.string().min(1).max(64),
  position: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
});

/** What the automation editor knows of the house. */
export type AutomationHouse = z.output<typeof automationHouseSchema>;

/**
 * One vendor the hub has loaded, as `GET /integrations/vendors` lists it: the catalogue entry
 * with what the owner has done about it.
 *
 * `needsSetup` is the one thing a page has to know before offering Add device: the vendor
 * asks for something - an API key, an account - and nobody has given it yet. A vendor whose
 * `setup` has no required field never needs it, row or no row.
 */
export const integrationVendorViewSchema = integrationVendorSchema.extend({
  /** Whether a required vendor-wide setting is still missing. */
  needsSetup: z.boolean(),

  /** Whether the owner has saved the vendor's settings at all. */
  isConfigured: z.boolean(),

  /** The vendor's settings, secrets withheld the way an instance's are; empty when none saved. */
  transportConfig: jsonObjectSchema,
  options: jsonObjectSchema,

  /** When the settings were last saved. Null until they are. */
  configuredAt: timestampSchema.nullable(),

  /** How many devices have been added under it. */
  deviceCount: z.int().min(0),

  /** How many entities those devices expose. */
  entityCount: z.int().min(0),

  /**
   * Where each container the vendor depends on stands, in the catalogue's order; null for one the
   * supervisor did not answer about - it is down, or Docker cannot be reached.
   */
  containerStatuses: z.array(managedStatusSchema.nullable()).default([]),

  /** The accounts signed in to, for a vendor that has an account; empty otherwise. */
  accounts: z.array(integrationAccountViewSchema).default([]),

  /**
   * Whether the vendor has an account to sign in to and none is signed in: its devices cannot be
   * added until one is. False for a vendor without an account.
   */
  needsAccount: z.boolean().default(false),

  /**
   * Whether a package the vendor needs is missing or stopped - `packageProblems` says which: its
   * devices cannot be added, nor its instances started, until it runs.
   */
  needsPackage: z.boolean().default(false),

  /**
   * What the integrations index offers a vendor the platform installed: a newer release, or a
   * rebuild of the one installed in the local folder. Null for one under development, and while
   * the packet-manager cannot be asked.
   */
  update: z
    .object({
      latestVersion: z.string().max(64).nullable(),
      hasUpdate: z.boolean(),
      hasNewBuild: z.boolean(),
    })
    .nullable()
    .default(null),
});

/** One vendor the hub has loaded, with what the owner has done about it. */
export type IntegrationVendorView = z.output<typeof integrationVendorViewSchema>;

/**
 * What changing a vendor's settings accepts.
 *
 * Merged over what is stored, like an instance's change, and for the same reason: the form was
 * served the settings with their secrets withheld, and a whole-document write would send that
 * back and delete the key on the way through.
 */
export const integrationVendorConfigUpdateSchema = z
  .object({
    /** The values the vendor's `setup.transport` fields collected. */
    transportConfig: jsonObjectSchema,

    /** The values its `setup.options` fields collected. */
    options: jsonObjectSchema,
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to change' });

/** What changing a vendor's settings accepts. */
export type IntegrationVendorConfigUpdate = z.output<typeof integrationVendorConfigUpdateSchema>;
