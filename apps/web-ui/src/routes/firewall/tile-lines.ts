/**
 * What the firewall tiles say: the one line under each number, and the time of a chart's bucket.
 * Pure, so the table of cases (PLAN_FRONTEND_KIT.md §8.4) and the four periods' formats are tested
 * without drawing anything.
 */
import type { FirewallPeriod } from '@nebulahome/contracts';

import { dateTimeFormat } from '@/i18n/formatters';

/** The line under a tile's number. */
export type TileLine =
  /** "6% more than the period before"; `percent` is never 0. */
  | { readonly kind: 'change'; readonly percent: number; readonly isMore: boolean }
  /** "Same as the period before". */
  | { readonly kind: 'same' }
  /** Nothing in this period: the tile's own sentence. */
  | { readonly kind: 'zero' }
  /** Nothing in the period before, so nothing to compare with. */
  | { readonly kind: 'noBefore' }
  /** The computer does not count bytes. */
  | { readonly kind: 'notMeasured' };

/**
 * The line for a tile.
 *
 * @param now - This period's total.
 * @param before - The period before's.
 * @param isMeasured - Whether the computer counts it at all (only the data tile can say no).
 * @returns What to say.
 */
export function tileLine(now: number, before: number, isMeasured = true): TileLine {
  if (!isMeasured) {
    return { kind: 'notMeasured' };
  }

  if (now === 0) {
    return { kind: 'zero' };
  }

  if (before === 0) {
    return { kind: 'noBefore' };
  }

  const percent = Math.round(((now - before) / before) * 100);

  return percent === 0
    ? { kind: 'same' }
    : { kind: 'change', percent: Math.abs(percent), isMore: percent > 0 };
}

/**
 * A clock time, as the period writes them: midnight at the end of a bucket is 24:00.
 *
 * @param at - The moment.
 * @param isEnd - Whether it closes a bucket.
 * @returns "20:30", "24:00".
 */
function clock(at: Date, isEnd: boolean): string {
  const text = dateTimeFormat({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

  return isEnd && at.getHours() === 0 && at.getMinutes() === 0 ? '24:00' : text;
}

/**
 * The time a chart's bucket covers, written for its period: "20:30 – 21:00" for an hour or a day,
 * "Sun, Nov 29, 18:00 – 24:00" for a week, "29 Nov" for a month. The last bucket is still running, so
 * it ends with the word for now.
 *
 * @param at - Where the bucket starts.
 * @param bucketSeconds - How long it is.
 * @param period - The period shown.
 * @param isLast - Whether it is the bucket under way.
 * @param now - The word for now: "now".
 * @returns The span.
 */
export function bucketSpan(
  at: Date,
  bucketSeconds: number,
  period: FirewallPeriod,
  isLast: boolean,
  now: string,
): string {
  const end = new Date(at.getTime() + bucketSeconds * 1000);
  const until = isLast ? now : clock(end, true);

  if (period === '30d') {
    const day = dateTimeFormat({ day: 'numeric', month: 'short' }).format(at);

    return isLast ? `${day} – ${now}` : day;
  }

  if (period === '7d') {
    // With the month: weekday and day alone read "1 Tue" in English.
    const day = dateTimeFormat({ weekday: 'short', day: 'numeric', month: 'short' }).format(at);

    return `${day}, ${clock(at, false)} – ${until}`;
  }

  return `${clock(at, false)} – ${until}`;
}
