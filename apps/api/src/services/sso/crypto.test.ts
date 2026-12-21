/**
 * Unit tests for SSO cryptographic, TLS, username, redirect, and avatar helpers.
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { AVATAR_MAXIMUM_BYTES, ValidationError } from '@nebulahome/contracts';

import {
  buildTlsAgent,
  buildTlsOptions,
  caCacheKey,
  generateOneTimePassword,
  normalizeUsername,
  parseCustomCaPem,
  randomToken,
  safeEqualHex,
  safeReturnTo,
  sha256Hex,
  validateLdapAvatar,
} from './crypto.js';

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

function buildTestCerts(options: { notBeforeOffsetMs?: number; notAfterOffsetMs?: number } = {}) {
  const now = Date.now();
  const notBefore = new Date(now + (options.notBeforeOffsetMs ?? -60_000));
  const notAfter = new Date(now + (options.notAfterOffsetMs ?? 86_400_000));
  const ecdsaSha256 = derSeq([derOid([1, 2, 840, 10045, 4, 3, 2])]);

  const caKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const caSpki = caKeys.publicKey.export({ type: 'spki', format: 'der' });
  const caName = derName('Nebula Test Root CA');
  const caExtensions = derTlv(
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
  );
  const caTbs = derSeq([
    derTlv(0xa0, derInt(2)),
    derInt(Buffer.from([0x01, 0x02, 0x03])),
    ecdsaSha256,
    caName,
    derSeq([derGeneralizedTime(notBefore), derGeneralizedTime(notAfter)]),
    caName,
    caSpki,
    caExtensions,
  ]);
  const caSig = sign('sha256', caTbs, caKeys.privateKey);
  const caPem = toPem(
    'CERTIFICATE',
    derSeq([caTbs, ecdsaSha256, derTlv(0x03, Buffer.concat([Buffer.from([0]), caSig]))]),
  );

  const leafKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const leafSpki = leafKeys.publicKey.export({ type: 'spki', format: 'der' });
  const sanValue = derSeq([
    derTlv(0x82, Buffer.from('localhost', 'ascii')),
    derTlv(0x87, Buffer.from([127, 0, 0, 1])),
  ]);
  const leafExtensions = derTlv(
    0xa3,
    derSeq([
      derSeq([derOid([2, 5, 29, 17]), derTlv(0x04, sanValue)]),
      derSeq([derOid([2, 5, 29, 19]), derTlv(0x04, derSeq([]))]),
    ]),
  );
  const leafTbs = derSeq([
    derTlv(0xa0, derInt(2)),
    derInt(Buffer.from([0x04, 0x05, 0x06])),
    ecdsaSha256,
    caName,
    derSeq([derGeneralizedTime(notBefore), derGeneralizedTime(notAfter)]),
    derName('127.0.0.1'),
    leafSpki,
    leafExtensions,
  ]);
  const leafSig = sign('sha256', leafTbs, caKeys.privateKey);
  const leafCertPem = toPem(
    'CERTIFICATE',
    derSeq([leafTbs, ecdsaSha256, derTlv(0x03, Buffer.concat([Buffer.from([0]), leafSig]))]),
  );
  const leafKeyPem = leafKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  return { caPem, leafCertPem, leafKeyPem };
}

describe('sso/crypto', () => {
  it('generates distinct base64url random tokens of requested entropy', () => {
    const first = randomToken(32);
    const second = randomToken(32);

    expect(first).not.toBe(second);
    expect(Buffer.from(first, 'base64url')).toHaveLength(32);
    expect(() => randomToken(0)).toThrow(ValidationError);
    expect(() => randomToken(-4)).toThrow(ValidationError);
  });

  it('hashes and compares hex digests in constant time', () => {
    const digest = sha256Hex('nebula-binding-secret');

    expect(digest).toMatch(/^[0-9a-f]{64}$/u);
    expect(safeEqualHex(digest, digest)).toBe(true);
    expect(safeEqualHex(digest, digest.toUpperCase())).toBe(true);
    expect(safeEqualHex(digest, sha256Hex('different-secret'))).toBe(false);
    expect(safeEqualHex(digest, digest.slice(0, 62))).toBe(false);
    expect(safeEqualHex('not-hex!!', 'not-hex!!')).toBe(false);
    expect(safeEqualHex('', '')).toBe(false);
  });

  it('generates unambiguous one-time passwords meeting length and complexity rules', () => {
    const passwords = new Set<string>();

    for (let index = 0; index < 20; index += 1) {
      const password = generateOneTimePassword();
      expect(password.length).toBeGreaterThanOrEqual(20);
      expect(password).toMatch(/[A-Z]/u);
      expect(password).toMatch(/[a-z]/u);
      expect(password).toMatch(/[0-9]/u);
      expect(password).toMatch(/[!@#$%^&*\-_=+?]/u);
      expect(password).not.toMatch(/[0OolI1]/u);
      passwords.add(password);
    }

    expect(passwords.size).toBe(20);
    expect(() => generateOneTimePassword(19)).toThrow(ValidationError);
  });

  it('validates custom CA PEM bundles and rejects invalid, stray, or expired certs', () => {
    const { caPem, leafKeyPem } = buildTestCerts();
    const info = parseCustomCaPem(caPem);

    expect(info.subject).toContain('Nebula Test Root CA');
    expect(info.issuer).toContain('Nebula Test Root CA');
    expect(info.fingerprintSha256.length).toBeGreaterThan(20);
    expect(info.validTo.getTime()).toBeGreaterThan(Date.now());
    expect(caCacheKey(null)).toBe('default');
    expect(caCacheKey(caPem)).toBe(sha256Hex(caPem.trim()));

    expect(() => parseCustomCaPem('')).toThrow(ValidationError);
    expect(() => parseCustomCaPem('not a cert')).toThrow(ValidationError);
    expect(() => parseCustomCaPem(`${caPem}\n${leafKeyPem}`)).toThrow(ValidationError);

    const expired = buildTestCerts({
      notBeforeOffsetMs: -7_200_000,
      notAfterOffsetMs: -3_600_000,
    });
    expect(() => parseCustomCaPem(expired.caPem)).toThrow(ValidationError);

    const future = buildTestCerts({
      notBeforeOffsetMs: 3_600_000,
      notAfterOffsetMs: 7_200_000,
    });
    expect(() => parseCustomCaPem(future.caPem)).toThrow(ValidationError);
  });

  it('enforces rejectUnauthorized: true and trusts a custom CA without trusting unknown CAs', async () => {
    const { caPem, leafCertPem, leafKeyPem } = buildTestCerts();
    const defaultAgent = buildTlsAgent(null);
    const customAgent = buildTlsAgent(caPem);
    const hostOptions = buildTlsOptions(caPem, 'ldap.example.internal');

    expect(defaultAgent.tlsOptions.rejectUnauthorized).toBe(true);
    expect(customAgent.tlsOptions.rejectUnauthorized).toBe(true);
    expect(hostOptions.servername).toBe('ldap.example.internal');
    expect(buildTlsOptions(caPem, '127.0.0.1').servername).toBeUndefined();

    const server = createServer({ key: leafKeyPem, cert: leafCertPem }, (req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('ok');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });

    const address = server.address() as AddressInfo;
    const httpsModule = await import('node:https');

    try {
      await expect(
        new Promise<string>((resolve, reject) => {
          const req = httpsModule.get(
            {
              hostname: '127.0.0.1',
              port: address.port,
              path: '/',
              agent: defaultAgent.httpsAgent,
            },
            (res) => {
              let body = '';
              res.on('data', (chunk: Buffer) => {
                body += chunk.toString('utf8');
              });
              res.on('end', () => {
                resolve(body);
              });
            },
          );
          req.on('error', reject);
        }),
      ).rejects.toThrow();

      const okBody = await new Promise<string>((resolve, reject) => {
        const req = httpsModule.get(
          {
            hostname: '127.0.0.1',
            port: address.port,
            path: '/',
            agent: customAgent.httpsAgent,
          },
          (res) => {
            let body = '';
            res.on('data', (chunk: Buffer) => {
              body += chunk.toString('utf8');
            });
            res.on('end', () => {
              resolve(body);
            });
          },
        );
        req.on('error', reject);
      });

      expect(okBody).toBe('ok');
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  });

  it('normalizes usernames into the strict database format or returns null', () => {
    expect(normalizeUsername('Alice.Smith')).toBe('alice.smith');
    expect(normalizeUsername('CORP\\Bob_Jones')).toBe('bob_jones');
    expect(normalizeUsername('J\u00f6rg.M\u00fcller@example.com')).toBe('jorg.muller');
    expect(normalizeUsername('  ..John   Doe..  ')).toBe('john.doe');
    expect(normalizeUsername('a'.repeat(40))).toHaveLength(32);
    expect(normalizeUsername('a')).toBeNull();
    expect(normalizeUsername('!!!')).toBeNull();
    expect(normalizeUsername('')).toBeNull();
  });

  it('blocks open redirects and control characters in safeReturnTo', () => {
    expect(safeReturnTo('/settings/people/sso')).toBe('/settings/people/sso');
    expect(safeReturnTo('/dashboards?tab=main')).toBe('/dashboards?tab=main');
    expect(safeReturnTo(undefined)).toBe('/');
    expect(safeReturnTo('')).toBe('/');
    expect(safeReturnTo('//evil.example/path')).toBe('/');
    expect(safeReturnTo('/\\evil.example/path')).toBe('/');
    expect(safeReturnTo('/foo\\bar')).toBe('/');
    expect(safeReturnTo('https://evil.example')).toBe('/');
    expect(safeReturnTo('javascript:alert(1)')).toBe('/');
    expect(safeReturnTo('/ok\r\nSet-Cookie: x=1')).toBe('/');
  });

  it('accepts only PNG, JPEG, and WebP avatars up to 64 KiB and rejects SVG/GIF/oversized', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const webp = Buffer.concat([
      Buffer.from('RIFF', 'ascii'),
      Buffer.from([0x10, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP', 'ascii'),
      Buffer.from('VP8 ', 'ascii'),
    ]);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
    const gif = Buffer.from('GIF89a\x01\x00\x01\x00', 'binary');
    const bmp = Buffer.from('BM\x00\x00\x00\x00\x00\x00', 'binary');
    const xml = Buffer.from('<?xml version="1.0"?><svg></svg>', 'utf8');
    const oversizedPng = Buffer.concat([png, Buffer.alloc(AVATAR_MAXIMUM_BYTES)]);

    expect(validateLdapAvatar(png)?.mime).toBe('image/png');
    expect(validateLdapAvatar(jpeg)?.mime).toBe('image/jpeg');
    expect(validateLdapAvatar(webp)?.mime).toBe('image/webp');
    expect(validateLdapAvatar(svg)).toBeNull();
    expect(validateLdapAvatar(gif)).toBeNull();
    expect(validateLdapAvatar(bmp)).toBeNull();
    expect(validateLdapAvatar(xml)).toBeNull();
    expect(validateLdapAvatar(Buffer.alloc(0))).toBeNull();
    expect(validateLdapAvatar(oversizedPng)).toBeNull();
  });
});
