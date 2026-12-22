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

/** The same names as they stand in a text, where a word may be cut with a dash too. */
const NAMES_IN_TEXT = SECRET_NAMES.map((name) => name.replaceAll('_', '[_-]?')).join('|');

/**
 * What a value under such a name looks like: all of a quoted one, spaces included, its quotes
 * escaped or not; else up to a space, or to the comma before the next name. Two characters at
 * least, and not the word for nothing.
 */
const VALUE = [
  String.raw`\\"(?:(?!\\")[^\r\n])*(?:\\")?`,
  String.raw`"(?:[^"\\\r\n]|\\.)*"?`,
  String.raw`'(?:[^'\\\r\n]|\\.)*'?`,
  String.raw`(?!(?:null|true|false|undefined)\b)(?:[^\s"',;&]|,(?!\s|$|[\w-]{1,40}[=:])){2,}`,
].join('|');

/**
 * What a secret looks like inside a text, and what stays of it.
 *
 * Whoever writes a line chooses its text, so each of these reads a text once: nothing in them
 * repeats without a bound from every place it could start at. `masking.test.ts` times them.
 */
const SECRET_SHAPES: readonly (readonly [RegExp, string])[] = [
  // Postgres quotes the row it refused, which can be a person's password hash: all of it, over
  // several lines too, up to what it says next.
  [
    /Failing row contains \((?:(?!\n[A-Z]{2,12}: )[\s\S])*/gu,
    `Failing row contains (${REDACTION_PLACEHOLDER})`,
  ],
  // A signed token: three parts, the first of which always starts the same way.
  [/(?<![\w-])eyJ[\w-]+\.[\w-]+\.[\w-]+/gu, REDACTION_PLACEHOLDER],
  // With a digit or its padding in it: "Basic settings" is not one.
  [/\b(Bearer|Basic)\s+(?=[\w.~+/-]*[\d=])[\w.~+/-]{6,}=*/giu, `$1 ${REDACTION_PLACEHOLDER}`],
  // `scheme://user:password@host`.
  [
    /((?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@]{0,256}:)[^\s@/]{1,1024}@/giu,
    `$1${REDACTION_PLACEHOLDER}@`,
  ],
  // The two headers, whose value is the rest of the line.
  [
    /((?:cookie|authorization)\\?["']?\s{0,4}[=:]\s{0,4}\\?["']?)[^\r\n"'\\]+/giu,
    `$1${REDACTION_PLACEHOLDER}`,
  ],
  // `password=…`, `"token": "…"`. Not what follows is itself a word of the sentence: a value only.
  [
    new RegExp(String.raw`((?:${NAMES_IN_TEXT})s?\\?["']?\s{0,4}[=:]\s{0,4})(?:${VALUE})`, 'giu'),
    `$1${REDACTION_PLACEHOLDER}`,
  ],
];

/** How deep a value is looked into. Nothing worth reading is further down, and a stack ends. */
const DEPTH_LIMIT = 16;

/** What stands for what is further down. */
const TOO_DEEP = '[too deep]';

/** What the database stores in no text: a NUL, and half of a character. */
// eslint-disable-next-line no-control-regex -- the character is what is looked for
const UNSTORABLE = /[\u0000\p{Cs}]/gu;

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
 * Takes out of a text what has the shape of a secret, and what no database can store.
 *
 * @param text - The text.
 * @returns It, without.
 */
export function maskText(text: string): string {
  return SECRET_SHAPES.reduce(
    (masked, [shape, kept]) => masked.replace(shape, kept),
    text.replace(UNSTORABLE, ''),
  );
}

/**
 * Takes the secrets out of a value, at any depth: by the name each is under, and by its shape.
 *
 * @param value - What a line carries.
 * @param depth - How deep it already is.
 * @returns A copy, without.
 */
export function maskValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    return maskText(value);
  }

  if (typeof value !== 'object' || value === null) {
    return value;
  }

  if (depth === DEPTH_LIMIT) {
    return TOO_DEEP;
  }

  if (Array.isArray(value)) {
    return value.map((item) => maskValue(item, depth + 1));
  }

  return Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [
      name.replace(UNSTORABLE, ''),
      // An empty one says something - there was no password - and hides nothing.
      looksSecret(name) && inner !== null && inner !== '' && typeof inner !== 'boolean'
        ? REDACTION_PLACEHOLDER
        : maskValue(inner, depth + 1),
    ]),
  );
}
