/**
 * The one-time first-boot flow.
 *
 * Endpoints that stop working the instant an account exists. Everything about this file is about
 * that "once" being true even when two requests arrive together: the check for an existing user
 * and the insert of the new one happen inside one transaction, behind an advisory lock, so a
 * second concurrent request waits and then finds the account it was about to create. Checking
 * first and inserting afterwards would leave a window in which an installation exposed on a
 * network gets a second owner nobody asked for.
 *
 * The same transaction writes the house the setup asks about: its name, where it stands and how far
 * it reaches, the time zone it keeps, how temperatures are shown and, in Italy, whose holidays it
 * has. The towns it is placed with are this service's own list: what leaves the machine is the map
 * around it, asked of the tile server. `core` is told once it is written, so the sun's entities
 * appear at once.
 */
import { and, eq, like, sql } from 'drizzle-orm';

import {
  ACCESS_TOKEN_TTL_SECONDS,
  ConflictError,
  authenticatedResponseSchema,
  sessionUserSchema,
  setupRequestSchema,
  setupResponseSchema,
  setupStatusSchema,
  setupTownsQuerySchema,
  setupTownsSchema,
  toTagKey,
  type SetupHome,
  type SetupResponse,
  type SetupStatus,
  type SetupTowns,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

import { hashPassword } from '../auth/password.js';
import { resolveGrants } from '../auth/permissions.js';
import { openSession, readIdentityGrants, findUserById } from '../auth/repository.js';
import { generateOpaqueToken, signAccessToken } from '../auth/tokens.js';
import { loginRateLimit } from '../config.js';
import type { ApiContext } from '../context.js';
import { definePublicRoute, type RouteEnvironment } from '../http/route.js';
import { syncHouseOnCore } from '../services/automations-core.js';
import { syncCalendarsOnCore } from '../services/calendar-core.js';
import { findTowns, suggestPlace } from '../services/calendar-places.js';
import { createPersonalCalendar } from '../services/calendar-store.js';
import { chooseFreeKey, keyPrefixOf } from '../services/keys.js';
import { BUFFER_RADIUS_METRES } from '../services/map-tile-geometry.js';
import { readHousePreferences } from '../services/settings.js';
import { isSetupRequired, requireSetupOpen, SETUP_LOCK_KEY } from '../services/setup-open.js';

/** How often one address may look for a town: a few times a second, as somebody types. */
const TOWNS_RATE_LIMIT = { max: 120, timeWindow: 60_000 };

/** The key a house gets when its name makes none. */
const HOUSE_FALLBACK_KEY = 'home';

/** A transaction on the database, as Drizzle hands it to a callback. */
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Writes the house the setup asked about, and the settings that go with it.
 *
 * An installation set up once already has no users and so cannot get here; one whose owner was
 * removed still has its users. The house may exist all the same - areas outlive accounts - and is
 * then renamed and placed rather than doubled.
 *
 * @param tx - The setup's transaction.
 * @param home - The house.
 * @param userId - The owner just created, who wrote the settings.
 */
async function writeHome(tx: Transaction, home: SetupHome, userId: string): Promise<void> {
  const { areas } = schema.registry;
  const [existing] = await tx
    .select({ id: areas.id })
    .from(areas)
    .where(eq(areas.kind, 'house'))
    .limit(1);

  if (existing === undefined) {
    const base = toTagKey(home.name) || HOUSE_FALLBACK_KEY;
    const taken = await tx
      .select({ key: areas.key })
      .from(areas)
      .where(like(areas.key, `${keyPrefixOf(base)}%`));

    await tx.insert(areas).values({
      key: chooseFreeKey(base, new Set(taken.map((row) => row.key))),
      name: home.name,
      kind: 'house',
      latitude: home.latitude,
      longitude: home.longitude,
      radius: home.radius,
    });
  } else {
    await tx
      .update(areas)
      .set({
        name: home.name,
        latitude: home.latitude,
        longitude: home.longitude,
        radius: home.radius,
      })
      .where(eq(areas.id, existing.id));
  }

  // Whose holidays the calendar keeps; where the position suggests none, its page asks.
  const place = suggestPlace(home);

  for (const [key, value] of [
    ['house.timezone', home.timeZone],
    ['units.temperature', home.temperatureUnit],
    ['units.system', home.unitSystem],
    ...(place === null
      ? []
      : ([
          ['calendar.country', place.country],
          ['calendar.region', place.region],
          ['calendar.town', place.town],
        ] as const)),
  ] as const) {
    // One statement after the other, on the one connection a transaction holds.
    // eslint-disable-next-line no-await-in-loop -- see above
    await tx
      .update(schema.system.settings)
      .set({ value, updatedBy: userId })
      .where(eq(schema.system.settings.key, key));
  }
}

/**
 * Refuses an account while a restore runs: it would be lost at the switch, with the database it is
 * written to.
 *
 * @param tx - The setup's transaction.
 * @throws {ConflictError} With `details.reason` `restoring`.
 */
async function refuseWhileRestoring(tx: Transaction): Promise<void> {
  const { backupRuns } = schema.system;
  const running = await tx
    .select({ id: backupRuns.id })
    .from(backupRuns)
    .where(and(eq(backupRuns.kind, 'restore'), eq(backupRuns.status, 'running')))
    .limit(1);

  if (running.length > 0) {
    throw new ConflictError('This installation is being restored from a backup', {
      details: { reason: 'restoring' },
    });
  }
}

/**
 * Registers the first-boot endpoints.
 *
 * @param environment - The server, the registry and the version prefix.
 * @param context - The service context.
 */
export function registerSetupRoutes(environment: RouteEnvironment, context: ApiContext): void {
  definePublicRoute(
    environment,
    {
      method: 'GET',
      url: '/setup',
      summary: 'Whether this installation still needs its first account',
      tag: 'Setup',
      response: setupStatusSchema,
    },

    /**
     * Reports whether the setup flow is still open.
     *
     * @returns Whether an account still has to be created.
     */
    async (): Promise<SetupStatus> =>
      setupStatusSchema.parse({
        isRequired: await isSetupRequired(context.db),
        locale: (await readHousePreferences(context.db)).houseLocale,
      }),
  );

  definePublicRoute(
    environment,
    {
      method: 'GET',
      url: '/setup/towns',
      summary: 'Towns to place the house in: by name, or the one a position is in',
      tag: 'Setup',
      query: setupTownsQuerySchema,
      response: setupTownsSchema,
      rateLimit: TOWNS_RATE_LIMIT,
    },

    /**
     * Looks for towns, while there is no account.
     *
     * @param route - What was typed, or the position.
     * @returns The towns, best match first; none outside Italy.
     */
    async (route): Promise<SetupTowns> => {
      await requireSetupOpen(context.db);

      return { items: findTowns(route.query) };
    },
  );

  definePublicRoute(
    environment,
    {
      method: 'POST',
      url: '/setup',
      summary: 'Create the initial owner account',
      tag: 'Setup',
      body: setupRequestSchema,
      response: setupResponseSchema,
      successStatus: 201,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Creates the first owner, and the house when the setup asked about it, and signs them in.
     *
     * @param route - The parsed body and the raw request.
     * @returns The tokens and the new account.
     * @throws {ConflictError} When an account already exists. This is the endpoint closing
     * behind itself, and it is deliberately the same answer whether the account was made a
     * second ago by a racing request or a year ago by the owner. Or while a restore runs.
     */
    async (route): Promise<SetupResponse> => {
      // Asked before the password is hashed, which costs: the check that counts is below.
      await requireSetupOpen(context.db);

      const now = context.now();
      const passwordHash = await hashPassword(route.body.password);

      const created = await context.db.transaction(async (tx) => {
        // Serialises every concurrent setup attempt on this database. Taken before the check, so
        // the check and the insert cannot be interleaved by another transaction.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${SETUP_LOCK_KEY})`);

        await requireSetupOpen(tx);
        await refuseWhileRestoring(tx);

        const roles = await tx
          .select({ id: schema.auth.roles.id })
          .from(schema.auth.roles)
          .where(eq(schema.auth.roles.key, 'owner'))
          .limit(1);

        const role = roles[0];

        if (role === undefined) {
          throw new ConflictError('The owner role is missing; run `pnpm db:migrate`');
        }

        const [user] = await tx
          .insert(schema.auth.users)
          .values({
            username: route.body.username,
            email: route.body.email ?? null,
            displayName: route.body.displayName,
            passwordHash,
            roleId: role.id,

            // The owner follows the house language, like everybody after them, until they choose.
            locale: null,
            timezone: route.body.timezone,

            // False, unlike every other account this API creates. Nobody handed this password
            // to them - they chose it thirty seconds ago.
            mustChangePassword: false,

            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: schema.auth.users.id });

        if (user === undefined) {
          throw new ConflictError('The account could not be created');
        }

        // The language the first run was read in becomes the house's, so the sign-in screen
        // and everyone added later speak it too.
        await tx
          .update(schema.system.settings)
          .set({ value: route.body.locale, updatedBy: user.id })
          .where(eq(schema.system.settings.key, 'house.locale'));

        if (route.body.home !== undefined) {
          await writeHome(tx, route.body.home, user.id);
        }

        // The owner's own calendar, and House and Waste to edit, like every account after them.
        await createPersonalCalendar(tx, {
          id: user.id,
          username: route.body.username,
          displayName: route.body.displayName,
          roleKey: 'owner',
        });

        return user.id;
      });

      await syncCalendarsOnCore({
        bus: context.bus,
        traceId: route.request.traceId,
        timeoutMs: context.config.API_BUS_TIMEOUT_MS,
        logger: context.logger,
      });

      if (route.body.home !== undefined) {
        // Best effort, as every house change is: a `core` that does not answer reads the house
        // when it next starts.
        await syncHouseOnCore({
          bus: context.bus,
          traceId: route.request.traceId,
          timeoutMs: context.config.API_BUS_TIMEOUT_MS,
          logger: context.logger,
        });

        // The map around the house, for the days without internet; not waited for. Without internet
        // today there is none, and the areas page fetches it when the house is next saved.
        const { latitude, longitude } = route.body.home;

        void context.mapTiles
          .prefetch(latitude, longitude, BUFFER_RADIUS_METRES)
          .catch((error: unknown) => {
            context.logger.warn({ err: error }, 'The map around the house could not be fetched');
          });
      }

      const user = await findUserById(context.db, created);

      if (user === undefined) {
        throw new ConflictError('The account could not be created');
      }

      const refresh = generateOpaqueToken();
      const [permissions, session] = await Promise.all([
        readIdentityGrants(context.db, user, (roleGrants, userGrants) =>
          resolveGrants(roleGrants, userGrants, now),
        ),
        openSession(context.db, {
          userId: user.id,
          ipAddress: route.request.ip,
          userAgent: route.request.headers['user-agent'] ?? null,
          refreshDigest: refresh.digest,
          now,
        }),
      ]);

      const accessToken = await signAccessToken(
        {
          userId: user.id,
          sessionId: session.sessionId,
          username: user.username,
          role: user.roleKey,
          permissions,
        },
        context.jwtSecret,
        context.now,
      );

      await context.audit.record({
        action: 'setup.complete',
        resourceType: 'user',
        resourceId: user.id,
        result: 'success',
        actorLabel: user.username,
        ipAddress: route.request.ip,
        userAgent: route.request.headers['user-agent'] ?? null,
        traceId: route.request.traceId,
      });

      context.logger.warn(
        { userId: user.id, username: user.username },
        'Initial owner account created; the setup endpoint is now closed',
      );

      void route.reply.status(201);

      return authenticatedResponseSchema.parse({
        tokens: {
          accessToken,
          tokenType: 'Bearer',
          expiresIn: ACCESS_TOKEN_TTL_SECONDS,
          refreshToken: refresh.secret,
        },
        user: sessionUserSchema.parse({
          // Nobody has a picture four seconds after their account was created.
          avatarUrl: null,
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          role: user.roleKey,
          permissions,
          locale: null,
          houseLocale: route.body.locale,
          ...(route.body.home === undefined
            ? {}
            : {
                houseUnits: {
                  temperature: route.body.home.temperatureUnit,
                  system: route.body.home.unitSystem,
                },
              }),
          timezone: user.timezone,
          isTwoFactorEnabled: false,
          mustChangePassword: false,
        }),
      });
    },
  );
}
