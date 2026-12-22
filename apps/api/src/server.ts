/**
 * Assembling the HTTP server.
 *
 * The order the plugins go on matters and is not arbitrary: security headers and CORS before
 * anything reads a body, the rate limiter before authentication so an unauthenticated flood is
 * cheap to refuse, and authentication as a hook rather than per route so that a new route is
 * protected by default instead of by remembering.
 *
 * `buildServer` returns the instance without listening. That is what lets a test stand the whole
 * service up, drive it through `inject`, and tear it down without a port.
 */
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

import {
  CURRENT_API_VERSION,
  INGRESS_PREFIX,
  MaintenanceError,
  PermissionError,
  VENDOR_ID_PATTERN,
} from '@nebulahome/contracts';
import { normalizeIp } from '@nebulahome/geoip';

import { readBearer } from './auth/authenticator.js';
import { findUserById } from './auth/repository.js';
import type { ApiContext } from './context.js';
import { registerTracing } from './http/context.js';
import { createErrorHandler, handleNotFound, loggedPath } from './http/errors.js';
import { RouteRegistry, type RouteEnvironment } from './http/route.js';
import { registerActivityRoutes } from './routes/activity.js';
import { registerAreaRoutes } from './routes/areas.js';
import { registerAuditRoutes } from './routes/audit.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerBackupRoutes } from './routes/backup.js';
import { registerBluetoothRoutes } from './routes/bluetooth.js';
import { registerBrokerRoutes } from './routes/brokers.js';
import { registerCalendarEventRoutes } from './routes/calendar-events.js';
import {
  CALENDAR_FEED_PATH_PREFIX,
  registerCalendarFeedRoute,
  registerCalendarFeedRoutes,
} from './routes/calendar-feeds.js';
import { registerCalendarRoutes } from './routes/calendars.js';
import { registerCameraRoutes } from './routes/cameras.js';
import { registerContainerRoutes } from './routes/containers.js';
import { registerDashboardRoutes } from './routes/dashboards.js';
import { registerDeviceRoutes } from './routes/devices.js';
import { registerDiscoveryRoutes } from './routes/discovery.js';
import { registerEntityRoutes } from './routes/entities.js';
import { registerFirewallAddressRoutes } from './routes/firewall-addresses.js';
import { registerFirewallRuleRoutes } from './routes/firewall-rules.js';
import { registerFirewallRoutes } from './routes/firewall.js';
import { registerHistoryRoutes } from './routes/history.js';
import { registerIconRoutes } from './routes/icons.js';
import { registerImageRoutes } from './routes/images.js';
import { registerInfraredRoutes } from './routes/infrared.js';
import { registerIngressRoutes, registerIngressSessionRoute } from './routes/ingress.js';
import { registerIntegrationRoutes, registerVendorFileRoutes } from './routes/integrations.js';
import { registerLinkRoutes } from './routes/links.js';
import { registerLogRoutes } from './routes/logs.js';
import { registerMapRoutes } from './routes/map.js';
import { registerMetaRoutes } from './routes/meta.js';
import { registerModbusRoutes } from './routes/modbus.js';
import { registerPackageFileRoutes, registerPackageRoutes } from './routes/packages.js';
import { registerPairingRoutes } from './routes/pairing.js';
import { registerRegistryRoutes } from './routes/registry.js';
import { registerRoleRoutes } from './routes/roles.js';
import { registerSerialRoutes } from './routes/serial.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerSetupRoutes } from './routes/setup.js';
import { registerSsoAdminRoutes } from './routes/sso-admin.js';
import { registerSsoPublicRoutes } from './routes/sso-public.js';
import { registerSystemUpdateRoutes } from './routes/system-updates.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerTagRoutes } from './routes/tags.js';
import { registerThreadRoutes } from './routes/thread.js';
import { registerUserRoutes } from './routes/users.js';
import { HOOK_PATH_PREFIX, registerHookRoute, registerWebhookRoutes } from './routes/webhooks.js';
import { registerWebSocket } from './routes/ws.js';
import { refuse } from './services/firewall-gate.js';

/** The sign-ins whose refusal the firewall counts against an address (PLAN_FIREWALL.md F4.2). */
const SIGN_IN_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/two-factor',
  '/api/v1/auth/sso/complete',
]);

/** Paths that are reachable without a credential. */
const PUBLIC_PATHS = new Set([
  '/healthz',
  '/readyz',
  '/api/versions',
  '/api/v1/openapi.json',
  '/api/v1/auth/login',
  '/api/v1/auth/two-factor',
  '/api/v1/auth/refresh',
  '/api/v1/auth/methods',
  '/api/v1/auth/sso/start',
  '/api/v1/auth/sso/callback',
  '/api/v1/auth/sso/complete',

  // The first-boot flow: the account and the house, or a restore. They refuse themselves once an
  // account exists, which is a check they have to make anyway - a credential requirement here would
  // mean needing an account in order to create the first one.
  '/api/v1/setup',
  '/api/v1/setup/towns',
  '/api/v1/backup/first-run/check',
  '/api/v1/backup/first-run/archive',
  '/api/v1/backup/first-run/restore',

  // Whether a restore is running: the screen that waits on one has nobody signed in.
  '/api/v1/system/maintenance',
]);

/**
 * Routes a session flagged with `must_change_password = true` may still call (PLAN_SSO.md D10).
 *
 * The JWT carries `mcp: true` only when minted while `must_change_password` is true, so normal
 * sessions never incur a database lookup here. Once the user updates their password, the DB check
 * immediately lifts the restriction even for the same access token.
 */
const PASSWORD_CHANGE_ALLOWED_ROUTES = new Set([
  'POST /api/v1/users/me/password',
  'GET /api/v1/auth/session',
  'POST /api/v1/auth/logout',
]);

/**
 * Paths answered while the installation is being restored: whether it still is, and whether the
 * process is alive. Everything else would read a database about to be replaced.
 */
const MAINTENANCE_PATHS = new Set(['/healthz', '/readyz', '/api/v1/system/maintenance']);

/**
 * The sockets that authenticate with their first message: a browser cannot put a header on a
 * WebSocket, and a token in the URL would end up in logs (RULES.md 16). The live channel, and each
 * camera's picture. Checked here they would be refused before the socket opened.
 */
const SOCKET_PATHS = [
  new RegExp(`^/api/${CURRENT_API_VERSION}/ws$`, 'u'),
  new RegExp(`^/api/${CURRENT_API_VERSION}/cameras/[^/]+/live$`, 'u'),
];

/**
 * The files packages and integrations serve the interface: a package's modules and logo, an
 * integration's card files, public as the interface's own files are - code rather than the house's
 * data, and imported by the browser with no way to add a header - and the logos the Community Hub
 * showed in a search, by digest, under `/catalogue/` for packages and integrations alike. Exact
 * shapes, so nothing else under `/packages/` or `/integrations/` is public by accident.
 */
const PUBLIC_FILE_PATHS = [
  new RegExp(`^/api/${CURRENT_API_VERSION}/packages/[a-z0-9][a-z0-9-]{1,63}/ui/[^/]+/.+$`, 'u'),
  new RegExp(`^/api/${CURRENT_API_VERSION}/packages/[a-z0-9][a-z0-9-]{1,63}/logo$`, 'u'),
  new RegExp(`^/api/${CURRENT_API_VERSION}/catalogue/logos/[^/]+$`, 'u'),
  new RegExp(
    `^/api/${CURRENT_API_VERSION}/integrations/vendors/${VENDOR_ID_PATTERN.source.slice(1, -1)}/ui/[^/]+/.+$`,
    'u',
  ),
];

/** A webhook's address: its id is its credential, which the route checks (`routes/webhooks.ts`). */
const HOOK_PATH = new RegExp(`^${HOOK_PATH_PREFIX}[^/]+$`, 'u');

/** A calendar share link: its token is its credential, which the route checks. */
const CALENDAR_FEED_PATH = new RegExp(`^${CALENDAR_FEED_PATH_PREFIX}[^/]+$`, 'u');

/**
 * A prepared backup's download: its one-use ticket is its credential, which the route checks
 * (`routes/backup.ts`). A browser follows a link with no way to add a header.
 */
const BACKUP_DOWNLOAD_PATH = new RegExp(
  `^/api/${CURRENT_API_VERSION}/backup/downloads/[A-Za-z0-9_-]{43}$`,
  'u',
);

/**
 * The map's tiles: let in without a credential for the first run, which their route refuses once
 * there is an account (`routes/map.ts`). One that comes with a credential is checked like any other.
 */
const MAP_TILE_PATH = new RegExp(`^/api/${CURRENT_API_VERSION}/map/tiles/`, 'u');

/**
 * The public paths that learn who is calling after the door: a refresh by its token, a socket by its first
 * message, a container's page by its cookie. The firewall's country rule is checked there, once the session is
 * known to be trusted or not.
 */
const LATE_IDENTITY_PATHS = [
  new RegExp(`^/api/${CURRENT_API_VERSION}/auth/refresh$`, 'u'),
  ...SOCKET_PATHS,
  new RegExp(`^${INGRESS_PREFIX}`, 'u'),
];

/**
 * Says whether a path may be reached without a credential.
 *
 * A set of exact paths rather than a prefix match. `/api/v1/auth/` as a prefix would have made
 * every future endpoint under it public by default, which is the wrong default for the one part
 * of the API that issues credentials.
 *
 * @param url - The request path, query string included.
 * @returns True when no credential is required.
 */
function isPublicPath(url: string): boolean {
  const path = url.split('?')[0] ?? '';

  return (
    PUBLIC_PATHS.has(path) ||
    SOCKET_PATHS.some((socket) => socket.test(path)) ||
    PUBLIC_FILE_PATHS.some((file) => file.test(path)) ||
    HOOK_PATH.test(path) ||
    CALENDAR_FEED_PATH.test(path) ||
    BACKUP_DOWNLOAD_PATH.test(path) ||
    // A container's page: its cookie is checked by the route (`routes/ingress.ts`).
    path.startsWith(INGRESS_PREFIX)
  );
}

/** How long an answer may take before its line is worth keeping. */
const SLOW_REQUEST_MS = 1000;

/**
 * How much the line of an answered request matters.
 *
 * Reading something, quickly and without a refusal, is what a page does all day - the Logs page,
 * once a second - and one line each would drown the rest. What changes something, is refused or is
 * slow is kept. A container's page asks for every file of its own through here.
 *
 * @param request - What was asked.
 * @param reply - What was answered.
 * @returns The level of its line.
 */
function requestLevel(request: FastifyRequest, reply: FastifyReply): 'debug' | 'info' {
  const isReading = request.method === 'GET' || request.method === 'HEAD';
  const isOrdinary = reply.statusCode < 400 && reply.elapsedTime < SLOW_REQUEST_MS;

  return request.url.startsWith(INGRESS_PREFIX) || (isReading && isOrdinary) ? 'debug' : 'info';
}

/**
 * Builds the server.
 *
 * @param context - Everything the routes reach.
 * @returns The instance, configured but not listening.
 */
export async function buildServer(context: ApiContext): Promise<FastifyInstance> {
  const server = Fastify({
    logger: false,
    bodyLimit: context.config.API_BODY_LIMIT_BYTES,

    // `proxy` terminates TLS and appends the caller's address to `X-Forwarded-For`; that list is read from the end
    // while each hop is trusted - `proxy` on loopback, and the proxies and tunnels the owner added - so the
    // address a rate limit, an audit entry and the firewall see is the caller's, and nobody can write their own.
    /**
     * Whether a hop is believed about who is behind it.
     *
     * @param address - The hop's address.
     * @param hop - How far from the socket.
     * @returns True to read the next address of the list.
     */
    trustProxy: (address: string, hop: number): boolean => context.proxies.trusts(address, hop),
  });

  const startedAt = context.now();
  const registry = new RouteRegistry();

  // First of all, before the rate limit reads the address: a trusted tunnel that names the caller in `Forwarded`
  // or `CF-Connecting-IP` has that address put where `request.ip` reads it.
  server.addHook(
    'onRequest',

    /**
     * Reads a trusted tunnel's word about who is calling.
     *
     * @param request - The call.
     * @param reply - Unused.
     * @param done - Lets the call go on.
     */
    (request: FastifyRequest, reply: FastifyReply, done: () => void): void => {
      context.proxies.prepare(request.raw);
      done();
    },
  );

  registerTracing(server);
  server.setErrorHandler(createErrorHandler(context.logger));
  server.setNotFoundHandler(handleNotFound);

  await server.register(helmet, {
    // The API serves JSON, never a document, so a content security policy on it protects nothing
    // and only makes the headers longer. `proxy` sets the policy for the page that calls it.
    contentSecurityPolicy: false,
  });

  await server.register(cors, {
    origin: context.config.API_CORS_ORIGINS.length === 0 ? false : context.config.API_CORS_ORIGINS,
    credentials: true,
  });

  await server.register(rateLimit, {
    max: context.config.API_RATE_LIMIT_MAX,
    timeWindow: context.config.API_RATE_LIMIT_WINDOW_MS,

    /**
     * Counts per credential where there is one, and per address otherwise.
     *
     * Counting only by address would let one signed-in client on a shared network exhaust the
     * budget for everyone behind that address, which in a home is everyone.
     *
     * @param request - The request being counted.
     * @returns The key to count under.
     */
    keyGenerator: (request: FastifyRequest): string => request.identity?.userId ?? request.ip,
  });

  await server.register(websocket);

  server.addHook(
    'onRequest',

    /**
     * Refuses everything while a restore swaps the data, but what says how it goes.
     *
     * Before the credential is checked: during a restore the sessions are about to be replaced,
     * and the answer is the same for everybody.
     *
     * @param request - The request being handled.
     * @returns Once it may go on.
     * @throws {MaintenanceError} While a restore runs.
     */
    async (request: FastifyRequest): Promise<void> => {
      if (
        context.maintenance.isRestoring &&
        !MAINTENANCE_PATHS.has(request.url.split('?')[0] ?? '')
      ) {
        const { phase, runId } = context.maintenance.state;

        throw new MaintenanceError('The installation is being restored from a backup', {
          details: { phase, runId },
        });
      }

      return Promise.resolve();
    },
  );

  server.addHook(
    'onRequest',

    /**
     * Verifies the credential on every request that needs one.
     *
     * A hook rather than a per-route check: a route added tomorrow is protected because it is a
     * route, not because somebody remembered.
     *
     * @param request - The request being handled.
     */
    async (request: FastifyRequest): Promise<void> => {
      // The firewall first (HANDOFF_FIREWALL.md §6.4): a blocked address, or a sign-in from a country the house
      // does not admit, is refused before any password or token is looked at.
      const verdict = context.firewallGate.screen(request.ip);
      if (verdict === 'blocked') refuse(request, 'rule');

      const credential = readBearer(request.headers.authorization);
      const path = request.url.split('?')[0] ?? '';

      if (isPublicPath(path) || (credential === undefined && MAP_TILE_PATH.test(path))) {
        if (verdict === 'country') {
          if (!LATE_IDENTITY_PATHS.some((late) => late.test(path))) refuse(request, 'country');
          request.firewallCountry = true;
        }
        return;
      }

      // A country not admitted with no credential at all: nothing could make it trusted.
      if (verdict === 'country' && credential === undefined) refuse(request, 'country');

      request.identity = await context.authenticator.authenticate(credential, request.ip);

      if (verdict === 'country' && !context.firewallGate.isTrusted(request.identity)) {
        refuse(request, 'country');
      }

      if (
        request.identity.credential === 'session' &&
        context.authenticator.requiresPasswordChangeCheck(request.identity) &&
        !PASSWORD_CHANGE_ALLOWED_ROUTES.has(`${request.method} ${path}`)
      ) {
        const user = await findUserById(context.db, request.identity.userId);

        if (user?.mustChangePassword === true) {
          throw new PermissionError('Password change is required', {
            details: { reason: 'must_change_password' },
          });
        }
      }
    },
  );

  server.addHook(
    'onResponse',

    /**
     * Logs one line per request, once the outcome is known.
     *
     * @param request - What was asked.
     * @param reply - What was answered.
     * @param done - Called to let the response continue.
     */
    (request: FastifyRequest, reply: FastifyReply, done: () => void): void => {
      context.logger[requestLevel(request, reply)](
        {
          traceId: request.traceId,
          method: request.method,
          path: loggedPath(request.url),
          status: reply.statusCode,
          durationMs: Math.round(reply.elapsedTime),
          userId: request.identity?.userId,
        },
        'Request handled',
      );

      // The firewall's record of the calls to the API (HANDOFF_FIREWALL.md §6.4): /api only; the files the
      // proxy serves are not calls.
      const remote = request.url.startsWith('/api/') ? normalizeIp(request.ip) : null;

      if (remote !== null) {
        const path = loggedPath(request.url);
        const bytes = Number(reply.getHeader('content-length') ?? 0);

        context.firewallLog.record({
          at: new Date(Date.now() - reply.elapsedTime),
          remote,
          method: request.method.slice(0, 10),
          path,
          status: reply.statusCode,
          bytes: Number.isFinite(bytes) ? bytes : 0,
          durationMs: Math.round(reply.elapsedTime),
          userAgent: request.headers['user-agent'] ?? null,
          username: request.firewallUsername ?? null,
        });

        if (request.firewallStopped !== undefined) {
          context.firewallEvents.record('stopped', remote, { reason: request.firewallStopped });
        } else if (reply.statusCode === 429) {
          context.firewallEvents.record('slowed_down', remote);
        } else if (reply.statusCode === 401 && SIGN_IN_PATHS.has(path)) {
          context.firewallEvents.record('sign_in_failed', remote, {
            username: request.firewallUsername ?? null,
          });
        }
      }

      done();
    },
  );

  const environment: RouteEnvironment = {
    server,
    registry,
    basePath: `/api/${CURRENT_API_VERSION}`,
  };

  registerSetupRoutes(environment, context);
  registerAuthRoutes(environment, context);
  registerSsoPublicRoutes(environment, context);
  registerSsoAdminRoutes(environment, context);
  registerEntityRoutes(environment, context);
  registerRegistryRoutes(environment, context);
  registerAreaRoutes(environment, context);
  registerDashboardRoutes(environment, context);
  registerCalendarRoutes(environment, context);
  registerCalendarEventRoutes(environment, context);
  registerCalendarFeedRoutes(environment, context);
  registerTagRoutes(environment, context);
  registerDeviceRoutes(environment, context);
  registerDiscoveryRoutes(environment, context);
  registerLinkRoutes(environment, context);
  registerBrokerRoutes(environment, context);
  registerModbusRoutes(environment, context);
  registerThreadRoutes(environment, context);
  registerBluetoothRoutes(environment, context);
  registerSerialRoutes(environment, context);
  registerInfraredRoutes(environment, context);
  registerIntegrationRoutes(environment, context);
  registerPairingRoutes(environment, context);
  registerIconRoutes(environment, context);
  registerHistoryRoutes(environment, context);
  registerActivityRoutes(environment, context);
  registerUserRoutes(environment, context);
  registerRoleRoutes(environment, context);
  registerSettingsRoutes(environment, context);
  registerAuditRoutes(environment, context);
  registerLogRoutes(environment, context);
  registerFirewallRoutes(environment, context);
  registerFirewallAddressRoutes(environment, context);
  registerFirewallRuleRoutes(environment, context);
  registerSystemRoutes(environment, context);
  registerBackupRoutes(environment, context);
  registerContainerRoutes(environment, context);
  registerSystemUpdateRoutes(environment, context);
  registerPackageRoutes(environment, context);
  registerWebhookRoutes(environment, context);
  registerIngressSessionRoute(environment);
  await registerHookRoute(server, context);
  registerCalendarFeedRoute(server, context);
  await registerIngressRoutes(server, context);
  registerPackageFileRoutes(server, context, environment.basePath);
  registerVendorFileRoutes(server, context, environment.basePath);
  registerMapRoutes(server, context, environment.basePath);
  registerCameraRoutes(server, context, environment.basePath);
  registerImageRoutes(server, context, environment.basePath);
  registerWebSocket(server, context, environment.basePath);
  registerMetaRoutes(server, context, registry, startedAt);

  return server;
}
