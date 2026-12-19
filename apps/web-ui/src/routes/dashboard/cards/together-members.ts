/**
 * What a together card says as one over its members: spread, day roll-up, and row truncation.
 * Membership itself is resolved through `@nebulahome/contracts`'s `membersOf(card.target, house)`.
 */
import type {
  CapabilityState,
  EntityView,
  JsonObject,
  StateHistoryPoint,
} from '@nebulahome/contracts';

import { activityShares } from '@/dashboard/activity';
import { stateSegments } from '@/library/history-series';
import type { OnOffDay } from '@/routes/dashboard/cards/on-off-day';
import type { CardHistory } from '@/routes/dashboard/cards/use-card-history';

/** One member, as the card reads it. */
export type TogetherMember = {
  /** The entity. */
  readonly entity: EntityView;

  /** Its state now, capability by capability. */
  readonly state: CapabilityState;

  /** Whether it can be reached: one that cannot is left out of the count and named apart. */
  readonly isAvailable: boolean;

  /** Whether this person may command it, and it takes commands at all. */
  readonly canControl: boolean;

  /** When its state last arrived: a new report is its answer to a command. */
  readonly reportedAt: number | null;

  /** When its state last changed. */
  readonly changedAt: Date | null;
};

/** The lowest, the highest and the average of some values. */
export type Spread = { readonly min: number; readonly max: number; readonly average: number };

/**
 * The lowest, the highest and the average of some values.
 *
 * @param values - The values.
 * @returns Them, or null for none.
 */
export function spreadOf(values: readonly number[]): Spread | null {
  if (values.length === 0) {
    return null;
  }

  return {
    min: Math.min(...values),
    max: Math.max(...values),
    average: values.reduce((sum, value) => sum + value, 0) / values.length,
  };
}

/** One member's day, to put together with the others'. */
export type MemberDay = {
  /** Its changes over the day. */
  readonly history: CardHistory<StateHistoryPoint>;

  /** Its state now, for a day with no change. */
  readonly state: JsonObject | null;

  /** Whether it can be reached now. */
  readonly isAvailable: boolean;
};

/** How many blocks a day is drawn as. */
const HOURS = 24;

/**
 * The members' day as one: an hour is lit when any member was on in it, and the time on is the
 * time at least one was on - two lamps on together count once.
 *
 * @param days - Each member's day.
 * @returns The day, or undefined for no member.
 */
export function groupDay(days: readonly MemberDay[]): OnOffDay | undefined {
  const window = days[0]?.history.window;

  if (window === undefined) {
    return undefined;
  }

  const spans = days
    .flatMap(({ history, state, isAvailable }) =>
      stateSegments(history.points, history.window, { state, isAvailable }, () => ''),
    )
    .filter((segment) => segment.isActive)
    .sort((a, b) => a.from - b.from);
  const merged: { from: number; to: number; isActive: true }[] = [];

  for (const span of spans) {
    const last = merged.at(-1);

    if (last !== undefined && span.from <= last.to) {
      last.to = Math.max(last.to, span.to);
    } else {
      merged.push({ from: span.from, to: span.to, isActive: true });
    }
  }

  return {
    hours: activityShares(merged, window, HOURS).map((share) => share > 0),
    onMs: merged.reduce((sum, span) => sum + (span.to - span.from), 0),
  };
}

/**
 * Splits the members a list has room for: all of them, or one row fewer and "and 2 more" in the
 * last row.
 *
 * @param members - The members, in the order they are listed.
 * @param rows - How many rows there are.
 * @returns The ones listed, and how many are left over.
 */
export function rowsOf<TMember>(
  members: readonly TMember[],
  rows: number,
): { readonly shown: readonly TMember[]; readonly more: number } {
  if (members.length <= rows) {
    return { shown: members, more: 0 };
  }

  return { shown: members.slice(0, rows - 1), more: members.length - (rows - 1) };
}
