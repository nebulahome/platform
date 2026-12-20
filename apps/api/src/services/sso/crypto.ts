/**
 * Cryptographic, TLS, username, redirect, and avatar-validation primitives for SSO.
 *
 * All randomness comes from Node's CSPRNG (`node:crypto`). Certificate parsing relies on
 * `X509Certificate`, and TLS options always keep peer verification enabled (`rejectUnauthorized:
 * true`) while optionally appending a validated custom Root CA bundle to Node's default roots.
 */
import { X509Certificate, createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Agent as HttpsAgent } from 'node:https';
import { isIP } from 'node:net';
import { rootCertificates, type ConnectionOptions } from 'node:tls';

import {
  AVATAR_MAXIMUM_BYTES,
  SSO_CONVERSION_PASSWORD_LENGTH,
  SSO_CUSTOM_CA_MAX_BYTES,
  SSO_USERNAME_PATTERN,
  ValidationError,
  type AvatarMimeType,
  type CaCertificateInfo,
} from '@nebulahome/contracts';

/** Minimum character length enforced for generated one-time conversion passwords. */
const MIN_ONE_TIME_PASSWORD_LENGTH = 20;

/** Unambiguous uppercase characters for generated one-time passwords. */
const OTP_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Unambiguous lowercase characters for generated one-time passwords. */
const OTP_LOWER = 'abcdefghijkmnpqrstuvwxyz';

/** Unambiguous digit characters for generated one-time passwords. */
const OTP_DIGITS = '23456789';

/** Safe ASCII symbol characters for generated one-time passwords. */
const OTP_SYMBOLS = '!@#$%^&*-_=+?';

/** Combined character alphabet for filling generated one-time passwords. */
const OTP_ALL = `${OTP_UPPER}${OTP_LOWER}${OTP_DIGITS}${OTP_SYMBOLS}`;

/** Pattern matching a single PEM-encoded X.509 certificate block. */
const PEM_CERT_BLOCK_PATTERN =
  /-----BEGIN CERTIFICATE-----[\r\n]+(?:[A-Za-z0-9+/=]+[\r\n]+)+-----END CERTIFICATE-----/gu;

/** Hexadecimal string validation pattern used by {@link safeEqualHex}. */
const HEX_PATTERN = /^[0-9a-f]+$/iu;

/** PNG 8-byte file signature. */
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** JPEG 3-byte file signature. */
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

/** WebP RIFF container prefix signature. */
const WEBP_RIFF_MAGIC = Buffer.from('RIFF', 'ascii');

/** WebP format identifier at byte offset 8. */
const WEBP_FORMAT_MAGIC = Buffer.from('WEBP', 'ascii');

/** Origin placeholder used when verifying relative redirect targets via the URL parser. */
const RELATIVE_BASE_ORIGIN = 'https://nebula.local';

/**
 * Checks whether a string contains any ASCII control character (0x00-0x1f or 0x7f).
 *
 * @param value - Input text to inspect.
 * @returns True when at least one ASCII control character is present.
 */
function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }

  return false;
}

/** Validated TLS configuration and HTTPS agent ready for outbound SSO requests. */
export type SsoTlsAgent = {
  /** TLS connection options usable with `ldapts` (`tlsOptions` / `startTLS`). */
  readonly tlsOptions: ConnectionOptions;

  /** Node HTTPS agent enforcing TLS 1.2+ and peer verification. */
  readonly httpsAgent: HttpsAgent;

  /** Cache key derived from the custom CA bundle, or `'default'` when using system roots only. */
  readonly caFingerprint: string;
};

/** Validated LDAP avatar bytes paired with the MIME type proven by magic bytes. */
export type ValidatedLdapAvatar = {
  /** Raw image bytes, guaranteed non-empty and at most `AVATAR_MAXIMUM_BYTES`. */
  readonly image: Buffer;

  /** MIME type derived strictly from file signature bytes. */
  readonly mime: AvatarMimeType;
};

/**
 * Generates a cryptographically strong random token encoded as base64url.
 *
 * @param bytes - Number of random bytes to generate (defaults to 32).
 * @returns The base64url-encoded token string without padding.
 * @throws {ValidationError} When `bytes` is not a positive safe integer.
 */
export function randomToken(bytes = 32): string {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) {
    throw new ValidationError('Token byte length must be a positive integer', {
      details: { bytes },
    });
  }

  return randomBytes(bytes).toString('base64url');
}

/**
 * Computes the lowercase hexadecimal SHA-256 digest of a UTF-8 string.
 *
 * @param value - Input text to hash.
 * @returns A 64-character lowercase hexadecimal digest.
 */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Compares two hexadecimal strings in constant time.
 *
 * @param left - First hexadecimal string.
 * @param right - Second hexadecimal string.
 * @returns True only when both strings are valid hex of equal length representing the same bytes.
 */
export function safeEqualHex(left: string, right: string): boolean {
  if (
    left.length === 0 ||
    left.length !== right.length ||
    left.length % 2 !== 0 ||
    !HEX_PATTERN.test(left) ||
    !HEX_PATTERN.test(right)
  ) {
    return false;
  }

  const leftBytes = Buffer.from(left, 'hex');
  const rightBytes = Buffer.from(right, 'hex');

  if (leftBytes.length !== rightBytes.length) {
    return false;
  }

  return timingSafeEqual(leftBytes, rightBytes);
}

/**
 * Picks one character uniformly from an alphabet using CSPRNG rejection sampling.
 *
 * @param alphabet - Non-empty ASCII character pool.
 * @returns One randomly chosen character from `alphabet`.
 * @throws {ValidationError} When `alphabet` is empty.
 */
function pickRandomChar(alphabet: string): string {
  if (alphabet.length === 0) {
    throw new ValidationError('Password alphabet cannot be empty');
  }

  const char = alphabet[randomInt(alphabet.length)];

  if (char === undefined) {
    throw new ValidationError('Failed to sample password character');
  }

  return char;
}

/**
 * Generates a unique CSPRNG one-time password for SSO unlink or turn-off conversion.
 *
 * Guarantees at least one uppercase letter, one lowercase letter, one digit, and one symbol,
 * using unambiguous characters and Fisher-Yates shuffling via `crypto.randomInt`.
 *
 * @param length - Desired password length (minimum 20, defaults to `SSO_CONVERSION_PASSWORD_LENGTH`).
 * @returns The generated password string.
 * @throws {ValidationError} When `length` is below 20 or not a safe integer.
 */
export function generateOneTimePassword(length = SSO_CONVERSION_PASSWORD_LENGTH): string {
  if (!Number.isSafeInteger(length) || length < MIN_ONE_TIME_PASSWORD_LENGTH) {
    throw new ValidationError(
      `One-time password length must be at least ${String(MIN_ONE_TIME_PASSWORD_LENGTH)} characters`,
      { details: { minimumLength: MIN_ONE_TIME_PASSWORD_LENGTH } },
    );
  }

  const chars: string[] = [
    pickRandomChar(OTP_UPPER),
    pickRandomChar(OTP_LOWER),
    pickRandomChar(OTP_DIGITS),
    pickRandomChar(OTP_SYMBOLS),
  ];

  while (chars.length < length) {
    chars.push(pickRandomChar(OTP_ALL));
  }

  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    const current = chars[index];
    const target = chars[swapIndex];

    if (current !== undefined && target !== undefined) {
      chars[index] = target;
      chars[swapIndex] = current;
    }
  }

  return chars.join('');
}

/**
 * Extracts individual X.509 certificate blocks from a PEM bundle and rejects non-certificate data.
 *
 * @param pem - Raw PEM bundle string.
 * @returns Non-empty list of PEM certificate blocks.
 * @throws {ValidationError} When the PEM exceeds size bounds, is empty, or contains stray data.
 */
export function extractPemCertificateBlocks(pem: string): string[] {
  const trimmed = pem.trim();

  if (trimmed.length === 0) {
    throw new ValidationError('Custom CA PEM cannot be empty', {
      details: { reason: 'ca_certificate_empty' },
    });
  }

  if (Buffer.byteLength(trimmed, 'utf8') > SSO_CUSTOM_CA_MAX_BYTES) {
    throw new ValidationError('Custom CA PEM exceeds the maximum allowed size', {
      details: { reason: 'ca_certificate_too_large', maximumBytes: SSO_CUSTOM_CA_MAX_BYTES },
    });
  }

  const matches = trimmed.match(PEM_CERT_BLOCK_PATTERN);

  if (matches === null || matches.length === 0) {
    throw new ValidationError('Custom CA must contain valid PEM X.509 certificate blocks', {
      details: { reason: 'ca_certificate_invalid' },
    });
  }

  const remainder = trimmed.replaceAll(PEM_CERT_BLOCK_PATTERN, '').trim();

  if (remainder.length > 0) {
    throw new ValidationError('Custom CA PEM contains unexpected non-certificate content', {
      details: { reason: 'ca_certificate_invalid' },
    });
  }

  return matches;
}

/**
 * Converts a Node `X509Certificate` into the platform's serializable certificate summary.
 *
 * @param cert - Parsed X.509 certificate.
 * @returns Subject, issuer, validity timestamps, and SHA-256 fingerprint.
 */
export function certificateInfoFromX509(cert: X509Certificate): CaCertificateInfo {
  return {
    subject: cert.subject,
    issuer: cert.issuer,
    validFrom: new Date(cert.validFrom),
    validTo: new Date(cert.validTo),
    fingerprintSha256: cert.fingerprint256,
  };
}

/**
 * Parses and validates a custom Root CA PEM bundle, rejecting malformed or expired certificates.
 *
 * @param pem - Raw PEM string holding one or more X.509 CA certificates.
 * @param nowMs - Current epoch timestamp in milliseconds (injectable for tests).
 * @returns Summary metadata for the primary certificate in the bundle.
 * @throws {ValidationError} When the PEM is invalid, contains stray content, or has an expired
 * or not-yet-valid certificate.
 */
export function parseCustomCaPem(pem: string, nowMs = Date.now()): CaCertificateInfo {
  const blocks = extractPemCertificateBlocks(pem);
  const certs: X509Certificate[] = [];

  for (const block of blocks) {
    let cert: X509Certificate;

    try {
      cert = new X509Certificate(block);
    } catch (error: unknown) {
      throw new ValidationError('Custom CA certificate could not be parsed', {
        cause: error,
        details: { reason: 'ca_certificate_invalid' },
      });
    }

    const validFromMs = Date.parse(cert.validFrom);
    const validToMs = Date.parse(cert.validTo);

    if (Number.isNaN(validFromMs) || Number.isNaN(validToMs)) {
      throw new ValidationError('Custom CA certificate has invalid validity dates', {
        details: { reason: 'ca_certificate_invalid' },
      });
    }

    if (validToMs <= nowMs) {
      throw new ValidationError('Custom CA certificate has expired', {
        details: { reason: 'ca_certificate_expired', validTo: new Date(validToMs).toISOString() },
      });
    }

    if (validFromMs > nowMs) {
      throw new ValidationError('Custom CA certificate is not yet valid', {
        details: {
          reason: 'ca_certificate_not_yet_valid',
          validFrom: new Date(validFromMs).toISOString(),
        },
      });
    }

    certs.push(cert);
  }

  const primary = certs[0];

  if (primary === undefined) {
    throw new ValidationError('Custom CA must contain at least one certificate', {
      details: { reason: 'ca_certificate_empty' },
    });
  }

  return certificateInfoFromX509(primary);
}

/**
 * Computes a stable cache key for an optional custom CA PEM bundle.
 *
 * @param customCaPem - Optional custom Root CA PEM string.
 * @returns `'default'` when absent, or the SHA-256 hex digest of the trimmed PEM.
 */
export function caCacheKey(customCaPem?: string | null): string {
  if (customCaPem === undefined || customCaPem === null || customCaPem.trim().length === 0) {
    return 'default';
  }

  return sha256Hex(customCaPem.trim());
}

/**
 * Builds hardened TLS connection options combining system root CAs with an optional custom CA.
 *
 * Certificate verification (`rejectUnauthorized: true`) and TLS 1.2+ are unconditionally enforced.
 *
 * @param customCaPem - Optional custom Root CA PEM bundle.
 * @param hostname - Optional target hostname for SNI and SAN verification (skipped for IP literals).
 * @returns Node TLS connection options.
 * @throws {ValidationError} When `customCaPem` is provided but invalid or expired.
 */
export function buildTlsOptions(customCaPem?: string | null, hostname?: string): ConnectionOptions {
  const hasCustomCa =
    customCaPem !== undefined && customCaPem !== null && customCaPem.trim().length > 0;
  let ca: string[];

  if (hasCustomCa) {
    parseCustomCaPem(customCaPem);
    const customBlocks = extractPemCertificateBlocks(customCaPem);
    ca = [...rootCertificates, ...customBlocks];
  } else {
    ca = [...rootCertificates];
  }

  const options: ConnectionOptions = {
    rejectUnauthorized: true,
    minVersion: 'TLSv1.2',
    ca,
  };

  if (hostname !== undefined && hostname.length > 0 && isIP(hostname) === 0) {
    options.servername = hostname;
  }

  return options;
}

/**
 * Builds a TLS options bundle and matching Node HTTPS agent for outbound SSO traffic.
 *
 * @param customCaPem - Optional custom Root CA PEM bundle.
 * @returns Hardened TLS options, a non-keep-alive HTTPS agent, and a CA cache key.
 * @throws {ValidationError} When `customCaPem` is provided but invalid or expired.
 */
export function buildTlsAgent(customCaPem?: string | null): SsoTlsAgent {
  const tlsOptions = buildTlsOptions(customCaPem);
  const httpsAgent = new HttpsAgent({
    ...tlsOptions,
    keepAlive: false,
  });

  return {
    tlsOptions,
    httpsAgent,
    caFingerprint: caCacheKey(customCaPem),
  };
}

/**
 * Normalizes a provider username or email address into NebulaHome's strict database username format.
 *
 * Strips `DOMAIN\` prefixes and `@domain` suffixes, folds diacritics to ASCII, lowercases, replaces
 * invalid character runs with `.`, trims edge punctuation, and enforces 2-32 characters matching
 * `SSO_USERNAME_PATTERN`.
 *
 * @param raw - Raw username, UPN, `DOMAIN\user`, or email string from the provider.
 * @returns Normalized username, or `null` when the input cannot produce a valid username.
 */
export function normalizeUsername(raw: string): string | null {
  let candidate = raw.trim();

  if (candidate.length === 0) {
    return null;
  }

  const backslashIndex = candidate.lastIndexOf('\\');

  if (backslashIndex !== -1) {
    candidate = candidate.slice(backslashIndex + 1);
  }

  const atIndex = candidate.indexOf('@');

  if (atIndex !== -1) {
    candidate = candidate.slice(0, atIndex);
  }

  candidate = candidate
    .normalize('NFKD')
    .replaceAll(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/gu, '.')
    .replaceAll(/\.{2,}/gu, '.')
    .replaceAll(/^[._-]+|[._-]+$/gu, '');

  if (candidate.length > 32) {
    candidate = candidate.slice(0, 32).replaceAll(/[._-]+$/gu, '');
  }

  return SSO_USERNAME_PATTERN.test(candidate) ? candidate : null;
}

/**
 * Validates a relative post-login return path, preventing open redirects.
 *
 * Accepts only paths beginning with a single `/` and containing no backslashes or ASCII control
 * characters. Everything else collapses to `'/'`.
 *
 * @param raw - Untrusted caller-supplied return path.
 * @returns A validated same-origin relative path, or `'/'`.
 */
export function safeReturnTo(raw: string | undefined): string {
  if (raw === undefined || raw.length === 0) {
    return '/';
  }

  if (hasControlChars(raw)) {
    return '/';
  }

  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\') || raw.includes('\\')) {
    return '/';
  }

  let parsed: URL;

  try {
    parsed = new URL(raw, RELATIVE_BASE_ORIGIN);
  } catch {
    return '/';
  }

  if (parsed.origin !== RELATIVE_BASE_ORIGIN) {
    return '/';
  }

  return raw;
}

/**
 * Validates raw LDAP avatar bytes against size and magic-byte rules.
 *
 * Accepts only PNG, JPEG, and WebP images up to `AVATAR_MAXIMUM_BYTES` (64 KiB). Explicitly
 * rejects SVG, XML, HTML, GIF, BMP, and any unrecognized payload regardless of attribute name.
 *
 * @param buffer - Raw avatar bytes retrieved from `thumbnailPhoto` or `jpegPhoto`.
 * @returns Validated image buffer and detected MIME type, or `null` when rejected.
 */
export function validateLdapAvatar(buffer: Buffer): ValidatedLdapAvatar | null {
  if (buffer.length === 0 || buffer.length > AVATAR_MAXIMUM_BYTES) {
    return null;
  }

  if (buffer.length >= PNG_MAGIC.length && buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    return { image: buffer, mime: 'image/png' };
  }

  if (
    buffer.length >= JPEG_MAGIC.length &&
    buffer.subarray(0, JPEG_MAGIC.length).equals(JPEG_MAGIC)
  ) {
    return { image: buffer, mime: 'image/jpeg' };
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).equals(WEBP_RIFF_MAGIC) &&
    buffer.subarray(8, 12).equals(WEBP_FORMAT_MAGIC)
  ) {
    return { image: buffer, mime: 'image/webp' };
  }

  return null;
}
