/**
 * Assembly helper for runtime SSO protocol clients, flow store, rate limiter, and background jobs.
 *
 * Keeps `main.ts`, `testing/hub-harness.ts`, and `server.test.ts` consistent without duplicating
 * construction wiring. Callers explicitly invoke `start()` on background monitors in production;
 * tests leave them stopped so no unreferenced timers run during unit test suites.
 */
/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import type { ApiContext } from '../../context.js';

import { LdapClientService, UnknownUsernameLimiter } from './ldap.js';
import { OidcClientService, OidcFlowStore } from './oidc.js';
import {
  SsoDirectorySync,
  SsoHealthMonitor,
  SsoOidcCheck,
  type SsoDirectorySyncOptions,
} from './sync.js';

/** Runtime SSO services attached to {@link ApiContext}. */
export type SsoContext = {
  /** Bounded in-memory store for two-phase, single-use OIDC flows. */
  readonly flows: OidcFlowStore;

  /** Hardened OpenID Connect protocol client. */
  readonly oidc: OidcClientService;

  /** Hardened LDAP protocol client. */
  readonly ldap: LdapClientService;

  /** Bounded sliding-window rate limiter for failed logins against unknown usernames. */
  readonly unknownUsers: UnknownUsernameLimiter;

  /** Periodic provider reachability probe and 5-minute outage enforcer. */
  readonly health: SsoHealthMonitor;

  /** Periodic LDAP directory sync runner. */
  readonly sync: SsoDirectorySync;

  /** Periodic OIDC refresh-token liveness checker. */
  readonly oidcCheck: SsoOidcCheck;
};

/** Collaborators required to construct {@link SsoContext}. */
export type CreateSsoContextOptions = Pick<
  SsoDirectorySyncOptions,
  | 'db'
  | 'bus'
  | 'config'
  | 'logger'
  | 'authenticator'
  | 'reauth'
  | 'wsRegistry'
  | 'audit'
  | 'secretsKey'
  | 'now'
> & {
  /** Optional custom OIDC client service (for deterministic testing). */
  readonly oidc?: OidcClientService;

  /** Optional custom LDAP client service (for deterministic testing). */
  readonly ldap?: LdapClientService;

  /** Optional custom flow store (defaults to a fresh bounded store). */
  readonly flows?: OidcFlowStore;

  /** Optional custom unknown-username limiter (defaults to a fresh bounded limiter). */
  readonly unknownUsers?: UnknownUsernameLimiter;
};

/**
 * Constructs the full SSO runtime bundle without starting any background timers.
 *
 * @param options - Shared API collaborators and optional test overrides.
 * @returns Initialized {@link SsoContext}.
 */
export function createSsoContext(options: CreateSsoContextOptions): SsoContext {
  /**
   * Adapts the injectable wall clock to epoch milliseconds for in-memory stores.
   *
   * @returns Current timestamp in epoch milliseconds.
   */
  const nowMs = (): number => options.now().getTime();

  const flows = options.flows ?? new OidcFlowStore({ now: nowMs });
  const oidc = options.oidc ?? new OidcClientService({ flowStore: flows, now: nowMs });
  const ldap = options.ldap ?? new LdapClientService({ now: nowMs });
  const unknownUsers = options.unknownUsers ?? new UnknownUsernameLimiter({ now: nowMs });
  const health = new SsoHealthMonitor({
    db: options.db,
    authenticator: options.authenticator,
    reauth: options.reauth,
    wsRegistry: options.wsRegistry,
    audit: options.audit,
    logger: options.logger,
    secretsKey: options.secretsKey,
    now: options.now,
    oidc,
    ldap,
  });
  const sync = new SsoDirectorySync({
    db: options.db,
    bus: options.bus,
    config: options.config,
    logger: options.logger,
    authenticator: options.authenticator,
    reauth: options.reauth,
    wsRegistry: options.wsRegistry,
    audit: options.audit,
    secretsKey: options.secretsKey,
    now: options.now,
    ldap,
  });
  const oidcCheck = new SsoOidcCheck({
    db: options.db,
    authenticator: options.authenticator,
    reauth: options.reauth,
    wsRegistry: options.wsRegistry,
    audit: options.audit,
    logger: options.logger,
    secretsKey: options.secretsKey,
    now: options.now,
    oidc,
  });

  return { flows, oidc, ldap, unknownUsers, health, sync, oidcCheck };
}

/** Narrow type check helper ensuring {@link ApiContext} exposes the exact {@link SsoContext} shape. */
export type ApiContextWithSso = ApiContext;
