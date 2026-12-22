/**
 * The logging severity scale, shared by the logger, the configuration schemas and the bus.
 *
 * This lives in `contracts` rather than in `logging` because a level is part of two contracts
 * at once: it is what `history.logs` keeps for each line, and it is the value of the `LOG_LEVEL`
 * environment variable. Both must agree with what the logger accepts, so all three read the list
 * from here.
 *
 * Semantics of each level are defined in RULES.md 10.2.
 */

/**
 * Every severity, ordered from most to least severe.
 *
 * The order is meaningful: the index of a level is its threshold rank, so a service configured
 * at `warn` emits everything at or before index 2.
 */
export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const;

/** A single logging severity. */
export type LogLevel = (typeof LOG_LEVELS)[number];

/** A level's word, in the spellings programs use. */
const LEVEL_WORDS: Readonly<Record<string, LogLevel>> = {
  fatal: 'fatal',
  panic: 'fatal',
  crit: 'error',
  critical: 'error',
  err: 'error',
  error: 'error',
  warn: 'warn',
  warning: 'warn',
  notice: 'info',
  info: 'info',
  information: 'info',
  debug: 'debug',
  trace: 'trace',
  verbose: 'debug',
};

/** A level word near the start of a line: `[WARN]`, `] info:`, `ERROR `, `level=debug`. */
const LEVEL_NEAR_START =
  /(?:^|[\s[\]|:(])(?:level=)?(fatal|panic|crit(?:ical)?|err(?:or)?|warn(?:ing)?|notice|info(?:rmation)?|debug|trace|verbose)(?=$|[\s\]:|,)])/iu;

/** How far into a line its level is looked for: further on, the word is part of the sentence. */
const LEVEL_WITHIN = 64;

/**
 * A level, from a word.
 *
 * @param word - The word, in any case.
 * @returns The level, or null for a word that is none.
 */
export function logLevelOfWord(word: string): LogLevel | null {
  return LEVEL_WORDS[word.toLowerCase()] ?? null;
}

/**
 * The level a line of plain text says it has. The Log tab and `logger` both read it here, so a
 * line has one level wherever it is shown.
 *
 * @param line - The line, without escape codes.
 * @returns The level, or null when it says none.
 */
export function logLevelInLine(line: string): LogLevel | null {
  const near = LEVEL_NEAR_START.exec(line.slice(0, LEVEL_WITHIN));

  return near?.[1] === undefined ? null : logLevelOfWord(near[1]);
}
