/**
 * The colour of a status dot, for each tone a pill or a dot can take. One table, so a pill's dot
 * and a dot alone never drift apart.
 */
export const TONE_DOT = {
  neutral: 'bg-foreground-subtle',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  accent: 'bg-primary',
  cyan: 'bg-cyan',
} as const;

/** A tone a dot can take. */
export type DotTone = keyof typeof TONE_DOT;
