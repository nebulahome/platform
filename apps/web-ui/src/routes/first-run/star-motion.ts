/**
 * How the first run's sky moves, apart from how it is drawn (`star-field.tsx`).
 *
 * The stars are scattered as they are in a sky, and move as one: a single speed and a single breath
 * for all of them at every moment. While the application works out what to show the sky turns
 * slowly round the logo; then, all together, it draws in a little, opens again and comes to rest.
 * At each step it turns a touch further, and back when going back; at the end one passes through
 * it. It is the ground, never the show: slow and faint.
 */

/** How fast the sky turns while it waits, in radians a second. */
const IDLE_SPEED = 0.075;

/** How long the sky takes to come to rest, in seconds. */
export const REST_SECONDS = 3.8;

/** How long the turn of a step takes, in seconds. */
export const TURN_SECONDS = 1.9;

/** How far it turns at each step, in radians. */
export const STEP_RADIANS = 0.085;

/** How long passing through it takes, in milliseconds. */
export const PASS_MS = 950;

/** One star. */
export type Star = {
  /** Where round the middle it is, in radians, before the sky turned. */
  readonly angle: number;

  /** How far from the middle, as a share of the sky's reach. */
  readonly radius: number;

  /** How near it is, from 0 to 1: what is near moves more with the breath. */
  readonly near: number;
};

/** What the sky has been told: when it settled, the turns under way, when it was left. */
export type SkyState = {
  /** When it began to come to rest, in milliseconds; null while it waits. */
  readonly settledAt: number | null;

  /** The steps taken lately: when, and how many, less than zero for back. */
  readonly turns: readonly { readonly at: number; readonly way: number }[];

  /** When one began to pass through it; null before. */
  readonly leftAt: number | null;
};

/** How the whole sky moves at one moment. */
export type SkyMoment = {
  /** How fast it turns, in radians a second. */
  readonly speed: number;

  /** How far it is drawn in (below zero) or opened, as a share. */
  readonly breath: number;

  /** How much brighter every star is, all at once, as it settles. */
  readonly glow: number;

  /** How far through it one is, from 0 to 1. */
  readonly passed: number;
};

/**
 * Holds a share between 0 and 1.
 *
 * @param share - Any number.
 * @returns It, held.
 */
export function clamp(share: number): number {
  return Math.min(1, Math.max(0, share));
}

/**
 * Goes from 0 to 1 with no jolt at either end.
 *
 * @param share - How far along.
 * @returns The eased share.
 */
function smooth(share: number): number {
  const t = clamp(share);

  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Goes up and comes down again, softly at both ends.
 *
 * @param share - How far along.
 * @returns 0 at the ends, 1 in the middle.
 */
function swell(share: number): number {
  return Math.sin(Math.PI * clamp(share)) ** 2;
}

/**
 * How the sky moves at a moment.
 *
 * @param now - The moment, in milliseconds.
 * @param state - What it has been told.
 * @returns One speed and one breath, for every star.
 */
export function skyAt(now: number, state: SkyState): SkyMoment {
  const rest = state.settledAt === null ? 0 : (now - state.settledAt) / 1000 / REST_SECONDS;
  let speed =
    IDLE_SPEED * (1 - smooth(rest / 0.75)) + 0.17 * swell(rest / 0.95) * (1 - clamp(rest) * 0.55);
  // In, then a little further out than it was, then home.
  let breath = -0.07 * swell(rest / 0.62) + 0.018 * swell((rest - 0.5) / 0.5);

  for (const { at, way } of state.turns) {
    const along = (now - at) / 1000 / TURN_SECONDS;

    // A swell covers half of what its height would: doubled, it adds up to the step's turn.
    speed += (way * STEP_RADIANS * 2 * swell(along)) / TURN_SECONDS;
    breath += Math.sign(way) * 0.018 * swell(along);
  }

  return {
    speed: speed + (state.leftAt === null ? 0 : 0.1),
    breath,
    glow: 0.1 * swell((rest - 0.75) / 0.6),
    passed: state.leftAt === null ? 0 : clamp((now - state.leftAt) / PASS_MS) ** 2,
  };
}

/**
 * Whether nothing moves any more: the sky has settled, no step is being turned, nobody is leaving.
 *
 * @param now - The moment, in milliseconds.
 * @param state - What it has been told.
 * @returns True when only the twinkle is left.
 */
export function isAtRest(now: number, state: SkyState): boolean {
  return (
    state.settledAt !== null &&
    // The glow ends after the movement does.
    now - state.settledAt > REST_SECONDS * 1.35 * 1000 &&
    state.turns.every((turn) => now - turn.at > TURN_SECONDS * 1000) &&
    state.leftAt === null
  );
}

/**
 * Where a star is, or was a moment before: what its trail is drawn from.
 *
 * @param star - The star.
 * @param moment - How the sky moves.
 * @param turned - How far the sky has turned since it was made, in radians.
 * @param secondsAgo - How long before.
 * @returns Its angle, and its distance from the middle as a share of the sky's reach.
 */
export function placeAt(
  star: Star,
  moment: SkyMoment,
  turned: number,
  secondsAgo = 0,
): { readonly angle: number; readonly distance: number } {
  const passed = Math.max(0, moment.passed - secondsAgo * 2.4 * moment.passed);

  return {
    angle: star.angle + turned - moment.speed * secondsAgo,
    distance:
      star.radius *
      (1 + moment.breath * (0.45 + star.near * 0.75)) *
      (1 + passed * (0.7 + star.near * 1.9)),
  };
}
