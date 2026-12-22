/**
 * Everything a route can reach.
 *
 * Assembled once at startup and handed to each route module, rather than imported from a module
 * that holds it in a variable. A singleton would make the whole service impossible to stand up
 * twice in one process, which is exactly what the tests do.
 */
import type { BusClient } from '@nebulahome/bus';
import type { Database } from '@nebulahome/db';
import type { Geo } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import type { Authenticator } from './auth/authenticator.js';
import type { ChallengeStore } from './auth/challenges.js';
import type { ReauthStore } from './auth/reauth.js';
import type { ApiConfig } from './config.js';
import type { IdempotencyStore } from './http/idempotency.js';
import type { AuditLog } from './services/audit.js';
import type { EventFanout } from './services/events.js';
import type { FirewallEvents } from './services/firewall-events.js';
import type { FirewallGate } from './services/firewall-gate.js';
import type { FirewallLiveCache } from './services/firewall-live.js';
import type { FirewallRequestLog } from './services/firewall-requests.js';
import type { AsnIndex } from './services/firewall-rules.js';
import type { GeoipUpdater } from './services/geoip-updater.js';
import type { IconService } from './services/icons.js';
import type { LogPolicyKeeper } from './services/log-policy.js';
import type { MaintenanceMonitor } from './services/maintenance.js';
import type { MapTileService } from './services/map-tiles.js';
import type { SsoContext } from './services/sso/runtime.js';
import type { TrustedProxies } from './services/trusted-proxies.js';
import type { WsRegistry } from './services/ws-registry.js';

/** Everything a route can reach. */
export type ApiContext = {
  /** The validated environment. */
  readonly config: ApiConfig;

  /** The database. */
  readonly db: Database;

  /**
   * The bus, for commanding entities and for the live channel.
   *
   * Undefined when the broker was unreachable at startup. `api` still serves everything it can
   * read from the database in that state, because a house whose lights cannot be switched is
   * still a house whose state is worth showing (ARCHITECTURE.md 7.4).
   */
  readonly bus: BusClient | undefined;

  /** The logger. */
  readonly logger: PlatformLogger;

  /** Verifies credentials. */
  readonly authenticator: Authenticator;

  /** Pending two-factor challenges. */
  readonly challenges: ChallengeStore;

  /** Bounded in-memory owner password-confirmation grace window. */
  readonly reauth: ReauthStore;

  /** Remembered command replies, keyed by `Idempotency-Key`. */
  readonly idempotency: IdempotencyStore;

  /** The audit trail. */
  readonly audit: AuditLog;

  /** The live channel's fan-out. */
  readonly events: EventFanout;

  /** Authenticated live WebSocket connections indexed by user and session. */
  readonly wsRegistry: WsRegistry;

  /** How much the services write, and the one source being recorded. */
  readonly logPolicy: LogPolicyKeeper;

  /** The icon catalogue: the built-in set with the owner's rows laid over it. */
  readonly icons: IconService;

  /** The map around the house, on disk, and the tile server behind it. */
  readonly mapTiles: MapTileService;

  /** Countries and networks of addresses, from the location data on disk (HANDOFF_FIREWALL.md §7). */
  readonly geo: Geo;

  /** Downloads that location data on its schedule and when asked. */
  readonly geoip: GeoipUpdater;

  /** The firewall's last five minutes and the last word from `netwatch`. */
  readonly firewall: FirewallLiveCache;

  /** The firewall's record of the calls to the API. */
  readonly firewallLog: FirewallRequestLog;

  /** What the firewall did or noticed: failed sign-ins, addresses slowed down, rules changed. */
  readonly firewallEvents: FirewallEvents;

  /** The firewall at the API's door: blocks and the country rule, decided for every call. */
  readonly firewallGate: FirewallGate;

  /** The networks of the location data, by AS number, for the rules naming one. */
  readonly asns: AsnIndex;

  /** The proxies and tunnels trusted to say who is really connecting. */
  readonly proxies: TrustedProxies;

  /** The signing key for access tokens. */
  readonly jwtSecret: Uint8Array;

  /** The key TOTP secrets are encrypted with. */
  readonly totpKey: Buffer;

  /** The key integration secrets are sealed with before they reach the registry. */
  readonly secretsKey: Buffer;

  /** Whether the installation is being restored, and what the last restore changed. */
  readonly maintenance: MaintenanceMonitor;

  /** Single sign-on protocol clients, flow store, rate limiter, and background runners. */
  readonly sso: SsoContext;

  /** The clock, injectable so tests can control expiry. */
  readonly now: () => Date;
};
