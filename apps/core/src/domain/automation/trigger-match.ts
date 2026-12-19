/**
 * Whether something that just happened wakes an automation.
 *
 * Something happening is an event: an entity changed, a time or sun trigger's moment came, a hold
 * ran its course, or somebody asked. Each trigger reacts to an event by firing, by starting or
 * cancelling a hold (an entity trigger with "for at least"), or not at all. The triggers are a
 * list and any one of them wakes the automation; a trigger turned off reacts to nothing.
 *
 * **Coming back is not a change.** A device that drops off the network and returns did not turn
 * on; an entity going to or from `unavailable` fires only a trigger that names `unavailable`. An
 * event entity's last event, repeated as it was when its hub reconnects, is not a new one.
 *
 * Pure: the state of the house and the clock come in through the context.
 */
import {
  isBlockEnabled,
  numericReadingOf,
  stateTokenOf,
  QUIET_TIME_ENTITY_ID,
  STATE_TOKEN_UNAVAILABLE,
  SUN_ELEVATION_ENTITY_ID,
  type AutomationRunTrigger,
  type AutomationTrigger,
  type ComparisonOperator,
  type EntityChange,
  type EntityState,
  type Target,
} from '@nebulahome/contracts';

/**
 * Builds the composite map key for a pending trigger hold.
 *
 * @param path - Trigger leaf path.
 * @param entityId - Member entity id.
 * @returns Composite hold key.
 */
export function holdKeyOf(path: string, entityId: string): string {
  return `${path}|${entityId}`;
}

/** Something that happened. */
export type TriggerEvent =
  | {
      readonly kind: 'state';
      readonly entityId: string;
      readonly previous: EntityState | undefined;
      readonly current: EntityState;
    }
  | {
      readonly kind: 'time';
      readonly path: string;

      /** For a calendar trigger: the event whose edge came. */
      readonly calendar?: Pick<AutomationRunTrigger, 'eventId' | 'eventTitle' | 'occurrenceStart'>;
    }
  | {
      readonly kind: 'hold';
      readonly path: string;
      readonly entityId: string;

      /** The token the entity was held in, which it must still be in. */
      readonly expectToken?: string | undefined;
    }
  | { readonly kind: 'manual' };

/** What the triggers can see of the house. */
export type TriggerContext = {
  /** The live state of an entity. */
  readonly stateOf: (entityId: string) => EntityState | undefined;

  /** Resolves a target to its current member entity ids. */
  readonly membersOf: (target: Target) => readonly string[];

  /** Now. */
  readonly now: Date;
};

/** A trigger and where it sits: `triggers.1`, or `then.2.trigger` for a wait. */
export type TriggerLeafRef = {
  readonly path: string;
  readonly leaf: AutomationTrigger;
};

/** A hold to start: fire this trigger after `ms` if it is still satisfied then. */
export type HoldIntent = {
  readonly path: string;
  readonly entityId: string;
  readonly ms: number;

  /** The state token the entity must still be in, for a state change. */
  readonly expectToken?: string | undefined;
};

/** What an event did to the triggers. */
export type TriggerReaction = {
  /** The trigger that woke the automation, or null. */
  readonly fired: AutomationRunTrigger | null;

  /** Holds to start. */
  readonly holds: readonly HoldIntent[];

  /** Composite hold keys (`${path}|${entityId}`) to cancel: the entity left its held state. */
  readonly cancels: readonly string[];
};

/** An entity trigger, waiting for a state. */
type EntityTrigger = Extract<AutomationTrigger, { type: 'entity' }>;

/** A device event trigger. */
type EventTrigger = Extract<AutomationTrigger, { type: 'event' }>;

/**
 * Lists the triggers that are on, with their paths.
 *
 * A trigger turned off keeps its place - its path is its index in the document, so the editor
 * can point at it - and is simply not listed.
 *
 * @param triggers - The automation's triggers.
 * @param path - Where the list is.
 * @returns The triggers that are on, in document order.
 */
export function triggerLeaves(
  triggers: readonly AutomationTrigger[],
  path = 'triggers',
): TriggerLeafRef[] {
  return triggers.flatMap((leaf, index) =>
    isBlockEnabled(leaf) ? [{ path: `${path}.${String(index)}`, leaf }] : [],
  );
}

/**
 * The entities a list of triggers watches.
 *
 * A sun trigger waiting for the elevation to change watches the sun's elevation entity, which is
 * how it hears the change.
 *
 * @param triggers - The triggers.
 * @param membersOf - Resolves a target to its current member entity ids.
 * @returns Each entity once.
 */
export function entitiesOfTriggers(
  triggers: readonly AutomationTrigger[],
  membersOf: (target: Target) => readonly string[],
): string[] {
  const found = new Set<string>();

  for (const { leaf } of triggerLeaves(triggers)) {
    if (leaf.type === 'entity') {
      for (const entityId of membersOf(leaf.target)) {
        found.add(entityId);
      }
    } else if (leaf.type === 'event' && leaf.target !== undefined) {
      for (const entityId of membersOf(leaf.target)) {
        found.add(entityId);
      }
    } else if (leaf.type === 'sun' && leaf.event === 'elevation_changed') {
      found.add(SUN_ELEVATION_ENTITY_ID);
    }
  }

  return [...found];
}

/**
 * Whether a list of triggers waits for a device event from any entity, so hears every event entity.
 *
 * @param triggers - The triggers.
 * @returns True when one names no target.
 */
export function watchesAnyEvent(triggers: readonly AutomationTrigger[]): boolean {
  return triggerLeaves(triggers).some(
    ({ leaf }) => leaf.type === 'event' && leaf.target === undefined,
  );
}

/**
 * The entities time triggers read their time of day from - the quiet trigger's is the quietest
 * time - so that when one changes, the trigger is armed again for its new time, never fired.
 *
 * @param triggers - The triggers.
 * @returns Each entity once.
 */
export function timeEntitiesOfTriggers(triggers: readonly AutomationTrigger[]): string[] {
  const found = new Set<string>();

  for (const { leaf } of triggerLeaves(triggers)) {
    if (leaf.type === 'time' && leaf.at.kind === 'entity') {
      found.add(leaf.at.entityId);
    } else if (leaf.type === 'quiet') {
      found.add(QUIET_TIME_ENTITY_ID);
    }
  }

  return [...found];
}

/**
 * Compares two numbers the way a block says.
 *
 * @param operator - How.
 * @param left - The reading.
 * @param right - The threshold.
 * @returns The comparison.
 */
export function compare(operator: ComparisonOperator, left: number, right: number): boolean {
  switch (operator) {
    case 'lt': {
      return left < right;
    }
    case 'lte': {
      return left <= right;
    }
    case 'gt': {
      return left > right;
    }
    case 'gte': {
      return left >= right;
    }
    case 'eq': {
      return left === right;
    }
    case 'neq': {
      return left !== right;
    }
  }
}

/**
 * The token of a state, unavailable included.
 *
 * @param state - The entity's state, or undefined.
 * @returns Its token.
 */
function tokenOf(state: EntityState | undefined): string | undefined {
  return state === undefined ? undefined : stateTokenOf(state.state, state.isAvailable);
}

/**
 * Whether a trigger's from or to accepts a token. Absent, null or empty means any - except
 * `unavailable`, which only a trigger naming it accepts.
 *
 * @param wanted - What the trigger asks for.
 * @param token - What the entity was or is.
 * @returns True when it matches.
 */
function accepts(wanted: string | null | undefined, token: string | undefined): boolean {
  if (wanted === undefined || wanted === null || wanted === '') {
    return token !== STATE_TOKEN_UNAVAILABLE;
  }

  return wanted === token;
}

/**
 * Whether a numeric change's comparison holds for a state.
 *
 * @param change - The comparison.
 * @param state - The entity's state.
 * @returns True when it holds, false when it does not or there is no reading.
 */
function numericHolds(
  change: Extract<EntityChange, { kind: 'numeric' }>,
  state: EntityState | undefined,
): boolean {
  if (state?.isAvailable !== true) {
    return false;
  }

  const reading = numericReadingOf(state.state);

  return reading !== undefined && compare(change.operator, reading, change.value);
}

/**
 * Whether a trigger has held its state long enough, judged by when the entity last changed.
 *
 * @param state - The entity's state.
 * @param forMs - How long it must have held.
 * @param now - Now.
 * @returns True when long enough.
 */
function hasHeld(state: EntityState, forMs: number | null | undefined, now: Date): boolean {
  return (forMs ?? 0) <= 0 || now.getTime() - state.lastChanged.getTime() >= (forMs ?? 0);
}

/**
 * Whether one member satisfies an entity trigger right now.
 *
 * @param leaf - The entity trigger.
 * @param entityId - The member entity id.
 * @param context - The house.
 * @returns True when that member holds now.
 */
function entityMemberHoldsNow(
  leaf: EntityTrigger,
  entityId: string,
  context: TriggerContext,
): boolean {
  const state = context.stateOf(entityId);

  if (state === undefined) {
    return false;
  }

  if (leaf.change.kind === 'numeric') {
    return numericHolds(leaf.change, state) && hasHeld(state, leaf.forMs, context.now);
  }

  return tokenOf(state) === leaf.change.to && hasHeld(state, leaf.forMs, context.now);
}

/**
 * Whether what an entity trigger waits for holds right now - for a test from the editor.
 *
 * A state change with a `to` holds while any member is in that state (for long enough); a number
 * while any member satisfies the comparison. A change to any state, and every other kind of
 * trigger, is an instant rather than a condition: null.
 *
 * @param leaf - The trigger.
 * @param context - The house.
 * @returns Whether it holds now, or null when the question does not apply.
 */
export function triggerHoldsNow(leaf: AutomationTrigger, context: TriggerContext): boolean | null {
  if (leaf.type !== 'entity') {
    return null;
  }

  if (
    leaf.change.kind === 'state' &&
    (leaf.change.to === undefined || leaf.change.to === null || leaf.change.to === '')
  ) {
    return null;
  }

  return context
    .membersOf(leaf.target)
    .some((entityId) => entityMemberHoldsNow(leaf, entityId, context));
}

/** How one trigger reacted to an event. */
type LeafReaction = {
  readonly fires: AutomationRunTrigger | null;
  readonly hold?: HoldIntent;
  readonly cancel?: string;
};

/** A trigger that did nothing. */
const NOTHING: LeafReaction = { fires: null };

/**
 * How an entity trigger waiting for a state reacts to a change of its entity.
 *
 * @param ref - The trigger and its path.
 * @param leaf - The trigger.
 * @param change - What it waits for.
 * @param event - The change.
 * @returns Its reaction.
 */
function reactState(
  ref: TriggerLeafRef,
  leaf: EntityTrigger,
  change: Extract<EntityChange, { kind: 'state' }>,
  event: Extract<TriggerEvent, { kind: 'state' }>,
): LeafReaction {
  const was = tokenOf(event.previous);
  const now = tokenOf(event.current);
  const wantsHold = (leaf.forMs ?? 0) > 0;

  const key = holdKeyOf(ref.path, event.entityId);
  // Whatever else happens, a hold whose entity has left the state it was held in is over.
  const cancel = wantsHold && !accepts(change.to, now);

  if (event.previous === undefined || was === now || now === undefined) {
    return cancel ? { fires: null, cancel: key } : NOTHING;
  }

  if (!accepts(change.from, was) || !accepts(change.to, now)) {
    return cancel ? { fires: null, cancel: key } : NOTHING;
  }

  if (wantsHold) {
    return {
      fires: null,
      cancel: key,
      hold: { path: ref.path, entityId: event.entityId, ms: leaf.forMs ?? 0, expectToken: now },
    };
  }

  return {
    fires: {
      kind: 'entity',
      path: ref.path,
      entityId: event.entityId,
      ...(was === undefined ? {} : { from: was }),
      to: now,
    },
  };
}

/**
 * How an entity trigger waiting for a number reacts: it fires on crossing into the comparison.
 *
 * @param ref - The trigger and its path.
 * @param leaf - The trigger.
 * @param change - The comparison.
 * @param event - The change.
 * @returns Its reaction.
 */
function reactNumeric(
  ref: TriggerLeafRef,
  leaf: EntityTrigger,
  change: Extract<EntityChange, { kind: 'numeric' }>,
  event: Extract<TriggerEvent, { kind: 'state' }>,
): LeafReaction {
  const holdsNow = numericHolds(change, event.current);
  const wantsHold = (leaf.forMs ?? 0) > 0;

  const key = holdKeyOf(ref.path, event.entityId);

  if (!holdsNow) {
    return wantsHold ? { fires: null, cancel: key } : NOTHING;
  }

  // Coming back from unreachable is not crossing a threshold.
  if (event.previous?.isAvailable !== true) {
    return NOTHING;
  }

  if (numericHolds(change, event.previous)) {
    return NOTHING;
  }

  if (wantsHold) {
    return {
      fires: null,
      cancel: key,
      hold: { path: ref.path, entityId: event.entityId, ms: leaf.forMs ?? 0 },
    };
  }

  const value = numericReadingOf(event.current.state);

  return {
    fires: {
      kind: 'entity',
      path: ref.path,
      entityId: event.entityId,
      ...(value === undefined ? {} : { value }),
    },
  };
}

/**
 * How a device event trigger reacts to a change of an event entity: it fires on a new event of its
 * type. An event is new when its moment is: the same type twice is two events, the last one
 * repeated as it was (a hub reconnecting) none.
 *
 * @param ref - The trigger and its path.
 * @param leaf - The trigger.
 * @param event - The change.
 * @returns Its reaction.
 */
function reactEvent(
  ref: TriggerLeafRef,
  leaf: EventTrigger,
  event: Extract<TriggerEvent, { kind: 'state' }>,
): LeafReaction {
  const happened: Record<string, unknown> = event.current.state.event ?? {};
  const at = happened['at'] ?? null;

  if (
    at === null ||
    at === event.previous?.state.event?.at ||
    happened['eventType'] !== leaf.event ||
    !Object.entries(leaf.match ?? {}).every(([key, value]) => happened[key] === value)
  ) {
    return NOTHING;
  }

  return { fires: { kind: 'event', path: ref.path, entityId: event.entityId, event: leaf.event } };
}

/**
 * What a device event trigger says when tested from the editor. An event is an instant, never
 * something that holds, so it tells the last one of its type that came.
 *
 * @param leaf - The trigger.
 * @param state - Its entity's state, or undefined when it names none or it never reported.
 * @returns What to say, or the problem.
 */
export function eventTriggerDetail(
  leaf: EventTrigger,
  state: EntityState | undefined,
): { readonly detail: string } | { readonly problem: string } {
  if (leaf.target === undefined) {
    return { detail: `Fires each time any entity reports ${leaf.event}` };
  }

  if (state === undefined) {
    return { detail: 'The entity has not reported yet' };
  }

  const last = state.state.event;

  if (last === undefined) {
    return { problem: 'The entity reports no events' };
  }

  return last.at === null
    ? { detail: 'No event has come from it yet' }
    : { detail: `Its last event: ${last.eventType ?? 'unknown'} at ${last.at}` };
}

/**
 * How a trigger whose hold ran its course reacts: it fires if it is still satisfied.
 *
 * @param ref - The trigger and its path.
 * @param event - The hold that ran its course.
 * @param context - The house.
 * @returns Its reaction.
 */
function reactHold(
  ref: TriggerLeafRef,
  event: Extract<TriggerEvent, { kind: 'hold' }>,
  context: TriggerContext,
): LeafReaction {
  const { leaf } = ref;

  if (leaf.type !== 'entity' || !context.membersOf(leaf.target).includes(event.entityId)) {
    return NOTHING;
  }

  const state = context.stateOf(event.entityId);

  if (leaf.change.kind === 'state') {
    const token = tokenOf(state);
    const isStill =
      token !== undefined &&
      accepts(leaf.change.to, token) &&
      (event.expectToken === undefined || event.expectToken === token);

    return isStill
      ? { fires: { kind: 'entity', path: ref.path, entityId: event.entityId, to: token } }
      : NOTHING;
  }

  const value = state === undefined ? undefined : numericReadingOf(state.state);

  return numericHolds(leaf.change, state)
    ? {
        fires: {
          kind: 'entity',
          path: ref.path,
          entityId: event.entityId,
          ...(value === undefined ? {} : { value }),
        },
      }
    : NOTHING;
}

/**
 * How one trigger reacts to an event.
 *
 * @param ref - The trigger and its path.
 * @param event - What happened.
 * @param context - The house.
 * @returns Its reaction.
 */
function react(ref: TriggerLeafRef, event: TriggerEvent, context: TriggerContext): LeafReaction {
  const { leaf } = ref;

  switch (event.kind) {
    case 'state': {
      if (leaf.type === 'entity' && context.membersOf(leaf.target).includes(event.entityId)) {
        return leaf.change.kind === 'state'
          ? reactState(ref, leaf, leaf.change, event)
          : reactNumeric(ref, leaf, leaf.change, event);
      }

      if (
        leaf.type === 'event' &&
        (leaf.target === undefined || context.membersOf(leaf.target).includes(event.entityId))
      ) {
        return reactEvent(ref, leaf, event);
      }

      if (
        leaf.type === 'sun' &&
        leaf.event === 'elevation_changed' &&
        event.entityId === SUN_ELEVATION_ENTITY_ID &&
        event.current.isAvailable
      ) {
        const value = numericReadingOf(event.current.state);

        return {
          fires: {
            kind: 'sun',
            path: ref.path,
            event: leaf.event,
            entityId: SUN_ELEVATION_ENTITY_ID,
            ...(value === undefined ? {} : { value }),
          },
        };
      }

      return NOTHING;
    }
    case 'time': {
      if (event.path !== ref.path) {
        return NOTHING;
      }

      if (leaf.type === 'time') {
        return { fires: { kind: 'time', path: ref.path } };
      }

      if (leaf.type === 'quiet') {
        return { fires: { kind: 'quiet', path: ref.path } };
      }

      if (leaf.type === 'calendar') {
        return {
          fires: {
            kind: 'calendar',
            path: ref.path,
            calendarId: leaf.calendarId,
            ...event.calendar,
          },
        };
      }

      return leaf.type === 'sun'
        ? { fires: { kind: 'sun', path: ref.path, event: leaf.event } }
        : NOTHING;
    }
    case 'hold': {
      return event.path === ref.path ? reactHold(ref, event, context) : NOTHING;
    }
    case 'manual': {
      return leaf.type === 'manual' ? { fires: { kind: 'manual', path: ref.path } } : NOTHING;
    }
  }
}

/**
 * Reacts the triggers to one event.
 *
 * @param triggers - The automation's triggers.
 * @param event - What happened.
 * @param context - The house and the clock.
 * @returns The trigger that woke the automation if any, and the holds to start and cancel.
 */
export function reactTriggers(
  triggers: readonly AutomationTrigger[],
  event: TriggerEvent,
  context: TriggerContext,
): TriggerReaction {
  let fired: AutomationRunTrigger | null = null;
  const holds: HoldIntent[] = [];
  const cancels: string[] = [];

  for (const ref of triggerLeaves(triggers)) {
    const reaction = react(ref, event, context);

    if (reaction.cancel !== undefined) {
      cancels.push(reaction.cancel);
    }

    if (reaction.hold !== undefined) {
      holds.push(reaction.hold);
    }

    fired ??= reaction.fires;
  }

  return { fired, holds, cancels };
}
