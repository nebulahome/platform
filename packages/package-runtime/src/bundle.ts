/**
 * The two manifests a bundle is written as, and the one the runtime reads.
 *
 * A bundle is how an integration is distributed: a **vendor** directory - the company that
 * makes the devices, with a logo, a version, and whatever settings every device of theirs
 * shares - holding one **driver** directory per profile or entry point, each listing the
 * models it drives. Two files, because the two levels answer different questions: `manifest.json`
 * is what a catalogue lists and an owner recognises, `driver.json` is what the runtime loads
 * and an instance references. The split is also what ends the duplication the old flat layout
 * had, where every driver of one vendor repeated the vendor's name and description and the
 * three copies drifted.
 *
 * What the rest of the runtime reads is neither file but their composition, the
 * {@link BundleManifest}: the vendor's identity and version beside the driver's transport and
 * entry point, keyed by the vendor-qualified kind. {@link resolveManifest} is the only place the
 * two are joined, so a field that moves between the files moves in one function.
 *
 * `kind` is a trust boundary as much as a format. A declarative driver is data - it cannot do
 * anything a path cannot express - so a catalogue can publish one directly. A code driver is
 * JavaScript, and reaches a catalogue only after the manual approval ARCHITECTURE.md 10 already
 * requires of executable content.
 */
import { z } from 'zod';

import {
  BLUETOOTH_TRANSPORT,
  bluetoothProxyProfileSchema,
  CARD_SIZES,
  connectionIdSchema,
  declaredFieldSchema,
  iconIdSchema,
  infraredProfileSchema,
  INFRARED_TRANSPORT,
  INTEGRATION_KIND_PATTERN,
  jsonObjectSchema,
  MATTER_TRANSPORT,
  MODBUS_TRANSPORT,
  MQTT_HOUSE_TRANSPORT,
  packageRequiresSchema,
  SEMVER_PATTERN,
  serialLineSchema,
  setupPollingSchema,
  transportIdSchema,
  TWIN_FACTS,
} from '@nebulahome/contracts';

import { containerDependenciesSchema } from './containers.js';
import { claimConditionSchema } from './profile.js';

/**
 * Bundle kind, which is both how it is written and how far it is trusted. `matter`, `mqtt`,
 * `modbus` and `infrared` are drivers one of the platform's broker mappings runs: no profile and
 * no code, so as far trusted as a profile. A `modbus` driver names its template, which the
 * mapping reads; `infrared` is the platform's own remote, whose buttons come with the device.
 *
 * `serial` and `bluetooth` are code drivers, trusted as code is: a `serial` one says how its port
 * is spoken unless the owner says otherwise, and a `bluetooth` one runs on the platform's
 * `bluetooth` transport, its devices the addresses the house hears.
 */
export const BUNDLE_KINDS = [
  'declarative',
  'code',
  'matter',
  'mqtt',
  'modbus',
  'infrared',
  'serial',
  'bluetooth',
] as const;

/** The transport each kind the platform's mappings run is reached on. */
const MAPPED_KINDS: Readonly<Record<string, string>> = {
  matter: MATTER_TRANSPORT,
  mqtt: MQTT_HOUSE_TRANSPORT,
  modbus: MODBUS_TRANSPORT,
  infrared: INFRARED_TRANSPORT,
};

/** The transport a code kind is bound to, for the kinds that are. */
const BOUND_CODE_KINDS: Readonly<Record<string, string>> = { bluetooth: BLUETOOTH_TRANSPORT };

/** Bundle kind, which is both how it is written and how far it is trusted. */
export type BundleKind = (typeof BUNDLE_KINDS)[number];

/** Identifies a vendor, and names its directory: `shelly`, `bambulab`. */
export const VENDOR_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;

/** Validates a vendor id. */
export const vendorIdSchema = z.string().regex(VENDOR_ID_PATTERN, 'Must be a vendor id');

/** Identifies a driver within its vendor, and names its directory: `dimmer-pm`, `3em`. */
export const DRIVER_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;

/** Validates a driver id. */
export const driverIdSchema = z.string().regex(DRIVER_ID_PATTERN, 'Must be a driver id');

/**
 * Validates an integration kind: `shelly/gen2`, `bambulab/printer`.
 *
 * Vendor-qualified, so two vendors may each have a `gen2` and an instance row names one of
 * them without ambiguity. Not an instance of one: an instance gets its own id. The pattern is
 * the contracts package's, because the API checks the same string at its boundary.
 */
export const integrationKindSchema = z
  .string()
  .regex(INTEGRATION_KIND_PATTERN, 'Must be an integration kind, as vendor/driver');

/** A path inside the bundle, as a manifest names its files. */
export const bundlePathSchema = z.string().min(1).max(256);

/** How many models one driver may list. A longer list is a catalogue, not a dropdown. */
const MAXIMUM_MODELS = 64;

/** A model's label, as a driver lists it. */
const modelNameSchema = z.string().min(1).max(64);

/** What a device calls its own model: `S3SW-001P16EU`, `diy_plug`, `H6199`. */
const modelCodeSchema = z.string().min(1).max(64);

/**
 * The contents of `manifest.json`: what a vendor says about itself.
 *
 * Nothing here is about how a device is reached. Which transports the vendor speaks is
 * derived from its drivers when the bundle is loaded rather than declared, because a declared
 * `hasMqtt` is a second statement of a fact the drivers already make, and one that can be wrong.
 */
export const vendorManifestSchema = z.strictObject({
  /** How a catalogue groups bundles by company. Also the directory's name. */
  id: vendorIdSchema,

  /** The bundle's version. The vendor directory is what a catalogue publishes and versions. */
  version: z.string().regex(SEMVER_PATTERN, 'Must be a semantic version'),

  /**
   * The runtime versions this bundle works with, as a semver range.
   *
   * A bundle outlives the runtime it was written for. Without a declared range, a profile
   * written against an older schema is loaded against a newer one and fails somewhere further
   * in, with a message about a field rather than about a version.
   */
  sdk: z.string().min(1).max(64),

  name: z.string().min(1).max(128),
  description: z.string().max(512).optional(),
  url: z.url().optional(),

  /** A hex colour the interface tints the vendor's mark with, and its monogram when there is no logo. */
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Must be a hex colour like #3B9DFF')
    .optional(),

  /**
   * The logo: a path relative to the bundle, an SVG or a PNG, either bare or with the room the
   * interface should leave around it. Both forms read as the second, so nothing downstream
   * has to ask which one was written.
   */
  logo: z
    .union([
      bundlePathSchema,
      z.strictObject({
        path: bundlePathSchema,

        /**
         * Room around the mark, in pixels, on top of the small margin every logo gets. For a
         * mark drawn to the edge of its file.
         */
        padding: z.int().min(0).max(16).default(0),
      }),
    ])
    .transform((logo) => (typeof logo === 'string' ? { path: logo, padding: 0 } : logo))
    .optional(),

  /** Whether the devices stop working when the internet does. Shown as a warning on the card. */
  internetRequired: z.boolean().default(false),

  /**
   * What makes two of the vendor's devices one device reached two ways - over its own transport
   * and through the Matter broker, say: `["mac"]`, or `["mac", "serial"]` for both to agree.
   * The house then offers to link them. Absent, it never does.
   */
  twins: z.array(z.enum(TWIN_FACTS)).min(1).max(TWIN_FACTS.length).optional(),

  /**
   * Which way into a linked device is read first, by connection id, best first - `["matter",
   * "bluetooth", "cloud"]`: the way whose connection comes earliest is preferred when twins are
   * linked, and the owner may pick another. Absent, the device the house had first is.
   */
  twinsPrefer: z.array(connectionIdSchema).min(1).max(8).optional(),

  /**
   * The containers the vendor's devices depend on - zigbee2mqtt for Zigbee - which the
   * platform downloads and runs once the vendor is set up (`containers.ts`).
   */
  containers: containerDependenciesSchema,

  /**
   * The packages and services the vendor's devices need, in the grammar a package's
   * manifest names its own with (PACKAGES.md 7) - `{ "services": ["mqtt-broker"] }` for a vendor
   * that talks through the house's broker, which the platform runs and is always met. Until what
   * it needs runs, the vendor waits: its devices are not added and its instances are not started,
   * and its page says which package it waits for.
   */
  requires: packageRequiresSchema,

  /**
   * Digest of the bundle's contents, stamped by the catalogue at publication.
   *
   * Not written by the author, and absent on a bundle nobody has published. It is the local
   * half of the approval: what lets `hub` tell that the code it is about to load is the code
   * that was reviewed.
   */
  integrity: z
    .string()
    .regex(/^sha256-[A-Za-z0-9+/]+=*$/, 'Must be a sha256 subresource integrity digest')
    .optional(),

  /** Signature over {@link vendorManifestSchema.integrity}, stamped by the catalogue. */
  signature: z.string().min(1).max(2048).optional(),
});

/** The contents of `manifest.json`. */
export type VendorManifest = z.output<typeof vendorManifestSchema>;

/** What a driver manifest and a resolved manifest say alike: how a driver is written and loaded. */
const driverShape = {
  /** Which transport carries it, and how a catalogue groups it by connection. */
  transport: transportIdSchema,

  /**
   * The models this driver drives, as the labels on their boxes, in the order the owner is
   * offered them. An owner adding a device picks one, and the pick is kept on the instance so
   * the interface can say `X1C` rather than the driver's name. Empty means the driver's own
   * name is the one model.
   */
  models: z
    .array(modelNameSchema)
    .max(MAXIMUM_MODELS)
    .default([])
    .refine((models) => new Set(models).size === models.length, {
      message: 'A model may be listed once',
    }),

  /**
   * What the hardware calls each model, mapped onto the label the owner picks.
   *
   * Discovery reads a code off a device - `S3SW-001P16EU` from a Shelly, `diy_plug` from a
   * Sonoff - and this is how it knows which driver, and which of its models, that is. A code
   * mapped onto several models names a family whose exact model the hardware does not say: the
   * driver is certain, and the owner picks among those. Every model named must be listed.
   */
  modelCodes: z
    .record(
      modelCodeSchema,
      z.union([modelNameSchema, z.array(modelNameSchema).min(1).max(MAXIMUM_MODELS)]),
    )
    .optional(),

  /**
   * What a device's answer to its connection's probe must say for this driver to take it - a
   * relay or a cover profile of one model, told by the same answer (`profile`, `mode`). Needed
   * only when drivers share a model code. A device whose code no driver maps goes to a driver
   * whose conditions hold, or to its connection's only driver.
   */
  match: z.array(claimConditionSchema).max(8).default([]),

  /**
   * The series each model belongs to, as the vendor sells them - Bambu Lab's
   * `A series`, `X series` - for a vendor whose drivers follow what the hardware needs rather than
   * how the owner knows it: an X1C and an X2D are both the X series, and run by two drivers. The
   * form groups the models by it, across the vendor's drivers. Every model named must be listed.
   */
  modelSeries: z.record(modelNameSchema, z.string().min(1).max(64)).optional(),

  kind: z.enum(BUNDLE_KINDS),

  /**
   * The catalogue icon a device of this driver starts with. The owner picks another per
   * device; this is only what the form starts from, and it may be absent.
   */
  defaultIcon: iconIdSchema.optional(),

  /**
   * The port the device serves its own web page on, when it has one: `80` for a Shelly. Only a
   * driver that names one gets the "open web page" link on its devices, so a device that answers
   * on an API port with nothing to look at never sends the owner to a blank tab.
   */
  webPagePort: z.int().min(1).max(65_535).optional(),

  /** Where the page is on that port, when it is not the root: `/web` for Plex. */
  webPagePath: z
    .string()
    .regex(/^\/[^\s]*$/, 'Must be a path starting with /')
    .max(256)
    .optional(),

  /** Path to the profile, relative to the driver. Declarative drivers only. */
  profile: bundlePathSchema.optional(),

  /** Path to the entry point, relative to the driver. Code drivers only. */
  entry: bundlePathSchema.optional(),

  /** Path to the Modbus template, relative to the driver. Modbus drivers only. */
  template: bundlePathSchema.optional(),

  /**
   * How the port is spoken unless the owner says otherwise: `{ "baudRate": 2400 }`, 8N1 and no
   * flow control unless said. Serial drivers only, and required of them: the device dialog
   * preselects it beside the port.
   */
  serial: serialLineSchema.optional(),

  /**
   * That the device is an IR blaster the Infrared broker sends remotes' codes through, as a
   * declarative profile says it. Code drivers only: a declarative one says it in its profile.
   */
  infrared: infraredProfileSchema.optional(),

  /**
   * That the device can be a Bluetooth proxy: the scan modes it runs, as a declarative profile
   * says it. Code drivers only: a declarative one says it in its profile.
   */
  bluetoothProxy: bluetoothProxyProfileSchema.optional(),

  /**
   * Path to `options.json`, relative to the driver: what the device's options are, beside what
   * its connection asks. Absent for a driver with none.
   */
  options: bundlePathSchema.optional(),
};

/** The part of either manifest that says how a driver is written and which file holds it. */
type KindFiles = {
  readonly kind: BundleKind;
  readonly transport: string;
  readonly profile?: string | undefined;
  readonly entry?: string | undefined;
  readonly template?: string | undefined;
  readonly serial?: object | undefined;
  readonly infrared?: object | undefined;
  readonly bluetoothProxy?: object | undefined;
};

/**
 * Refuses a driver that names the file of the other kind, or not the file of its own.
 *
 * @param manifest - Either manifest, once its shape has been checked.
 * @param ctx - Where to record what is wrong.
 */
function checkKindFiles(manifest: KindFiles, ctx: z.RefinementCtx): void {
  const mapped = MAPPED_KINDS[manifest.kind];

  if (manifest.kind === 'modbus' && manifest.template === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['template'],
      message: 'A modbus driver must name its template',
    });
  }

  if (manifest.kind !== 'modbus' && manifest.template !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['template'],
      message: `A ${manifest.kind} driver must not name a template`,
    });
  }

  if (manifest.kind === 'serial' && manifest.serial === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['serial'],
      message: 'A serial driver must say how its port is spoken: { "baudRate": … }',
    });
  }

  if (manifest.kind !== 'serial' && manifest.serial !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['serial'],
      message: `A ${manifest.kind} driver has no port to speak`,
    });
  }

  for (const role of ['infrared', 'bluetoothProxy'] as const) {
    if (manifest.kind !== 'code' && manifest[role] !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: [role],
        message:
          manifest.kind === 'declarative'
            ? `A declarative driver says ${role} in its profile`
            : `A ${manifest.kind} driver cannot say ${role}`,
      });
    }
  }

  const bound = BOUND_CODE_KINDS[manifest.kind];

  if (bound !== undefined && manifest.transport !== bound) {
    ctx.addIssue({
      code: 'custom',
      path: ['transport'],
      message: `A ${manifest.kind} driver runs on the ${bound} transport`,
    });
  }

  if (mapped !== undefined) {
    // The platform's mapping is the driver: there is nothing for a file to say, and it reads only
    // what its broker's transport hands it.
    for (const named of ['profile', 'entry'] as const) {
      if (manifest[named] !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [named],
          message: `A ${manifest.kind} driver must not name an ${named}`,
        });
      }
    }

    if (manifest.transport !== mapped) {
      ctx.addIssue({
        code: 'custom',
        path: ['transport'],
        message: `A ${manifest.kind} driver runs on the ${mapped} transport`,
      });
    }

    return;
  }

  const expected = manifest.kind === 'declarative' ? 'profile' : 'entry';
  const forbidden = manifest.kind === 'declarative' ? 'entry' : 'profile';

  if (manifest[expected] === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: [expected],
      message: `A ${manifest.kind} driver must name its ${expected}`,
    });
  }

  if (manifest[forbidden] !== undefined) {
    // The two are different trust levels. A driver claiming both would have to be treated as
    // the stricter one, which is a decision better refused than guessed at load time.
    ctx.addIssue({
      code: 'custom',
      path: [forbidden],
      message: `A ${manifest.kind} driver must not name an ${forbidden}`,
    });
  }
}

/** The part of either manifest that says which models a driver lists and what they are called. */
type ModelFiles = {
  readonly models: readonly string[];
  readonly modelCodes?: Readonly<Record<string, string | readonly string[]>> | undefined;
  readonly modelSeries?: Readonly<Record<string, string>> | undefined;
};

/**
 * Refuses a code that names a model the driver does not list.
 *
 * Discovery would otherwise propose a model the form then refuses, on a device already half
 * added. A driver that lists no model has none to map a code onto, so it may not map any.
 *
 * @param manifest - Either manifest, once its shape has been checked.
 * @param ctx - Where to record what is wrong.
 */
function checkModelCodes(manifest: ModelFiles, ctx: z.RefinementCtx): void {
  for (const [code, named] of Object.entries(manifest.modelCodes ?? {})) {
    for (const model of typeof named === 'string' ? [named] : named) {
      if (!manifest.models.includes(model)) {
        ctx.addIssue({
          code: 'custom',
          path: ['modelCodes', code],
          message: `${code} names ${model}, which the driver does not list in models`,
        });
      }
    }
  }
}

/**
 * Refuses a series given to a model the driver does not list: the form would group a model it
 * never offers.
 *
 * @param manifest - Either manifest, once its shape has been checked.
 * @param ctx - Where to record what is wrong.
 */
function checkModelSeries(manifest: ModelFiles, ctx: z.RefinementCtx): void {
  for (const model of Object.keys(manifest.modelSeries ?? {})) {
    if (!manifest.models.includes(model)) {
      ctx.addIssue({
        code: 'custom',
        path: ['modelSeries', model],
        message: `${model} is given a series, but the driver does not list it in models`,
      });
    }
  }
}

/**
 * The contents of `driver.json`: one profile or entry point, and the models it drives.
 *
 * Strict, and without the vendor's fields on purpose: a driver that repeated the vendor's name
 * or description would be a second copy to keep in step, which is what the layout was made to
 * end.
 */
export const driverManifestSchema = z
  .strictObject({
    /** Identifies the driver within its vendor. Also the directory's name. */
    id: driverIdSchema,

    /** What the driver is called after the vendor: `Gen2`, `Printer`, `1PM Mini Gen3`. */
    name: z.string().min(1).max(128),

    ...driverShape,
  })
  .superRefine(checkKindFiles)
  .superRefine(checkModelCodes)
  .superRefine(checkModelSeries);

/** The contents of `driver.json`. */
export type DriverManifest = z.output<typeof driverManifestSchema>;

/** Who made the devices this bundle drives, as the resolved manifest carries it. */
export const vendorSchema = z.strictObject({
  /** How a catalogue groups bundles by company. */
  id: vendorIdSchema,

  name: z.string().min(1).max(128),
  url: z.url().optional(),
});

/** Who made the devices this bundle drives. */
export type Vendor = z.output<typeof vendorSchema>;

/**
 * A driver as the runtime reads it: its own manifest joined with its vendor's.
 *
 * This is what every other part of the runtime and `hub` is written against, and what a test
 * builds by hand when it wants an integration without a directory. It is never read from a
 * file; {@link resolveManifest} composes it.
 */
export const bundleManifestSchema = z
  .strictObject({
    /** The driver this bundle provides, vendor-qualified. An instance of it gets its own id. */
    id: integrationKindSchema,

    version: z.string().regex(SEMVER_PATTERN, 'Must be a semantic version'),
    sdk: z.string().min(1).max(64),

    /** The vendor's name and the driver's, together: `Shelly Gen2`. */
    name: z.string().min(1).max(256),
    description: z.string().max(512).optional(),
    vendor: vendorSchema,

    ...driverShape,
  })
  .superRefine(checkKindFiles)
  .superRefine(checkModelCodes)
  .superRefine(checkModelSeries);

/** A driver as the runtime reads it. */
export type BundleManifest = z.output<typeof bundleManifestSchema>;

/**
 * Joins a driver's manifest with its vendor's into what the runtime reads.
 *
 * The one place the two files meet. The kind is `vendor/driver`, the name is both names, and
 * everything about distribution - version, runtime range, description, the vendor's identity -
 * comes from the vendor while everything about loading comes from the driver.
 *
 * @param vendor - The vendor's manifest.
 * @param driver - One of its drivers' manifests.
 * @returns The resolved manifest, as {@link bundleManifestSchema} accepts it.
 * @throws {Error} When the driver names another vendor's transport.
 */
export function resolveManifest(vendor: VendorManifest, driver: DriverManifest): BundleManifest {
  const slash = driver.transport.indexOf('/');

  if (slash !== -1 && driver.transport.slice(0, slash) !== vendor.id) {
    // Vendors load in no particular order, so a driver leaning on another vendor's transport
    // would bind or not by luck. The platform's transports are unqualified and always there.
    throw new Error(
      `${vendor.id}/${driver.id} names ${driver.transport}, which belongs to another vendor; a driver uses the platform's transports or its own vendor's`,
    );
  }

  return {
    id: `${vendor.id}/${driver.id}`,
    version: vendor.version,
    sdk: vendor.sdk,
    name: `${vendor.name} ${driver.name}`,
    ...(vendor.description === undefined ? {} : { description: vendor.description }),
    vendor: {
      id: vendor.id,
      name: vendor.name,
      ...(vendor.url === undefined ? {} : { url: vendor.url }),
    },
    transport: driver.transport,
    models: driver.models,
    ...(driver.modelCodes === undefined ? {} : { modelCodes: driver.modelCodes }),
    match: driver.match,
    ...(driver.modelSeries === undefined ? {} : { modelSeries: driver.modelSeries }),
    kind: driver.kind,
    ...(driver.defaultIcon === undefined ? {} : { defaultIcon: driver.defaultIcon }),
    ...(driver.webPagePort === undefined ? {} : { webPagePort: driver.webPagePort }),
    ...(driver.webPagePath === undefined ? {} : { webPagePath: driver.webPagePath }),
    ...(driver.profile === undefined ? {} : { profile: driver.profile }),
    ...(driver.entry === undefined ? {} : { entry: driver.entry }),
    ...(driver.template === undefined ? {} : { template: driver.template }),
    ...(driver.serial === undefined ? {} : { serial: driver.serial }),
    ...(driver.infrared === undefined ? {} : { infrared: driver.infrared }),
    ...(driver.bluetoothProxy === undefined ? {} : { bluetoothProxy: driver.bluetoothProxy }),
    ...(driver.options === undefined ? {} : { options: driver.options }),
  };
}

/** A scalar a file states once for every device: a constant beside its fields. */
const constantsSchema = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
  .default({});

/**
 * A driver's `options.json`: what the owner may set on one device of the driver, beside what
 * its connection asked, and how often it is polled when it is (ROOT PLAN_INTEGRATIONS_V2.md §5.4).
 */
export const optionsFileSchema = z.strictObject({
  constants: constantsSchema,
  fields: z.array(declaredFieldSchema).max(32).default([]),
  polling: setupPollingSchema.optional(),
});

/** A driver's `options.json`. */
export type OptionsFile = z.output<typeof optionsFileSchema>;

/**
 * `settings.json`: what every device of the vendor shares and is not a credential - a region, a
 * unit. Accounts and API keys are `account.json`'s (D8).
 */
export const settingsFileSchema = z.strictObject({
  constants: constantsSchema,
  fields: z.array(declaredFieldSchema).max(32).default([]),
});

/** `settings.json`. */
export type SettingsFile = z.output<typeof settingsFileSchema>;

/**
 * `cards/<id>/card.json`: a dashboard card the vendor draws, its options asked in the setup
 * grammar - a `device` field picks one of the vendor's devices (§5.11).
 */
export const cardFileSchema = z.strictObject({
  /** Also the card's folder. */
  id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/u, 'Must be a card id'),
  name: z.string().min(1).max(64),
  description: z.string().max(256).optional(),
  icon: iconIdSchema,
  sizes: z.array(z.enum(CARD_SIZES)).min(1).max(CARD_SIZES.length),
  padding: z.enum(['default', 'none']).default('default'),
  options: z.array(declaredFieldSchema).max(16).default([]),
  preview: z.strictObject({ options: jsonObjectSchema }).optional(),
  component: z.literal('./card.js'),
});

/** `cards/<id>/card.json`. */
export type CardFile = z.output<typeof cardFileSchema>;

/** The driver kinds that are the vendor's own code: an entry point, imported by the hub. */
const CODE_KINDS: readonly string[] = ['code', 'serial', 'bluetooth'];

/** What of a bundle decides whether it runs code of the vendor's own. */
export type BundleCodeFacts = {
  /** Drivers' kinds: a `code`, `serial` or `bluetooth` driver is code. */
  readonly driverKinds: readonly string[];

  /** Every module a connection names: a transport, a stream, `identify`, `adopt`, a listener. */
  readonly connectionModules: number;

  readonly hasAccountModule: boolean;
  readonly cards: number;
};

/**
 * Whether a bundle runs code of the vendor's own: a code driver (`serial` and `bluetooth` ones
 * are code too), a module a connection names, an account module, or a card (§5.12). The one answer
 * the hub, the packet manager and the API's trust check share.
 *
 * @param facts - What the bundle holds.
 * @returns True when anything in it is code.
 */
export function bundleHasCode(facts: BundleCodeFacts): boolean {
  return (
    facts.driverKinds.some((kind) => CODE_KINDS.includes(kind)) ||
    facts.connectionModules > 0 ||
    facts.hasAccountModule ||
    facts.cards > 0
  );
}
