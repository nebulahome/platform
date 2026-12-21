/**
 * Security unit tests for the OIDC protocol engine (`OidcFlowStore` and `OidcClientService`).
 *
 * Uses an ephemeral local HTTPS mock identity provider on `127.0.0.1` with a freshly generated
 * Root CA and `jose`-signed JWTs to exercise every attack vector from HANDOFF_SSO.md section 6.1.
 */
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';

import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  AuthenticationError,
  SSO_COMPLETE_TTL_SECONDS,
  SSO_FLOW_TTL_SECONDS,
  ValidationError,
} from '@nebulahome/contracts';
import { sealSecret, secretsKeyFrom } from '@nebulahome/db';

import { randomToken, sha256Hex } from './crypto.js';
import { OidcClientService, OidcFlowStore, isLanAddress, type OidcRuntimeConfig } from './oidc.js';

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

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

function derSeq(items: readonly Buffer[]): Buffer {
  return derTlv(0x30, Buffer.concat(items));
}

function derSet(items: readonly Buffer[]): Buffer {
  return derTlv(0x31, Buffer.concat(items));
}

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

function derInt(value: number | Buffer): Buffer {
  if (Buffer.isBuffer(value)) {
    const first = value[0] ?? 0;
    const padded = (first & 0x80) !== 0 ? Buffer.concat([Buffer.from([0]), value]) : value;
    return derTlv(0x02, padded);
  }
  return derTlv(0x02, Buffer.from([value]));
}

function derName(commonName: string): Buffer {
  return derSeq([
    derSet([derSeq([derOid([2, 5, 4, 3]), derTlv(0x0c, Buffer.from(commonName, 'utf8'))])]),
  ]);
}

function derGeneralizedTime(date: Date): Buffer {
  const iso = date.toISOString().replaceAll(/[-:T]/gu, '').slice(0, 14) + 'Z';
  return derTlv(0x18, Buffer.from(iso, 'ascii'));
}

function toPem(label: string, der: Buffer): string {
  const b64 = der.toString('base64');
  const lines = b64.match(/.{1,64}/gu) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

function generateTestCaAndLeaf() {
  const now = Date.now();
  const notBefore = new Date(now - 60_000);
  const notAfter = new Date(now + 86_400_000);
  const ecdsaSha256 = derSeq([derOid([1, 2, 840, 10045, 4, 3, 2])]);

  const caKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const caName = derName('Nebula OIDC Test CA');
  const caTbs = derSeq([
    derTlv(0xa0, derInt(2)),
    derInt(Buffer.from([0x11, 0x22, 0x33])),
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
    derInt(Buffer.from([0x44, 0x55, 0x66])),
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

type MockBehavior = {
  idTokenOverride?: (ctx: { nonce: string; issuer: string; clientId: string }) => Promise<string>;
  omitRefreshToken?: boolean;
  userInfoSubOverride?: string;
  issParamSupported?: boolean;
  pictureUrl?: string;
  refreshResponse?:
    | { kind: 'ok'; rotatedRefreshToken?: string }
    | { kind: 'invalid_grant' }
    | { kind: 'server_error' };
  extraSupportedAlgs?: readonly string[];
  jwksEmpty?: boolean;
  httpTokenEndpoint?: boolean;
};

const TEST_SECRETS_KEY = secretsKeyFrom('a'.repeat(64));

describe('sso/oidc', () => {
  let server: Server;
  let caPem: string;
  let issuer: string;
  let rsaPrivateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let rsaPublicJwk: JWK;
  let es384PrivateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let es384PublicJwk: JWK;
  let lastCodeVerifier = '';
  let lastNonce = '';
  let pictureFetched = false;
  let behavior: MockBehavior = {};

  const redirectUri = 'https://nebula.local/api/v1/auth/sso/callback';
  const clientId = 'nebula-test-client';
  const clientSecret = 'super-secret-client-credential';

  const makeConfig = (overrides: Partial<OidcRuntimeConfig> = {}): OidcRuntimeConfig => ({
    issuer,
    clientId,
    clientSecret,
    customCaPem: caPem,
    ...overrides,
  });

  async function signValidIdToken(
    nonce: string,
    overrides: Readonly<Record<string, unknown>> = {},
    alg: 'RS256' | 'ES384' = 'RS256',
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1_000);
    const key = alg === 'RS256' ? rsaPrivateKey : es384PrivateKey;
    const kid = alg === 'RS256' ? 'rsa-key-1' : 'es384-key-1';

    const targetIss = typeof overrides['iss'] === 'string' ? overrides['iss'] : issuer;
    const targetAud =
      typeof overrides['aud'] === 'string' || Array.isArray(overrides['aud'])
        ? overrides['aud']
        : clientId;

    return new SignJWT({
      sub: 'user-sub-123',
      email: 'alice@example.org',
      email_verified: true,
      preferred_username: 'alice',
      name: 'Alice Example',
      nonce,
      groups: ['family', 'admins'],
      ...(behavior.pictureUrl !== undefined ? { picture: behavior.pictureUrl } : {}),
      ...overrides,
    })
      .setProtectedHeader({ alg, kid })
      .setIssuer(targetIss)
      .setAudience(targetAud)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(key);
  }

  beforeAll(async () => {
    const certs = generateTestCaAndLeaf();
    caPem = certs.caPem;

    const rsaPair = await generateKeyPair('RS256', { modulusLength: 2048 });
    rsaPrivateKey = rsaPair.privateKey;
    rsaPublicJwk = {
      ...(await exportJWK(rsaPair.publicKey)),
      kid: 'rsa-key-1',
      alg: 'RS256',
      use: 'sig',
    };

    const es384Pair = await generateKeyPair('ES384');
    es384PrivateKey = es384Pair.privateKey;
    es384PublicJwk = {
      ...(await exportJWK(es384Pair.publicKey)),
      kid: 'es384-key-1',
      alg: 'ES384',
      use: 'sig',
    };

    server = createHttpsServer({ key: certs.leafKeyPem, cert: certs.leafCertPem }, (req, res) => {
      const reqUrl = new URL(req.url ?? '/', issuer);

      if (reqUrl.pathname === '/never-fetch-picture.png') {
        pictureFetched = true;
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
        return;
      }

      if (reqUrl.pathname === '/.well-known/openid-configuration') {
        const doc = {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: behavior.httpTokenEndpoint
            ? `http://127.0.0.1:9/token`
            : `${issuer}/token`,
          userinfo_endpoint: `${issuer}/userinfo`,
          jwks_uri: `${issuer}/jwks`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
          id_token_signing_alg_values_supported: ['RS256', ...(behavior.extraSupportedAlgs ?? [])],
          authorization_response_iss_parameter_supported: behavior.issParamSupported ?? false,
        };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(doc));
        return;
      }

      if (reqUrl.pathname === '/jwks') {
        res.writeHead(200, { 'content-type': 'application/jwk-set+json' });
        res.end(
          JSON.stringify({
            keys: behavior.jwksEmpty ? [] : [rsaPublicJwk, es384PublicJwk],
          }),
        );
        return;
      }

      if (reqUrl.pathname === '/userinfo') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            sub: behavior.userInfoSubOverride ?? 'user-sub-123',
            email: 'alice@example.org',
            email_verified: true,
            name: 'Alice From UserInfo',
            groups: ['family', 'admins'],
            ...(behavior.pictureUrl !== undefined ? { picture: behavior.pictureUrl } : {}),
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
            const refreshMode = behavior.refreshResponse ?? { kind: 'ok' };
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
                access_token: 'refreshed-access-token',
                token_type: 'Bearer',
                expires_in: 300,
                ...(refreshMode.rotatedRefreshToken !== undefined
                  ? { refresh_token: refreshMode.rotatedRefreshToken }
                  : {}),
              }),
            );
            return;
          }

          lastCodeVerifier = form.get('code_verifier') ?? '';
          const tokenPromise =
            behavior.idTokenOverride !== undefined
              ? behavior.idTokenOverride({ nonce: lastNonce, issuer, clientId })
              : signValidIdToken(lastNonce);

          void tokenPromise.then((idToken) => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                access_token: 'mock-access-token',
                token_type: 'Bearer',
                expires_in: 300,
                id_token: idToken,
                ...(behavior.omitRefreshToken ? {} : { refresh_token: 'mock-refresh-token-1' }),
              }),
            );
          });
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });

    const address = server.address() as AddressInfo;
    issuer = `https://127.0.0.1:${String(address.port)}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  });

  it('enforces bounded capacity and single-use two-phase TTL expiry in OidcFlowStore', () => {
    let nowMs = 1_000_000;
    const store = new OidcFlowStore({ maxEntries: 2, now: () => nowMs });
    const browserToken = randomToken(32);
    const browserTokenHash = sha256Hex(browserToken);

    store.savePending({
      flowId: 'f1',
      mode: 'login',
      state: 's1',
      nonce: 'n1',
      codeVerifier: 'v1',
      browserTokenHash,
      returnTo: '/',
      redirectUri,
    });
    nowMs += 1;
    store.savePending({
      flowId: 'f2',
      mode: 'login',
      state: 's2',
      nonce: 'n2',
      codeVerifier: 'v2',
      browserTokenHash,
      returnTo: '/',
      redirectUri,
    });
    nowMs += 1;
    store.savePending({
      flowId: 'f3',
      mode: 'login',
      state: 's3',
      nonce: 'n3',
      codeVerifier: 'v3',
      browserTokenHash,
      returnTo: '/',
      redirectUri,
    });

    expect(store.size).toBe(2);
    expect(store.consumePendingByState('s1')).toBeUndefined();

    nowMs += SSO_FLOW_TTL_SECONDS * 1_000;
    expect(store.consumePendingByState('s2')).toBeUndefined();

    store.saveCompleted({
      flowId: 'c1',
      mode: 'login',
      browserTokenHash,
      returnTo: '/home',
    });
    expect(store.consumeCompleted('c1', 'wrong-browser-token-value-1234567890')).toBeUndefined();
    expect(store.consumeCompleted('c1', browserToken)?.returnTo).toBe('/home');
    expect(store.consumeCompleted('c1', browserToken)).toBeUndefined();

    store.saveCompleted({
      flowId: 'c2',
      mode: 'login',
      browserTokenHash,
      returnTo: '/',
    });
    nowMs += SSO_COMPLETE_TTL_SECONDS * 1_000;
    expect(store.consumeCompleted('c2', browserToken)).toBeUndefined();
  });

  it('completes a valid PKCE S256 login without fetching picture URL and prevents state/flow replay', async () => {
    behavior = { pictureUrl: `${issuer}/never-fetch-picture.png` };
    pictureFetched = false;
    const service = new OidcClientService();
    const browserToken = randomToken(32);
    const start = await service.createAuthorizationUrl(makeConfig(), {
      redirectUri,
      returnTo: '/dashboards/home',
      browserTokenHash: sha256Hex(browserToken),
    });

    const authUrl = new URL(start.authorizationUrl);
    const state = authUrl.searchParams.get('state')!;
    const codeChallenge = authUrl.searchParams.get('code_challenge')!;
    lastNonce = authUrl.searchParams.get('nonce')!;

    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('scope')).toContain('offline_access');
    expect(Buffer.from(state, 'base64url')).toHaveLength(32);
    expect(Buffer.from(lastNonce, 'base64url')).toHaveLength(32);

    const callbackUrl = new URL(`${redirectUri}?code=good-code&state=${encodeURIComponent(state)}`);
    const callbackResult = await service.handleCallback(makeConfig(), callbackUrl);

    expect(callbackResult.ok).toBe(true);
    expect(callbackResult.flowId).toBe(start.flowId);
    expect(createHash('sha256').update(lastCodeVerifier).digest('base64url')).toBe(codeChallenge);
    expect(pictureFetched).toBe(false);

    // State replay must be rejected.
    await expect(service.handleCallback(makeConfig(), callbackUrl)).rejects.toThrow(
      AuthenticationError,
    );

    // Wrong browserToken cannot steal the completed flow, and valid token consumes it once.
    expect(service.completeFlow(start.flowId, randomToken(32))).toBeUndefined();

    const completed = service.completeFlow(start.flowId, browserToken);
    expect(completed?.verifiedClaims?.sub).toBe('user-sub-123');
    expect(completed?.verifiedClaims?.signingAlg).toBe('RS256');
    expect(completed?.verifiedClaims?.kid).toBe('rsa-key-1');
    expect(completed?.verifiedClaims?.groups).toEqual(['family', 'admins']);
    expect(completed?.refreshToken).toBe('mock-refresh-token-1');
    expect(completed?.returnTo).toBe('/dashboards/home');

    // Flow replay must be rejected.
    expect(service.completeFlow(start.flowId, browserToken)).toBeUndefined();
  });

  it('sends access_type=offline and prompt=consent without offline_access for Google issuer config', async () => {
    behavior = {};
    const service = new OidcClientService();
    const start = await service.createAuthorizationUrl(makeConfig({ isGoogleProvider: true }), {
      redirectUri,
      returnTo: '//evil.example/steal',
      browserTokenHash: sha256Hex(randomToken(32)),
    });
    const authUrl = new URL(start.authorizationUrl);

    expect(authUrl.searchParams.get('access_type')).toBe('offline');
    expect(authUrl.searchParams.get('prompt')).toBe('consent');
    expect(authUrl.searchParams.get('scope')).not.toContain('offline_access');
  });

  it('sanitizes open-redirect returnTo values to /', async () => {
    behavior = {};
    const service = new OidcClientService();

    for (const badReturn of ['//evil.example', 'https://evil.example', '/\\evil.example']) {
      const browserToken = randomToken(32);
      const start = await service.createAuthorizationUrl(makeConfig(), {
        redirectUri,
        returnTo: badReturn,
        browserTokenHash: sha256Hex(browserToken),
      });
      const authUrl = new URL(start.authorizationUrl);
      lastNonce = authUrl.searchParams.get('nonce')!;
      const state = authUrl.searchParams.get('state')!;
      const callbackResult = await service.handleCallback(
        makeConfig(),
        new URL(`${redirectUri}?code=ok&state=${encodeURIComponent(state)}`),
      );

      expect(callbackResult.returnTo).toBe('/');
      expect(service.completeFlow(start.flowId, browserToken)?.returnTo).toBe('/');
    }
  });

  it('rejects HTTP issuers and HTTP discovered endpoints', async () => {
    const service = new OidcClientService();

    await expect(
      service.createAuthorizationUrl(makeConfig({ issuer: 'http://127.0.0.1:8080' }), {
        redirectUri,
        browserTokenHash: sha256Hex(randomToken(32)),
      }),
    ).rejects.toThrow(ValidationError);

    behavior = { httpTokenEndpoint: true };
    service.invalidateDiscoveryCache();
    await expect(
      service.createAuthorizationUrl(makeConfig(), {
        redirectUri,
        browserTokenHash: sha256Hex(randomToken(32)),
      }),
    ).rejects.toThrow(ValidationError);
    behavior = {};
    service.invalidateDiscoveryCache();
  });

  it('allows a plain HTTP issuer only when allowInsecureHttp is enabled', async () => {
    const httpServer = createHttpServer((req, res) => {
      const { port } = httpServer.address() as AddressInfo;
      const httpIssuer = `http://127.0.0.1:${String(port)}`;

      if (req.url === '/.well-known/openid-configuration') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            issuer: httpIssuer,
            authorization_endpoint: `${httpIssuer}/authorize`,
            token_endpoint: `${httpIssuer}/token`,
            jwks_uri: `${httpIssuer}/jwks`,
            response_types_supported: ['code'],
            id_token_signing_alg_values_supported: ['RS256'],
          }),
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));

    try {
      const { port } = httpServer.address() as AddressInfo;
      const httpConfig = makeConfig({
        issuer: `http://127.0.0.1:${String(port)}`,
        customCaPem: null,
      });
      const service = new OidcClientService();
      const options = { redirectUri, browserTokenHash: sha256Hex(randomToken(32)) };

      await expect(service.createAuthorizationUrl(httpConfig, options)).rejects.toThrow(
        ValidationError,
      );

      const start = await service.createAuthorizationUrl(
        { ...httpConfig, allowInsecureHttp: true },
        options,
      );

      expect(start.authorizationUrl.startsWith(`${httpConfig.issuer}/authorize?`)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => {
        httpServer.close(() => {
          resolve();
        });
      });
    }
  });

  it('rejects untrusted TLS certificates when custom CA is omitted', async () => {
    behavior = {};
    const service = new OidcClientService();
    const result = await service.testConnection(makeConfig({ customCaPem: null }));

    expect(result.ok).toBe(false);
    expect(result.kind).toBe('oidc');
  });

  it('rejects ID tokens with alg: none, HS256, or disallowed ES384', async () => {
    const service = new OidcClientService();

    const cases: {
      label: string;
      extraAlgs: string[];
      makeJwt: (nonce: string) => Promise<string>;
    }[] = [
      {
        label: 'none',
        extraAlgs: ['none'],
        makeJwt: (nonce) => {
          const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
          const payload = Buffer.from(
            JSON.stringify({
              iss: issuer,
              aud: clientId,
              sub: 'attacker',
              nonce,
              iat: Math.floor(Date.now() / 1_000),
              exp: Math.floor(Date.now() / 1_000) + 300,
            }),
          ).toString('base64url');
          return Promise.resolve(`${header}.${payload}.`);
        },
      },
      {
        label: 'HS256',
        extraAlgs: ['HS256'],
        makeJwt: (nonce) =>
          new SignJWT({ sub: 'attacker', nonce })
            .setProtectedHeader({ alg: 'HS256' })
            .setIssuer(issuer)
            .setAudience(clientId)
            .setIssuedAt()
            .setExpirationTime('5m')
            .sign(new TextEncoder().encode(clientSecret)),
      },
      {
        label: 'ES384',
        extraAlgs: ['ES384'],
        makeJwt: (nonce) => signValidIdToken(nonce, {}, 'ES384'),
      },
    ];

    for (const testCase of cases) {
      behavior = {
        extraSupportedAlgs: testCase.extraAlgs,
        idTokenOverride: ({ nonce }) => testCase.makeJwt(nonce),
      };
      service.invalidateDiscoveryCache();
      const browserToken = randomToken(32);
      const start = await service.createAuthorizationUrl(makeConfig(), {
        redirectUri,
        browserTokenHash: sha256Hex(browserToken),
      });
      const authUrl = new URL(start.authorizationUrl);
      lastNonce = authUrl.searchParams.get('nonce')!;
      const state = authUrl.searchParams.get('state')!;
      const res = await service.handleCallback(
        makeConfig(),
        new URL(`${redirectUri}?code=x&state=${encodeURIComponent(state)}`),
      );

      expect(res.ok, testCase.label).toBe(false);
      const completed = service.completeFlow(start.flowId, browserToken);
      expect(completed?.verifiedClaims, testCase.label).toBeUndefined();
      expect(completed?.error?.reason, testCase.label).toBe('sso_error');
    }

    behavior = {};
    service.invalidateDiscoveryCache();
  });

  it('rejects wrong iss, wrong aud, wrong nonce, mismatched userinfo sub, and missing refresh_token', async () => {
    const service = new OidcClientService();

    const failures: { name: string; setup: MockBehavior }[] = [
      {
        name: 'wrong iss',
        setup: {
          idTokenOverride: ({ nonce }) => signValidIdToken(nonce, { iss: 'https://evil.example' }),
        },
      },
      {
        name: 'wrong aud',
        setup: {
          idTokenOverride: ({ nonce }) => signValidIdToken(nonce, { aud: 'other-client-id' }),
        },
      },
      {
        name: 'wrong nonce',
        setup: {
          idTokenOverride: () => signValidIdToken('tampered-nonce'),
        },
      },
      {
        name: 'mismatched userinfo sub',
        setup: {
          userInfoSubOverride: 'different-subject-id',
        },
      },
      {
        name: 'missing refresh_token',
        setup: {
          omitRefreshToken: true,
        },
      },
    ];

    for (const item of failures) {
      behavior = item.setup;
      service.invalidateDiscoveryCache();
      const browserToken = randomToken(32);
      const start = await service.createAuthorizationUrl(makeConfig(), {
        redirectUri,
        browserTokenHash: sha256Hex(browserToken),
      });
      const authUrl = new URL(start.authorizationUrl);
      lastNonce = authUrl.searchParams.get('nonce')!;
      const state = authUrl.searchParams.get('state')!;
      const res = await service.handleCallback(
        makeConfig(),
        new URL(`${redirectUri}?code=x&state=${encodeURIComponent(state)}`),
      );

      expect(res.ok, item.name).toBe(false);
      expect(
        service.completeFlow(start.flowId, browserToken)?.verifiedClaims,
        item.name,
      ).toBeUndefined();
    }

    behavior = {};
    service.invalidateDiscoveryCache();
  });

  it('enforces RFC 9207 iss query parameter when advertised by discovery', async () => {
    behavior = { issParamSupported: true };
    const service = new OidcClientService();
    service.invalidateDiscoveryCache();
    const browserToken = randomToken(32);
    const start = await service.createAuthorizationUrl(makeConfig(), {
      redirectUri,
      browserTokenHash: sha256Hex(browserToken),
    });
    const authUrl = new URL(start.authorizationUrl);
    lastNonce = authUrl.searchParams.get('nonce')!;
    const state = authUrl.searchParams.get('state')!;

    // Missing iss query param must fail.
    const res = await service.handleCallback(
      makeConfig(),
      new URL(`${redirectUri}?code=x&state=${encodeURIComponent(state)}`),
    );
    expect(res.ok).toBe(false);
    expect(service.completeFlow(start.flowId, browserToken)?.error?.reason).toBe('sso_error');

    behavior = {};
    service.invalidateDiscoveryCache();
  });

  it('supports owner dry-run test sign-in diagnostics and blocks non-owners', async () => {
    behavior = {};
    const service = new OidcClientService();
    const start = await service.createAuthorizationUrl(makeConfig(), {
      redirectUri,
      browserTokenHash: null,
      mode: 'test',
      ownerUserId: 'owner-1',
    });

    expect(service.getTestSignInResult(start.flowId, 'other-user')).toBeNull();
    expect(service.getTestSignInResult(start.flowId, 'owner-1')?.status).toBe('pending');

    const authUrl = new URL(start.authorizationUrl);
    lastNonce = authUrl.searchParams.get('nonce')!;
    const state = authUrl.searchParams.get('state')!;
    await service.handleCallback(
      makeConfig(),
      new URL(`${redirectUri}?code=ok&state=${encodeURIComponent(state)}`),
    );

    const diagnostic = service.getTestSignInResult(start.flowId, 'owner-1');
    expect(diagnostic?.status).toBe('passed');
    expect(diagnostic?.hasRefreshToken).toBe(true);
    expect(diagnostic?.signingAlg).toBe('RS256');
    expect(diagnostic?.groups).toEqual(['family', 'admins']);
  });

  it('runs testConnection and classifies refresh-token checks cleanly', async () => {
    behavior = {};
    const service = new OidcClientService();
    const testResult = await service.testConnection(makeConfig());

    expect(testResult.ok).toBe(true);
    if (testResult.ok && testResult.kind === 'oidc') {
      expect(testResult.discovery?.issuer).toBe(issuer);
      expect(testResult.discovery?.supportsOfflineAccess).toBe(true);
      expect(testResult.discovery?.certificate?.subject).toContain('127.0.0.1');
    }

    behavior = { jwksEmpty: true };
    const emptyJwks = await service.testConnection(makeConfig());
    expect(emptyJwks.ok).toBe(false);

    const sealed = sealSecret('rt-secret', TEST_SECRETS_KEY);

    behavior = { refreshResponse: { kind: 'ok', rotatedRefreshToken: 'rt-rotated' } };
    expect(await service.verifyRefreshToken(makeConfig(), sealed, TEST_SECRETS_KEY)).toEqual({
      status: 'ok',
      rotatedRefreshToken: 'rt-rotated',
      groups: null,
    });

    behavior = { refreshResponse: { kind: 'invalid_grant' } };
    expect(await service.verifyRefreshToken(makeConfig(), sealed, TEST_SECRETS_KEY)).toEqual({
      status: 'invalid_grant',
    });

    behavior = { refreshResponse: { kind: 'server_error' } };
    const outage = await service.verifyRefreshToken(makeConfig(), sealed, TEST_SECRETS_KEY);
    expect(outage.status).toBe('unreachable');

    behavior = {};
  });
});

describe('isLanAddress', () => {
  it('lets plain http reach the local network and VPN ranges only', () => {
    for (const address of [
      '192.168.1.10',
      '10.0.0.5',
      '172.20.1.1',
      '127.0.0.1',
      '100.100.1.1',
      '::1',
      'fd00::1',
      '::ffff:192.168.1.10',
    ]) {
      expect(isLanAddress(address)).toBe(true);
    }

    for (const address of ['8.8.8.8', '172.32.0.1', '2001:4860::8888', '::ffff:8.8.8.8', 'idp']) {
      expect(isLanAddress(address)).toBe(false);
    }
  });
});
