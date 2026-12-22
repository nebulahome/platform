/**
 * Shared helpers for real-database SSO integration tests.
 *
 * Provides a pure-Node X.509v3 Root CA + leaf certificate generator, an ephemeral `127.0.0.1`
 * HTTPS mock OIDC identity provider signed with `jose`, and a configurable Fastify server factory
 * wired with real Postgres, real `AuditLog`, real `Authenticator`, real `ReauthStore`, and an
 * injectable clock and optional mock `ldapts` client factory.
 */
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import type { OutgoingHttpHeaders } from 'node:http';
import { createServer as createHttpsServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';

import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import { z } from 'zod';

import { authenticatedResponseSchema, type AuthenticatedResponse } from '@nebulahome/contracts';
import { createDatabase, schema, secretsKeyFrom, type Database } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { Authenticator } from '@/auth/authenticator.js';
import { ChallengeStore } from '@/auth/challenges.js';
import { hashPassword } from '@/auth/password.js';
import { ReauthStore } from '@/auth/reauth.js';
import { apiEnvSchema } from '@/config.js';
import type { ApiContext } from '@/context.js';
import { IdempotencyStore } from '@/http/idempotency.js';
import { buildServer } from '@/server.js';
import { AuditLog } from '@/services/audit.js';
import { EventFanout } from '@/services/events.js';
import { LogPolicyKeeper } from '@/services/log-policy.js';
import { MaintenanceMonitor } from '@/services/maintenance.js';
import { LdapClientService, type LdapClientFactory } from '@/services/sso/ldap.js';
import { OidcClientService, OidcFlowStore } from '@/services/sso/oidc.js';
import { createSsoContext, type SsoContext } from '@/services/sso/runtime.js';
import { WsRegistry } from '@/services/ws-registry.js';
import { testGeoip } from '@/testing/geoip.js';
import { ENVIRONMENT } from '@/testing/hub-harness.js';
import { testIcons } from '@/testing/icons.js';
import { testMapTiles } from '@/testing/map-tiles.js';

/** Default development PostgreSQL connection string used by integration tests. */
export const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

/** Schema validating an authenticated response returned by `/api/v1/auth/login`. */
const loginAuthenticatedSchema = z.object({
  status: z.literal('authenticated'),
  tokens: authenticatedResponseSchema.shape.tokens,
  user: authenticatedResponseSchema.shape.user,
});

/** Injectable monotonic-capable clock shared across server, stores, and background jobs. */
export type TestClock = {
  /** Returns the current instant as a `Date`. */
  readonly now: () => Date;

  /** Returns the current instant in epoch milliseconds. */
  readonly nowMs: () => number;

  /** Advances the clock forward (or backward) by `ms` milliseconds. */
  readonly advanceMs: (ms: number) => void;

  /** Sets the clock explicitly to `ms` epoch milliseconds. */
  readonly setMs: (ms: number) => void;
};

/**
 * Creates a mutable clock initialized to the current wall time.
 *
 * @param initialMs - Optional initial epoch timestamp in milliseconds.
 * @returns Clock controller.
 */
export function createTestClock(initialMs: number = Date.now()): TestClock {
  let currentMs = initialMs;

  return {
    /**
     * Reads the current clock value as a `Date`.
     *
     * @returns Current date.
     */
    now: (): Date => new Date(currentMs),

    /**
     * Reads the current clock value in epoch milliseconds.
     *
     * @returns Epoch milliseconds.
     */
    nowMs: (): number => currentMs,

    /**
     * Moves the clock by a millisecond delta.
     *
     * @param ms - Delta in milliseconds.
     */
    advanceMs: (ms: number): void => {
      currentMs += ms;
    },

    /**
     * Pins the clock to a specific epoch millisecond timestamp.
     *
     * @param ms - Target epoch milliseconds.
     */
    setMs: (ms: number): void => {
      currentMs = ms;
    },
  };
}

/**
 * Encodes a DER length field.
 *
 * @param length - Payload length in bytes.
 * @returns DER length bytes.
 */
function derLen(length: number): Buffer {
  if (length < 0x80) {
    return Buffer.from([length]);
  }

  const bytes: number[] = [];
  let remaining = length;

  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>>= 8;
  }

  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

/**
 * Encodes a DER TLV element.
 *
 * @param tag - ASN.1 tag byte.
 * @param content - Encoded value bytes.
 * @returns Full DER TLV buffer.
 */
function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

/**
 * Encodes a DER SEQUENCE.
 *
 * @param items - Ordered child elements.
 * @returns DER SEQUENCE buffer.
 */
function derSeq(items: readonly Buffer[]): Buffer {
  return derTlv(0x30, Buffer.concat(items));
}

/**
 * Encodes a DER SET.
 *
 * @param items - Child elements.
 * @returns DER SET buffer.
 */
function derSet(items: readonly Buffer[]): Buffer {
  return derTlv(0x31, Buffer.concat(items));
}

/**
 * Encodes an ASN.1 Object Identifier.
 *
 * @param oid - Dotted numeric OID arcs.
 * @returns DER OID buffer.
 */
function derOid(oid: readonly number[]): Buffer {
  const first = oid[0] ?? 0;
  const second = oid[1] ?? 0;
  const out: number[] = [first * 40 + second];

  for (let index = 2; index < oid.length; index += 1) {
    let value = oid[index] ?? 0;
    const stack: number[] = [value & 0x7f];
    value >>>= 7;

    while (value > 0) {
      stack.unshift((value & 0x7f) | 0x80);
      value >>>= 7;
    }

    out.push(...stack);
  }

  return derTlv(0x06, Buffer.from(out));
}

/**
 * Encodes a positive DER INTEGER.
 *
 * @param value - Single-byte value or big-endian byte buffer.
 * @returns DER INTEGER buffer.
 */
function derInt(value: number | Buffer): Buffer {
  if (Buffer.isBuffer(value)) {
    const first = value[0] ?? 0;
    const padded = (first & 0x80) !== 0 ? Buffer.concat([Buffer.from([0]), value]) : value;

    return derTlv(0x02, padded);
  }

  return derTlv(0x02, Buffer.from([value]));
}

/**
 * Encodes an X.509 Name with a single Common Name RDN.
 *
 * @param commonName - CN text.
 * @returns DER Name buffer.
 */
function derName(commonName: string): Buffer {
  return derSeq([
    derSet([derSeq([derOid([2, 5, 4, 3]), derTlv(0x0c, Buffer.from(commonName, 'utf8'))])]),
  ]);
}

/**
 * Encodes a `Date` as an ASN.1 GeneralizedTime.
 *
 * @param date - Timestamp to encode.
 * @returns DER GeneralizedTime buffer.
 */
function derGeneralizedTime(date: Date): Buffer {
  const iso = `${date.toISOString().replaceAll(/[-:T]/gu, '').slice(0, 14)}Z`;

  return derTlv(0x18, Buffer.from(iso, 'ascii'));
}

/**
 * Wraps raw DER bytes in PEM headers.
 *
 * @param label - PEM block label.
 * @param der - DER content bytes.
 * @returns PEM-encoded string.
 */
function toPem(label: string, der: Buffer): string {
  const b64 = der.toString('base64');
  const lines = b64.match(/.{1,64}/gu) ?? [];

  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

/** Generated self-signed Root CA and leaf TLS certificate pair for `127.0.0.1` / `localhost`. */
export type TestTlsMaterial = {
  /** Custom Root CA PEM trusted by tests. */
  readonly caPem: string;

  /** Leaf certificate PEM presented by the local HTTPS server. */
  readonly leafCertPem: string;

  /** Leaf private key PEM matching {@link leafCertPem}. */
  readonly leafKeyPem: string;
};

/**
 * Generates an X.509v3 Root CA and signed leaf certificate in pure Node (zero `openssl`).
 *
 * @returns Root CA PEM, leaf certificate PEM, and leaf private key PEM.
 */
export function generateTestCaAndLeaf(): TestTlsMaterial {
  const now = Date.now();
  const notBefore = new Date(now - 60_000);
  const notAfter = new Date(now + 86_400_000);
  const ecdsaSha256 = derSeq([derOid([1, 2, 840, 10045, 4, 3, 2])]);

  const caKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const caName = derName('Nebula SSO Integration CA');
  const caTbs = derSeq([
    derTlv(0xa0, derInt(2)),
    derInt(Buffer.from([0x11, 0x22, 0x33, 0x44])),
    ecdsaSha256,
    caName,
    derSeq([derGeneralizedTime(notBefore), derGeneralizedTime(notAfter)]),
    caName,
    caKeys.publicKey.export({ type: 'spki', format: 'der' }),
    derTlv(
      0xa3,
      derSeq([
        derSeq([
          derOid([2, 5, 29, 19]),
          derTlv(0x01, Buffer.from([0xff])),
          derTlv(0x04, derSeq([derTlv(0x01, Buffer.from([0xff]))])),
        ]),
        derSeq([
          derOid([2, 5, 29, 15]),
          derTlv(0x01, Buffer.from([0xff])),
          derTlv(0x04, derTlv(0x03, Buffer.from([0x01, 0x06]))),
        ]),
      ]),
    ),
  ]);
  const caSig = sign('sha256', caTbs, caKeys.privateKey);
  const caPem = toPem(
    'CERTIFICATE',
    derSeq([caTbs, ecdsaSha256, derTlv(0x03, Buffer.concat([Buffer.from([0]), caSig]))]),
  );

  const leafKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const sanValue = derSeq([
    derTlv(0x82, Buffer.from('localhost', 'ascii')),
    derTlv(0x87, Buffer.from([127, 0, 0, 1])),
  ]);
  const leafTbs = derSeq([
    derTlv(0xa0, derInt(2)),
    derInt(Buffer.from([0x55, 0x66, 0x77, 0x88])),
    ecdsaSha256,
    caName,
    derSeq([derGeneralizedTime(notBefore), derGeneralizedTime(notAfter)]),
    derName('127.0.0.1'),
    leafKeys.publicKey.export({ type: 'spki', format: 'der' }),
    derTlv(
      0xa3,
      derSeq([
        derSeq([derOid([2, 5, 29, 17]), derTlv(0x04, sanValue)]),
        derSeq([derOid([2, 5, 29, 19]), derTlv(0x04, derSeq([]))]),
      ]),
    ),
  ]);
  const leafSig = sign('sha256', leafTbs, caKeys.privateKey);
  const leafCertPem = toPem(
    'CERTIFICATE',
    derSeq([leafTbs, ecdsaSha256, derTlv(0x03, Buffer.concat([Buffer.from([0]), leafSig]))]),
  );
  const leafKeyPem = leafKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  return { caPem, leafCertPem, leafKeyPem };
}

/** Identity claims served by the ephemeral mock OIDC identity provider. */
export type MockOidcProfile = {
  /** Subject claim (`sub`). */
  readonly sub: string;

  /** Email address claim. */
  readonly email: string;

  /** Whether the email address is verified. */
  readonly emailVerified: boolean;

  /** Preferred username claim. */
  readonly preferredUsername: string;

  /** Display name claim. */
  readonly name: string;

  /** Group membership claims. */
  readonly groups: readonly string[];

  /** Optional picture URL that must never be fetched by NebulaHome. */
  readonly picture?: string;
};

/** Simulated response mode for OIDC `grant_type=refresh_token` calls. */
export type MockOidcRefreshMode =
  | { readonly kind: 'ok'; readonly rotatedRefreshToken?: string }
  | { readonly kind: 'invalid_grant' }
  | { readonly kind: 'server_error' };

/** Handle controlling an ephemeral `127.0.0.1` HTTPS mock OIDC server. */
export type MockOidcServer = {
  /** HTTPS issuer base URL (e.g. `https://127.0.0.1:54321`). */
  readonly issuer: string;

  /** Custom Root CA PEM that signs the mock server's leaf certificate. */
  readonly caPem: string;

  /** OIDC client id accepted by the mock provider. */
  readonly clientId: string;

  /** OIDC client secret accepted by the mock provider. */
  readonly clientSecret: string;

  /** Sets the user claims issued for the next authorization-code exchange. */
  readonly setNextProfile: (profile: MockOidcProfile) => void;

  /** Records the nonce from an authorization URL for the next token exchange. */
  readonly recordNonce: (nonce: string) => void;

  /** Controls how the token endpoint answers `refresh_token` grants. */
  readonly setRefreshMode: (mode: MockOidcRefreshMode) => void;

  /** Toggles simulated outage (returns HTTP 503 on discovery/JWKS/token). */
  readonly setAvailable: (available: boolean) => void;

  /** Returns whether the IdP's picture URL was ever fetched. */
  readonly wasPictureFetched: () => boolean;

  /** Resets the picture-fetched flag to `false`. */
  readonly resetPictureFetched: () => void;

  /** Returns the latest refresh token issued by the token endpoint. */
  readonly getIssuedRefreshTokenCount: () => number;

  /** Stops the HTTPS listener cleanly. */
  readonly close: () => Promise<void>;
};

/**
 * Starts an ephemeral `127.0.0.1` HTTPS mock OIDC identity provider with RS256 JWKS.
 *
 * @returns Running mock OIDC server controller.
 */
export async function startMockOidcServer(): Promise<MockOidcServer> {
  const certs = generateTestCaAndLeaf();
  const clientId = 'nebula-oidc-integration-client';
  const clientSecret = 'mock-oidc-client-secret-do-not-leak';

  const rsaPair = await generateKeyPair('RS256', { modulusLength: 2048 });
  const rsaPublicJwk: JWK = {
    ...(await exportJWK(rsaPair.publicKey)),
    kid: 'rsa-key-1',
    alg: 'RS256',
    use: 'sig',
  };

  let issuer = '';
  let lastNonce = '';
  let available = true;
  let pictureFetched = false;
  let refreshCounter = 0;
  let refreshMode: MockOidcRefreshMode = { kind: 'ok' };
  let nextProfile: MockOidcProfile = {
    sub: 'oidc-sub-default',
    email: 'default@example.test',
    emailVerified: true,
    preferredUsername: 'defaultuser',
    name: 'Default User',
    groups: ['family'],
  };

  /**
   * Signs an RS256 ID token matching the active mock profile and nonce.
   *
   * @param profile - Claims to embed.
   * @param nonce - Nonce from the authorization request.
   * @returns Compact RS256 JWT string.
   */
  async function signIdToken(profile: MockOidcProfile, nonce: string): Promise<string> {
    const nowSec = Math.floor(Date.now() / 1_000);

    return new SignJWT({
      sub: profile.sub,
      email: profile.email,
      email_verified: profile.emailVerified,
      preferred_username: profile.preferredUsername,
      name: profile.name,
      nonce,
      groups: [...profile.groups],
      ...(profile.picture === undefined ? {} : { picture: profile.picture }),
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'rsa-key-1' })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + 300)
      .sign(rsaPair.privateKey);
  }

  const server: Server = createHttpsServer(
    { key: certs.leafKeyPem, cert: certs.leafCertPem },
    (req, res) => {
      const reqUrl = new URL(req.url ?? '/', issuer);

      if (reqUrl.pathname === '/never-fetch-picture.png') {
        pictureFetched = true;
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

        return;
      }

      if (!available) {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'temporarily_unavailable' }));

        return;
      }

      if (reqUrl.pathname === '/.well-known/openid-configuration') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            userinfo_endpoint: `${issuer}/userinfo`,
            jwks_uri: `${issuer}/jwks`,
            response_types_supported: ['code'],
            grant_types_supported: ['authorization_code', 'refresh_token'],
            scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
            id_token_signing_alg_values_supported: ['RS256'],
            authorization_response_iss_parameter_supported: true,
          }),
        );

        return;
      }

      if (reqUrl.pathname === '/jwks') {
        res.writeHead(200, { 'content-type': 'application/jwk-set+json' });
        res.end(JSON.stringify({ keys: [rsaPublicJwk] }));

        return;
      }

      if (reqUrl.pathname === '/userinfo') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            sub: nextProfile.sub,
            email: nextProfile.email,
            email_verified: nextProfile.emailVerified,
            preferred_username: nextProfile.preferredUsername,
            name: nextProfile.name,
            groups: [...nextProfile.groups],
            ...(nextProfile.picture === undefined ? {} : { picture: nextProfile.picture }),
          }),
        );

        return;
      }

      if (reqUrl.pathname === '/token' && req.method === 'POST') {
        const chunks: Buffer[] = [];

        req.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        req.on('end', () => {
          const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
          const grantType = form.get('grant_type');

          if (grantType === 'refresh_token') {
            if (refreshMode.kind === 'invalid_grant') {
              res.writeHead(400, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ error: 'invalid_grant' }));

              return;
            }

            if (refreshMode.kind === 'server_error') {
              res.writeHead(500, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ error: 'server_error' }));

              return;
            }

            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                access_token: 'mock-refreshed-access-token',
                token_type: 'Bearer',
                expires_in: 300,
                ...(refreshMode.rotatedRefreshToken === undefined
                  ? {}
                  : { refresh_token: refreshMode.rotatedRefreshToken }),
              }),
            );

            return;
          }

          refreshCounter += 1;
          const issuedRefreshToken = `mock-refresh-token-${String(refreshCounter)}`;
          const profileSnapshot = nextProfile;
          const nonceSnapshot = lastNonce;

          void signIdToken(profileSnapshot, nonceSnapshot).then((idToken) => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                access_token: 'mock-access-token',
                token_type: 'Bearer',
                expires_in: 300,
                id_token: idToken,
                refresh_token: issuedRefreshToken,
              }),
            );
          });
        });

        return;
      }

      res.writeHead(404);
      res.end();
    },
  );

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const addr = server.address();

  if (addr === null || typeof addr === 'string') {
    throw new Error('Failed to bind mock OIDC HTTPS listener');
  }

  const address: AddressInfo = addr;
  issuer = `https://127.0.0.1:${String(address.port)}`;

  return {
    issuer,
    caPem: certs.caPem,
    clientId,
    clientSecret,
    /**
     * Replaces the profile returned on the next authorization-code exchange.
     *
     * @param profile - Claims to issue.
     */
    setNextProfile: (profile: MockOidcProfile): void => {
      nextProfile = profile;
    },
    /**
     * Stores the nonce extracted from `/auth/sso/start`.
     *
     * @param nonce - Nonce query value.
     */
    recordNonce: (nonce: string): void => {
      lastNonce = nonce;
    },
    /**
     * Changes how refresh-token verification calls are answered.
     *
     * @param mode - Desired refresh response.
     */
    setRefreshMode: (mode: MockOidcRefreshMode): void => {
      refreshMode = mode;
    },
    /**
     * Switches the mock provider between reachable and HTTP 503 outage mode.
     *
     * @param nextAvailable - True when reachable.
     */
    setAvailable: (nextAvailable: boolean): void => {
      available = nextAvailable;
    },
    /**
     * Reports whether `/never-fetch-picture.png` was requested.
     *
     * @returns True if fetched.
     */
    wasPictureFetched: (): boolean => pictureFetched,
    /** Resets the picture-fetch tracker. */
    resetPictureFetched: (): void => {
      pictureFetched = false;
    },
    /**
     * Returns how many authorization-code refresh tokens have been issued.
     *
     * @returns Issued refresh token count.
     */
    getIssuedRefreshTokenCount: (): number => refreshCounter,
    /**
     * Shuts down the ephemeral HTTPS listener.
     *
     * @returns Promise settled when closed.
     */
    close: async (): Promise<void> => {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}

/** Options accepted by {@link createSsoTestHarness}. */
export type SsoTestHarnessOptions = {
  /** Application name passed to the PostgreSQL connection pool. */
  readonly applicationName: string;

  /** Optional mock LDAP client factory wired into `LdapClientService`. */
  readonly ldapClientFactory?: LdapClientFactory;

  /** Optional injectable clock (defaults to wall clock). */
  readonly clock?: TestClock;
};

/** Full real-database API server harness tailored for SSO integration tests. */
export type SsoTestHarness = {
  /** Drizzle database handle. */
  readonly db: Database;

  /** Real Fastify server assembled with `buildServer`. */
  readonly server: FastifyInstance;

  /** Shared SSO runtime services (flow store, clients, sync, health monitor, oidcCheck). */
  readonly sso: SsoContext;

  /** Shared authenticator (useful for verifying per-user JWT cutoffs). */
  readonly authenticator: Authenticator;

  /** Shared re-authentication grace cache. */
  readonly reauth: ReauthStore;

  /** Shared clock controller. */
  readonly clock: TestClock;

  /** Generates a unique `x-forwarded-for` address per request to isolate login rate limits. */
  readonly nextIp: () => string;

  /** Sends an injected JSON HTTP request to `/api/v1${path}`. */
  readonly request: (options: {
    readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly path: string;
    readonly bearer?: string;
    readonly payload?: Record<string, unknown>;
    readonly headers?: Readonly<Record<string, string>>;
  }) => Promise<{
    readonly status: number;
    readonly headers: OutgoingHttpHeaders;
    readonly text: string;
    readonly body: unknown;
  }>;

  /** Logs in via `POST /api/v1/auth/login` and parses the authenticated response. */
  readonly login: (username: string, password: string) => Promise<AuthenticatedResponse>;

  /** Closes the Fastify server and database pool. */
  readonly close: () => Promise<void>;
};

/**
 * Builds a real-database Fastify server with injectable clock and optional mock `ldapts` factory.
 *
 * @param options - Database app name, optional LDAP factory, and optional clock.
 * @returns Running test harness.
 */
export async function createSsoTestHarness(
  options: SsoTestHarnessOptions,
): Promise<SsoTestHarness> {
  const clock = options.clock ?? createTestClock();
  const database = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_api',
    applicationName: options.applicationName,
  });
  const config = apiEnvSchema.parse(ENVIRONMENT);
  const logger = createLogger({
    service: 'api',
    version: config.NEBULA_VERSION,
    level: config.LOG_LEVEL,
  });
  const secret = new TextEncoder().encode(config.API_JWT_SECRET);
  const secretsKey = secretsKeyFrom(config.NEBULA_SECRETS_KEY);
  const authenticator = new Authenticator({ db: database.db, secret, now: clock.now });
  const maintenance = new MaintenanceMonitor({ authenticator, logger });
  const reauth = new ReauthStore(clock.nowMs);
  const audit = new AuditLog(database.db, logger);
  const wsRegistry = new WsRegistry();
  const flows = new OidcFlowStore({ now: clock.nowMs });
  const oidc = new OidcClientService({ flowStore: flows, now: clock.nowMs });
  const ldap =
    options.ldapClientFactory === undefined
      ? new LdapClientService({ now: clock.nowMs })
      : new LdapClientService({ clientFactory: options.ldapClientFactory, now: clock.nowMs });

  const sso = createSsoContext({
    db: database.db,
    bus: undefined,
    config,
    logger,
    authenticator,
    reauth,
    wsRegistry,
    audit,
    secretsKey,
    now: clock.now,
    flows,
    oidc,
    ldap,
  });

  const context: ApiContext = {
    logPolicy: new LogPolicyKeeper({ db: database.db, bus: undefined, logger }),
    config,
    db: database.db,
    bus: undefined,
    logger,
    authenticator,
    maintenance,
    challenges: new ChallengeStore(),
    reauth,
    idempotency: new IdempotencyStore(),
    audit,
    events: new EventFanout(logger),
    wsRegistry,
    icons: await testIcons(),
    mapTiles: testMapTiles(),
    ...testGeoip(database.db, logger),
    jwtSecret: secret,
    totpKey: Buffer.from(config.API_TOTP_ENCRYPTION_KEY, 'hex'),
    secretsKey,
    sso,
    now: clock.now,
  };

  const server = await buildServer(context);
  let ipCounter = 10;

  /**
   * Generates a unique loopback-free forwarded IPv4 address for request isolation.
   *
   * @returns IPv4 address string.
   */
  const nextIp = (): string => {
    ipCounter += 1;
    const octet2 = Math.floor(ipCounter / 62_500) % 250;
    const octet3 = Math.floor(ipCounter / 250) % 250;
    const octet4 = (ipCounter % 250) + 1;

    return `10.${String(octet2)}.${String(octet3)}.${String(octet4)}`;
  };

  /**
   * Sends an injected HTTP request against `/api/v1${path}`.
   *
   * @param reqOptions - Method, path, optional bearer token, JSON payload, and extra headers.
   * @returns Status, response headers, raw text, and parsed JSON body (or null when empty).
   */
  const request: SsoTestHarness['request'] = async (reqOptions) => {
    const response = await server.inject({
      method: reqOptions.method,
      url: `/api/v1${reqOptions.path}`,
      headers: {
        'x-forwarded-for': nextIp(),
        ...(reqOptions.bearer === undefined
          ? {}
          : { authorization: `Bearer ${reqOptions.bearer}` }),
        ...(reqOptions.headers ?? {}),
      },
      ...(reqOptions.payload === undefined ? {} : { payload: reqOptions.payload }),
    });

    const text = response.body;
    let body: unknown = null;

    if (text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    return {
      status: response.statusCode,
      headers: response.headers,
      text,
      body,
    };
  };

  /**
   * Signs a user in through `POST /api/v1/auth/login` and asserts HTTP 200.
   *
   * @param username - Account username.
   * @param password - Account password.
   * @returns Validated token pair and session user.
   */
  const login = async (username: string, password: string): Promise<AuthenticatedResponse> => {
    const response = await request({
      method: 'POST',
      path: '/auth/login',
      payload: { username, password },
    });

    if (response.status !== 200) {
      throw new Error(
        `Expected login 200 for ${username}, got ${String(response.status)}: ${response.text}`,
      );
    }

    const parsed = loginAuthenticatedSchema.parse(response.body);

    return { tokens: parsed.tokens, user: parsed.user };
  };

  return {
    db: database.db,
    server,
    sso,
    authenticator,
    reauth,
    clock,
    nextIp,
    request,
    login,
    /**
     * Closes the Fastify server and database connection pool.
     *
     * @returns Promise settled once closed.
     */
    close: async (): Promise<void> => {
      await server.close();
      await database.close();
    },
  };
}

/**
 * Loads a role's UUID from `auth.roles` by its unique key.
 *
 * @param db - Database handle.
 * @param key - Role key (for example `'owner'`, `'admin'`, `'member'`, `'guest'`).
 * @returns Role UUID.
 */
export async function roleIdByKey(db: Database, key: string): Promise<string> {
  const [row] = await db
    .select({ id: schema.auth.roles.id })
    .from(schema.auth.roles)
    .where(eq(schema.auth.roles.key, key))
    .limit(1);

  if (row === undefined) {
    throw new Error(`Role "${key}" not found in auth.roles`);
  }

  return row.id;
}

/**
 * Inserts a test user with a real argon2id password hash.
 *
 * @param db - Database handle.
 * @param params - User fields.
 * @param params.username - Unique login name.
 * @param params.displayName - Display name shown in the UI.
 * @param params.password - Plaintext password (empty string disables local login).
 * @param params.roleKey - Role key in `auth.roles`.
 * @param params.email - Optional email address.
 * @param params.isActive - Whether the account starts active.
 * @returns Created user UUID.
 */
export async function createTestUser(
  db: Database,
  params: {
    readonly username: string;
    readonly displayName: string;
    readonly password: string;
    readonly roleKey: string;
    readonly email?: string | null;
    readonly isActive?: boolean;
  },
): Promise<string> {
  const id = randomUUID();
  const roleId = await roleIdByKey(db, params.roleKey);
  const passwordHash = params.password === '' ? '' : await hashPassword(params.password);

  await db.insert(schema.auth.users).values({
    id,
    username: params.username,
    displayName: params.displayName,
    email: params.email ?? null,
    passwordHash,
    roleId,
    isActive: params.isActive ?? true,
  });

  return id;
}

/**
 * Deletes the singleton `auth.sso_providers` row and cascades all child SSO tables.
 *
 * @param db - Database handle.
 */
export async function cleanupSso(db: Database): Promise<void> {
  await db.delete(schema.auth.ssoProviders);
}

/**
 * Deletes test users and all rows created directly by them so integration suites leave no litter.
 *
 * @param db - Database handle.
 * @param userIds - User UUIDs to remove.
 */
export async function cleanupTestUsers(db: Database, userIds: readonly string[]): Promise<void> {
  const uniqueIds = [...new Set(userIds)];

  if (uniqueIds.length === 0) {
    return;
  }

  const sessions = await db
    .select({ id: schema.auth.sessions.id })
    .from(schema.auth.sessions)
    .where(inArray(schema.auth.sessions.userId, uniqueIds));
  const sessionIds = sessions.map((row) => row.id);

  if (sessionIds.length > 0) {
    await db
      .delete(schema.auth.refreshTokens)
      .where(inArray(schema.auth.refreshTokens.sessionId, sessionIds));
    await db.delete(schema.auth.sessions).where(inArray(schema.auth.sessions.id, sessionIds));
  }

  const tokens = await db
    .select({ id: schema.auth.accessTokens.id })
    .from(schema.auth.accessTokens)
    .where(inArray(schema.auth.accessTokens.userId, uniqueIds));
  const tokenIds = tokens.map((row) => row.id);

  if (tokenIds.length > 0) {
    await db
      .delete(schema.auth.accessTokenPermissions)
      .where(inArray(schema.auth.accessTokenPermissions.accessTokenId, tokenIds));
    await db.delete(schema.auth.accessTokens).where(inArray(schema.auth.accessTokens.id, tokenIds));
  }

  await db
    .delete(schema.auth.userPermissions)
    .where(inArray(schema.auth.userPermissions.userId, uniqueIds));
  await db
    .delete(schema.auth.totpRecoveryCodes)
    .where(inArray(schema.auth.totpRecoveryCodes.userId, uniqueIds));
  await db
    .delete(schema.auth.totpSecrets)
    .where(inArray(schema.auth.totpSecrets.userId, uniqueIds));
  await db
    .delete(schema.auth.userAvatars)
    .where(inArray(schema.auth.userAvatars.userId, uniqueIds));
  await db
    .delete(schema.registry.calendars)
    .where(inArray(schema.registry.calendars.createdBy, uniqueIds));
  await db
    .delete(schema.registry.calendars)
    .where(inArray(schema.registry.calendars.ownerUserId, uniqueIds));
  await db
    .delete(schema.registry.dashboards)
    .where(inArray(schema.registry.dashboards.createdBy, uniqueIds));
  await db
    .delete(schema.registry.automations)
    .where(inArray(schema.registry.automations.createdBy, uniqueIds));
  await db
    .delete(schema.registry.scenes)
    .where(inArray(schema.registry.scenes.createdBy, uniqueIds));

  const aliasRows = await db
    .select({ entityId: schema.registry.aliases.entityId })
    .from(schema.registry.aliases)
    .where(inArray(schema.registry.aliases.createdBy, uniqueIds));
  const aliasEntityIds = aliasRows.map((row) => row.entityId);

  if (aliasEntityIds.length > 0) {
    await db
      .delete(schema.registry.entities)
      .where(inArray(schema.registry.entities.id, aliasEntityIds));
  }

  await db
    .delete(schema.system.firewallRules)
    .where(inArray(schema.system.firewallRules.createdBy, uniqueIds));
  await db.delete(schema.auth.users).where(inArray(schema.auth.users.id, uniqueIds));
}
