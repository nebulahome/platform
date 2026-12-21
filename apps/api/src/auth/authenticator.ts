/**
 * Turning an `Authorization` header into an identity.
 *
 * Two credentials arrive on the same header and are told apart by their shape: a personal access
 * token starts with a known prefix, everything else is treated as a JWT. That is deliberate -
 * asking the client to declare which kind it is sending would let a caller choose the cheaper
 * verification path for a credential of the other kind.
 *
 * A session token is verified with arithmetic and no database. A personal access token needs the
 * database, because its whole purpose is to be revocable and to be narrowed by its owner's
 * current permissions.
 */
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AuthenticationError,
  PERSONAL_ACCESS_TOKEN_PREFIX,
  parsePermission,
  type GrantedPermission,
  type Identity,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';

import { intersectGrants, resolveGrants } from './permissions.js';
import {
  findAccessToken,
  findUserById,
  readAccessTokenGrants,
  readIdentityGrants,
  touchAccessToken,
} from './repository.js';
import { hashOpaqueToken, verifySessionToken } from './tokens.js';

/** How often a personal access token's last use is written at most, in milliseconds. */
const TOUCH_EVERY_MS = 60_000;

/** Lifetime of an access token in milliseconds, after which per-user cutoffs can be pruned. */
const ACCESS_TOKEN_TTL_MS = ACCESS_TOKEN_TTL_SECONDS * 1_000;

/** Stored per-user JWT cutoff plus sessions opened during the same second after revocation. */
type UserTokenCutoff = {
  /** Epoch milliseconds before which access tokens are refused. */
  readonly cutoffMs: number;

  /** Session ids newly opened at or after `cutoffMs` whose integer-second `iat` precedes it. */
  readonly allowedSessionIds: Set<string>;
};

/** Safety cap on remembered per-user revocation timestamps. */
const MAX_USER_CUTOFFS = 10_000;

/** Safety cap on remembered per-session revocation timestamps. */
const MAX_REVOKED_SESSIONS = 10_000;

/** What the authenticator needs to do its work. */
export type AuthenticatorOptions = {
  /** The database, for personal access tokens. */
  readonly db: Database;

  /** The access-token signing key. */
  readonly secret: Uint8Array;

  /** The clock, injectable for tests. */
  readonly now?: () => Date;
};

/**
 * Reads the bearer credential out of a request's headers.
 *
 * @param header - The raw `Authorization` value.
 * @returns The credential, or undefined when the header is absent or not a bearer.
 */
export function readBearer(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;

  if (typeof value !== 'string') {
    return undefined;
  }

  const match = /^Bearer[ ]+(?<token>\S+)$/.exec(value);

  return match?.groups?.['token'];
}

/** Verifies credentials and produces identities. */
export class Authenticator {
  /** The database. */
  readonly #db: Database;

  /** The access-token signing key. */
  readonly #secret: Uint8Array;

  /** The clock. */
  readonly #now: () => Date;

  /**
   * Access tokens issued before this moment are refused: set by a restore, after which the
   * users and their sessions are the archive's.
   */
  #tokensValidFrom: Date | null = null;

  /**
   * Per-user access-token cutoffs in epoch milliseconds: tokens whose `iat` falls before the
   * stored cutoff are refused immediately across HTTP, WebSocket and ingress paths, unless their
   * session was freshly opened at or after the cutoff inside the same second. Entries older than
   * {@link ACCESS_TOKEN_TTL_MS} are pruned because those tokens have already expired.
   */
  readonly #perUserCutoffs = new Map<string, UserTokenCutoff>();

  /**
   * Per-session revocations keyed by `sid` storing revocation time in epoch milliseconds.
   * Entries older than {@link ACCESS_TOKEN_TTL_MS} are pruned because those tokens have expired.
   */
  readonly #revokedSessions = new Map<string, number>();

  /** Identities derived from tokens carrying the `mcp` claim for forced password change. */
  readonly #mustChangePasswordTokens = new WeakSet<Identity>();

  /** When each personal access token's last use was last written, in epoch milliseconds. */
  readonly #touchedAt = new Map<string, number>();

  /**
   * Creates the authenticator.
   *
   * @param options - The database, the signing key and the clock.
   */
  public constructor(options: AuthenticatorOptions) {
    this.#db = options.db;
    this.#secret = options.secret;
    this.#now = options.now ?? ((): Date => new Date());
  }

  /**
   * Refuses the access tokens issued before a moment.
   *
   * @param moment - The moment; a later one only ever moves it forward.
   */
  public rejectTokensIssuedBefore(moment: Date): void {
    if (this.#tokensValidFrom === null || moment.getTime() > this.#tokensValidFrom.getTime()) {
      this.#tokensValidFrom = moment;
    }
  }

  /**
   * Refuses access tokens issued for one user before a moment.
   *
   * @param userId - Whose tokens should be rejected.
   * @param moment - The cutoff moment; defaults to now and only moves forward.
   */
  public rejectUserTokensIssuedBefore(userId: string, moment: Date = this.#now()): void {
    this.#pruneUserCutoffs();

    const momentMs = moment.getTime();
    const existing = this.#perUserCutoffs.get(userId);

    if (existing !== undefined && momentMs < existing.cutoffMs) {
      return;
    }

    this.#perUserCutoffs.delete(userId);

    if (this.#perUserCutoffs.size >= MAX_USER_CUTOFFS) {
      const oldest = this.#perUserCutoffs.keys().next();

      if (!oldest.done) {
        this.#perUserCutoffs.delete(oldest.value);
      }
    }

    this.#perUserCutoffs.set(userId, {
      cutoffMs: momentMs,
      allowedSessionIds: new Set<string>(),
    });
  }

  /**
   * Exempts a newly opened session from a user's active cutoff when both fall in the same second.
   *
   * JWT `iat` claims are integer seconds, so a legitimate sign-in immediately after a revocation
   * within the same second would otherwise produce `iat * 1000 < cutoffMs` and fail verification.
   *
   * @param userId - User owning the new session.
   * @param sessionId - Session identifier opened at or after the active cutoff.
   * @param issuedAt - When the session was opened; defaults to now.
   */
  public allowIssuedSession(userId: string, sessionId: string, issuedAt: Date = this.#now()): void {
    const entry = this.#perUserCutoffs.get(userId);

    if (entry === undefined) {
      return;
    }

    if (entry.cutoffMs < this.#now().getTime() - ACCESS_TOKEN_TTL_MS) {
      this.#perUserCutoffs.delete(userId);

      return;
    }

    const issuedAtMs = issuedAt.getTime();
    const tokenIatMs = Math.floor(issuedAtMs / 1_000) * 1_000;

    if (issuedAtMs >= entry.cutoffMs && tokenIatMs < entry.cutoffMs) {
      entry.allowedSessionIds.add(sessionId);
    }
  }

  /**
   * Says whether an authenticated identity came from a token carrying the `mcp` claim and should
   * have `must_change_password` re-checked against the database for non-allow-listed routes.
   *
   * @param identity - Identity produced by {@link authenticate}.
   * @returns True when the originating JWT requested password-change enforcement.
   */
  public requiresPasswordChangeCheck(identity: Identity): boolean {
    return this.#mustChangePasswordTokens.has(identity);
  }

  /**
   * Immediately rejects every access token belonging to a single revoked session until TTL expiry.
   *
   * @param sessionId - Revoked session identifier (`sid` claim).
   * @param moment - When the revocation happened; defaults to now.
   */
  public rejectSession(sessionId: string, moment: Date = this.#now()): void {
    this.#pruneRevokedSessions();

    const momentMs = moment.getTime();
    const existing = this.#revokedSessions.get(sessionId);

    if (existing !== undefined && momentMs < existing) {
      return;
    }

    this.#revokedSessions.delete(sessionId);

    if (this.#revokedSessions.size >= MAX_REVOKED_SESSIONS) {
      const oldest = this.#revokedSessions.keys().next();

      if (!oldest.done) {
        this.#revokedSessions.delete(oldest.value);
      }
    }

    this.#revokedSessions.set(sessionId, momentMs);
  }

  /**
   * Number of active per-user token cutoff entries currently held in memory.
   *
   * @returns Entry count before pruning.
   */
  public get userCutoffCount(): number {
    return this.#perUserCutoffs.size;
  }

  /**
   * Number of active per-session revocation entries currently held in memory.
   *
   * @returns Entry count before pruning.
   */
  public get revokedSessionCount(): number {
    return this.#revokedSessions.size;
  }

  /** Drops per-user cutoffs old enough that every token they rejected has already expired. */
  #pruneUserCutoffs(): void {
    const expiryBoundary = this.#now().getTime() - ACCESS_TOKEN_TTL_MS;

    for (const [userId, entry] of this.#perUserCutoffs) {
      if (entry.cutoffMs < expiryBoundary) {
        this.#perUserCutoffs.delete(userId);
      }
    }
  }

  /** Drops per-session revocations old enough that every token in the session has expired. */
  #pruneRevokedSessions(): void {
    const expiryBoundary = this.#now().getTime() - ACCESS_TOKEN_TTL_MS;

    for (const [sessionId, revokedAtMs] of this.#revokedSessions) {
      if (revokedAtMs < expiryBoundary) {
        this.#revokedSessions.delete(sessionId);
      }
    }
  }

  /**
   * Verifies whatever was presented.
   *
   * @param credential - The bearer value.
   * @returns Who the request is from.
   * @param ip - Where the request came from: an access token keeps it as its last address.
   * @throws {AuthenticationError} When the credential is absent, unreadable, expired, revoked, or
   * belongs to a user who no longer exists or has been deactivated.
   */
  public async authenticate(credential: string | undefined, ip?: string): Promise<Identity> {
    if (credential === undefined || credential === '') {
      throw new AuthenticationError('No credentials were presented');
    }

    return credential.startsWith(PERSONAL_ACCESS_TOKEN_PREFIX)
      ? this.#fromAccessToken(credential, ip)
      : this.#fromSessionToken(credential);
  }

  /**
   * Verifies a signed access token.
   *
   * No database read: that is the whole point of a signed claim, and it is why the token's
   * lifetime is short. A user deactivated one minute ago still has a working token for up to
   * fifteen; the session behind it cannot be refreshed, so it stops there.
   *
   * @param token - The compact JWS.
   * @returns Who the request is from.
   */
  async #fromSessionToken(token: string): Promise<Identity> {
    const { claims, mustChangePassword } = await verifySessionToken(token, this.#secret);
    const issuedAtMs = claims.iat * 1000;

    // Issued before the installation was restored: its user may not even exist any more.
    if (this.#tokensValidFrom !== null && issuedAtMs < this.#tokensValidFrom.getTime()) {
      throw new AuthenticationError('Access token is not valid');
    }

    const revokedSessionAtMs = this.#revokedSessions.get(claims.sid);

    if (revokedSessionAtMs !== undefined) {
      if (revokedSessionAtMs < this.#now().getTime() - ACCESS_TOKEN_TTL_MS) {
        this.#revokedSessions.delete(claims.sid);
      } else {
        throw new AuthenticationError('Access token is not valid');
      }
    }

    const userCutoff = this.#perUserCutoffs.get(claims.sub);

    if (userCutoff !== undefined) {
      if (userCutoff.cutoffMs < this.#now().getTime() - ACCESS_TOKEN_TTL_MS) {
        this.#perUserCutoffs.delete(claims.sub);
      } else if (
        issuedAtMs < userCutoff.cutoffMs &&
        !userCutoff.allowedSessionIds.has(claims.sid)
      ) {
        throw new AuthenticationError('Access token is not valid');
      }
    }

    const permissions: GrantedPermission[] = [];

    for (const entry of claims.prm) {
      const parsed = parsePermission(entry);

      // A claim entry that does not parse is dropped rather than failing the request: it means
      // this build has met a permission it does not know, which is version skew, and refusing
      // the whole token would lock out every user during a rolling upgrade.
      if (parsed !== null) {
        permissions.push(parsed);
      }
    }

    const identity: Identity = {
      userId: claims.sub,
      username: claims.usr,
      role: claims.rol,
      permissions,
      credential: 'session',
      sessionId: claims.sid,
    };

    if (mustChangePassword) {
      this.#mustChangePasswordTokens.add(identity);
    }

    return identity;
  }

  /**
   * Verifies a personal access token.
   *
   * @param secret - The token as presented, prefix included.
   * @param ip - Where it was presented from, kept as its last address.
   * @returns Who the request is from, with permissions narrowed to the intersection of the
   * token's declared set and its owner's current one.
   * @throws {AuthenticationError} When the token is unknown, revoked, expired, or its owner is
   * gone or deactivated. One message for all of them, so a caller cannot probe which.
   */
  async #fromAccessToken(secret: string, ip?: string): Promise<Identity> {
    const record = await findAccessToken(this.#db, hashOpaqueToken(secret));
    const now = this.#now();

    if (
      record?.revokedAt !== null ||
      (record.expiresAt !== null && record.expiresAt.getTime() <= now.getTime())
    ) {
      throw new AuthenticationError('Access token is not valid');
    }

    const user = await findUserById(this.#db, record.userId);

    if (!user?.isActive) {
      throw new AuthenticationError('Access token is not valid');
    }

    const [ownerGrants, tokenGrants] = await Promise.all([
      readIdentityGrants(this.#db, user, (roleGrants, userGrants) =>
        resolveGrants(roleGrants, userGrants, now),
      ),
      readAccessTokenGrants(this.#db, record.id),
    ]);

    // Once a minute at most: the time is for the token list to show, not worth a write a request.
    if (now.getTime() - (this.#touchedAt.get(record.id) ?? 0) >= TOUCH_EVERY_MS) {
      this.#touchedAt.set(record.id, now.getTime());
      // Not awaited, and a failed write only leaves the time older than it is.
      touchAccessToken(this.#db, record.id, now, ip).catch(() => undefined);
    }

    return {
      userId: user.id,
      username: user.username,
      role: user.roleKey,
      permissions: intersectGrants(ownerGrants, tokenGrants),
      credential: 'access_token',
      accessTokenId: record.id,
    };
  }
}
