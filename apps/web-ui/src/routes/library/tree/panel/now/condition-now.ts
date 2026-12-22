/**
 * Whether a condition holds right now, worked out in the browser from what the house reads (§E8):
 * an entity's state or number from the live readings, the time in the house's zone, the sun where
 * the house stands, an expression over its readings, a group from its members. A NOT turns the
 * answer round. When it cannot tell - no reading yet, no position - the answer is null: Unknown.
 *
 * What the panels show as Holds and Not now; the engine's own check is the one that counts.
 */
import {
  compareNumbers,
  type DAYS_OF_WEEK,
  evaluateAliasExpression,
  isSunPhase,
  numericReadingOf,
  stateTokenOf,
  sunState,
  type AliasBinding,
  type CapabilityState,
  type ConditionNode,
  type EntityMatch,
  type GeoPosition,
  type Target,
} from '@nebulahome/contracts';

/** What the house says now, for a condition to be checked against. */
export type HouseNow = {
  /** What an entity reads now. */
  readonly stateOf: (entityId: string) => CapabilityState | undefined;

  /** Resolves a target to member entities; defaults to the single id for `entity` targets. */
  readonly membersOf?: (target: Target) => readonly { readonly entityId: string }[];

  /** The moment it is. */
  readonly now: Date;

  /** The zone the house's clock keeps. */
  readonly timeZone: string;

  /** Where the house stands; null when nobody has said. */
  readonly position: GeoPosition | null;
};

/**
 * Evaluates a single entity against a state or numeric match.
 *
 * @param match - State or numeric matcher.
 * @param state - Current capability state for the entity.
 * @returns True, false, or null when the reading is unavailable.
 */
export function matchHolds(match: EntityMatch, state: CapabilityState | undefined): boolean | null {
  if (match.kind === 'numeric') {
    const reading = numericReadingOf(state);

    return reading === undefined ? null : compareNumbers(match.operator, reading, match.value);
  }

  const token = stateTokenOf(state);

  return token === undefined ? null : match.states.includes(token);
}

/**
 * Resolves member entity ids from `target` using `house.membersOf` when present.
 *
 * @param target - Target to resolve.
 * @param house - Live house snapshot.
 * @returns Member entity ids.
 */
function targetIdsOf(target: Target, house: HouseNow): readonly string[] {
  if (house.membersOf !== undefined) {
    return house.membersOf(target).map((member) => member.entityId);
  }

  return target.kind === 'entity' ? [target.entityId] : [];
}

/**
 * The weekday and the minutes past midnight of a moment, on the house's clock.
 *
 * @param now - The moment.
 * @param timeZone - The house's zone.
 * @returns The day (`monday`…) and the minutes.
 */
export function clockOf(
  now: Date,
  timeZone: string,
): { readonly day: string; readonly minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  /**
   * One part of the formatted moment.
   *
   * @param type - Which part.
   * @returns Its text.
   */
  const part = (type: string): string => parts.find((each) => each.type === type)?.value ?? '';

  return {
    day: part('weekday').toLowerCase(),
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

/**
 * Minutes past midnight of an `HH:MM` time.
 *
 * @param time - The time.
 * @returns The minutes.
 */
function minutesOf(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return hours * 60 + minutes;
}

/**
 * Whether a leaf or a group holds, before any NOT.
 *
 * @param condition - The condition.
 * @param house - What the house says now.
 * @returns True, false, or null when it cannot tell.
 */
function plainHolds(condition: ConditionNode, house: HouseNow): boolean | null {
  switch (condition.type) {
    case 'entity': {
      const ids = targetIdsOf(condition.target, house);

      if (ids.length === 0) {
        return false;
      }

      if (condition.target.kind === 'entity') {
        return matchHolds(condition.match, house.stateOf(condition.target.entityId));
      }

      const answers = ids.map((id) => matchHolds(condition.match, house.stateOf(id)));
      const decisive = condition.members === 'all' ? false : true;

      if (answers.includes(decisive)) {
        return decisive;
      }

      return answers.includes(null) ? null : !decisive;
    }
    case 'time': {
      const { day, minutes } = clockOf(house.now, house.timeZone);
      const days = condition.days ?? [];
      const isDay = days.length === 0 || days.includes(day as (typeof DAYS_OF_WEEK)[number]);

      if (condition.from === undefined && condition.to === undefined) {
        return isDay;
      }

      const from = minutesOf(condition.from ?? '00:00');
      const to = condition.to === undefined ? 24 * 60 : minutesOf(condition.to);
      const isInside =
        from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to;

      return isDay && isInside;
    }
    case 'sun': {
      return house.position === null
        ? null
        : isSunPhase(
            {
              phase: condition.phase,
              ...(condition.elevation === undefined ? {} : { elevation: condition.elevation }),
              ...(condition.period === undefined ? {} : { period: condition.period }),
            },
            sunState(house.now, house.position),
          );
    }
    case 'expression': {
      const bindings = new Map<string, AliasBinding>();

      for (const [name, entityId] of Object.entries(condition.variables ?? {})) {
        const reading = numericReadingOf(house.stateOf(entityId));

        if (reading === undefined) {
          return null;
        }

        bindings.set(name, reading);
      }

      const result = evaluateAliasExpression(condition.expression, bindings);

      if (!result.ok) {
        return null;
      }

      return typeof result.value === 'number'
        ? result.value !== 0
        : typeof result.value === 'string'
          ? result.value.length > 0
          : result.value;
    }
    case 'and':
    case 'or': {
      const answers = condition.conditions.map((member) => conditionHolds(member, house));
      const decisive = condition.type === 'and' ? false : true;

      if (answers.includes(decisive)) {
        return decisive;
      }

      return answers.includes(null) ? null : !decisive;
    }
  }
}

/**
 * Whether a condition holds now, its NOT applied.
 *
 * @param condition - The condition.
 * @param house - What the house says now.
 * @returns True, false, or null when it cannot tell.
 */
export function conditionHolds(condition: ConditionNode, house: HouseNow): boolean | null {
  const answer = plainHolds(condition, house);

  return answer === null || condition.isNot !== true ? answer : !answer;
}

/**
 * Whether every condition of a list holds now: an empty list does.
 *
 * @param conditions - The list.
 * @param house - What the house says now.
 * @returns True, false, or null when it cannot tell.
 */
export function allHold(conditions: readonly ConditionNode[], house: HouseNow): boolean | null {
  return plainHolds({ type: 'and', conditions: [...conditions] }, house);
}
