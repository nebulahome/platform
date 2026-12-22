/**
 * Taking secrets out of a line that is already written.
 *
 * `redaction.ts` keeps them out as our own services write; this is the second pass, over
 * everything: what a library printed, what a package or Postgres wrote, a secret under a name or
 * at a depth pino was not told about. `logger` runs it on every line before the line goes
 * anywhere.
 *
 * It knows a secret by the name it is under and by its shape. A password in the middle of a
 * sentence has neither, and gets through: nothing that shows a line may promise otherwise.
 */
import { REDACTION_PLACEHOLDER } from './redaction.js';

/**
 * Parts of the names secrets are kept under, in any case. By part, because the same secret is
 * `password`, `apiKey` and `access_token` depending on who wrote it.
 */
const SECRET_NAMES = [
  'password',
  'passwd',
  'secret',
  'token',
  'apikey',
  'api_key',
  'credential',
  'authorization',
  'cookie',
  'jwt',
  'privatekey',
  'private_key',
  'sessionid',
];

/** What a secret looks like inside a text, and what stays of it. */
const SECRET_SHAPES: readonly (readonly [RegExp, string])[] = [
  // A signed token: three parts, the first of which always starts the same way.
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/gu, REDACTION_PLACEHOLDER],
  // With a digit or its padding in it: "Basic settings" is not one.
  [/\b(Bearer|Basic)\s+(?=[\w.~+/-]*[\d=])[\w.~+/-]{6,}=*/giu, `$1 ${REDACTION_PLACEHOLDER}`],
  // `scheme://user:password@host`.
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)[^\s@/]+@/giu, `$1${REDACTION_PLACEHOLDER}@`],
  // `password=…`, `"token": "…"`. Not what follows is itself a word of the sentence: a value only.
  [
    /\b((?:[\w-]*(?:password|passwd|secret|token|api[_-]?key))["']?\s*[=:]\s*["']?)[^\s"',;&]+/giu,
    `$1${REDACTION_PLACEHOLDER}`,
  ],
  // Postgres quotes the row it refused, which can be a person's password hash: all of it, over
  // several lines too, up to what it says next.
  [/(Failing row contains \()[\s\S]*?(\)\.?(?=\n[A-Z]+: |$))/gu, `$1${REDACTION_PLACEHOLDER}$2`],
];

/**
 * Whether a name is one a secret tends to be kept under.
 *
 * @param name - A key of an object.
 * @returns True when it contains one of the names, in any case.
 */
export function looksSecret(name: string): boolean {
  const lower = name.toLowerCase();

  return SECRET_NAMES.some((secret) => lower.includes(secret));
}

/**
 * Takes out of a text what has the shape of a secret.
 *
 * @param text - The text.
 * @returns It, without.
 */
export function maskText(text: string): string {
  return SECRET_SHAPES.reduce((masked, [shape, kept]) => masked.replace(shape, kept), text);
}

/**
 * Takes the secrets out of a value, at any depth: by the name each is under, and by its shape.
 *
 * @param value - What a line carries.
 * @returns A copy, without.
 */
export function maskValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return maskText(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => maskValue(item));
  }

  if (typeof value !== 'object' || value === null) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [
      name,
      // An empty one says something - there was no password - and hides nothing.
      looksSecret(name) && inner !== null && inner !== '' && typeof inner !== 'boolean'
        ? REDACTION_PLACEHOLDER
        : maskValue(inner),
    ]),
  );
}
