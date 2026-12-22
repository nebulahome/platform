/**
 * The one-time first-boot flow.
 *
 * DATABASE.md 14 states the rule this exists to keep: the first user is never seeded, because
 * shipping a default administrator password is how appliances end up on the public internet with
 * `admin`/`admin`. Instead, an installation whose `auth.users` is empty serves this flow once,
 * and stops serving it the moment it is used.
 */
import { z } from 'zod';

import { authenticatedResponseSchema } from './api-auth.js';
import {
  HOUSE_RADIUS_DEFAULT,
  houseRadiusSchema,
  latitudeSchema,
  longitudeSchema,
} from './areas.js';
import { timeZoneSchema } from './backup.js';
import { DEFAULT_LOCALE, supportedLocaleSchema } from './locale.js';
import { TEMPERATURE_UNITS, UNIT_SYSTEMS } from './sensor-classes.js';
import { tagNameSchema } from './tags.js';

/** What `GET /api/v1/setup` answers. */
export const setupStatusSchema = z.object({
  /**
   * Whether the installation still needs its first account.
   *
   * False forever after the first one exists. A client polls this once, at start-up, to decide
   * between showing a sign-in form and showing the setup form.
   */
  isRequired: z.boolean(),

  /**
   * The house language, which the sign-in screen speaks. Asked before anyone is signed in, so it
   * is the only setting served without a session.
   */
  locale: supportedLocaleSchema,
});

/** What `GET /api/v1/setup` answers. */
export type SetupStatus = z.output<typeof setupStatusSchema>;

/**
 * The house, as the first-run setup asks for it: what it is called, where it stands and how far
 * round it reaches, the time it keeps and how temperatures are shown.
 *
 * Where it stands is what the sun is worked out from - sunrise, sunset and the sun entities - and,
 * in Italy, whose holidays the calendar keeps: so the setup asks for it up front rather than
 * leaving it to be found later on the areas page.
 */
export const setupHomeSchema = z.object({
  name: tagNameSchema,
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  radius: houseRadiusSchema.default(HOUSE_RADIUS_DEFAULT),
  timeZone: timeZoneSchema,
  temperatureUnit: z.enum(TEMPERATURE_UNITS),
  unitSystem: z.enum(UNIT_SYSTEMS),
});

/** The house, as the first-run setup asks for it. */
export type SetupHome = z.output<typeof setupHomeSchema>;

/** How many towns `GET /api/v1/setup/towns` answers at most. */
export const SETUP_TOWN_LIMIT = 8;

/** What `GET /api/v1/setup/towns` accepts: words, or a position. */
export const setupTownsQuerySchema = z
  .object({
    /** The towns called so. */
    q: z.string().trim().min(2).max(80).optional(),

    /** The town the position is in, with `longitude`. */
    latitude: z.coerce.number().pipe(latitudeSchema).optional(),
    longitude: z.coerce.number().pipe(longitudeSchema).optional(),
  })
  .refine(
    ({ q, latitude, longitude }) =>
      q === undefined
        ? latitude !== undefined && longitude !== undefined
        : latitude === undefined && longitude === undefined,
    { message: 'Either words, or a position' },
  );

/** A town the first-run setup offers to place the house in. Italy's only. */
export const setupTownSchema = z.object({
  name: z.string(),

  /** Its province's two letters. */
  province: z.string(),

  /** Its region's name. */
  region: z.string(),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
});

/** A town the first-run setup offers to place the house in. */
export type SetupTown = z.output<typeof setupTownSchema>;

/** What `GET /api/v1/setup/towns` answers: the best match first, none for a position far from any. */
export const setupTownsSchema = z.object({
  items: z.array(setupTownSchema).max(SETUP_TOWN_LIMIT),
});

/** What `GET /api/v1/setup/towns` answers. */
export type SetupTowns = z.output<typeof setupTownsSchema>;

/** What `POST /api/v1/setup` accepts. */
export const setupRequestSchema = z.object({
  /** Lower case letters, digits, dot, dash and underscore. */
  username: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9._-]+$/, 'Lower case letters, digits, dot, dash and underscore only'),

  /** Optional; used for nothing but recognising the person. */
  email: z.email().max(254).optional(),

  displayName: z.string().min(1).max(128),

  /**
   * The owner's password.
   *
   * The same twelve-character floor as every other account, and no composition rules, for the
   * reason given in `api-users.ts`: length is the axis that costs an attacker anything.
   */
  password: z.string().min(12).max(1024),

  /**
   * The house language (`house.locale`): the one the first run was shown in, or the one picked
   * there. The owner follows it, like everybody after them, until they choose their own.
   */
  locale: supportedLocaleSchema.default(DEFAULT_LOCALE),
  timezone: z.string().min(1).max(64).default('UTC'),

  /**
   * The house, created in the same transaction as the owner. Absent leaves the installation
   * without one, to be added on the areas page; the interface always sends it.
   */
  home: setupHomeSchema.optional(),
});

/** What `POST /api/v1/setup` accepts. */
export type SetupRequest = z.output<typeof setupRequestSchema>;

/**
 * What `POST /api/v1/setup` answers.
 *
 * The same body a sign-in produces. Creating the account and then asking the person to type the
 * password they chose four seconds ago would be ceremony: they have just proved they know it.
 */
export const setupResponseSchema = authenticatedResponseSchema;

/** What `POST /api/v1/setup` answers. */
export type SetupResponse = z.output<typeof setupResponseSchema>;
