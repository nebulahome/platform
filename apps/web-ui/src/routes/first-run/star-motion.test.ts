/**
 * The first run's sky: every star moves by the same angle at the same moment, and it comes to rest.
 */
import { describe, expect, it } from 'vitest';

import {
  isAtRest,
  placeAt,
  REST_SECONDS,
  skyAt,
  STEP_RADIANS,
  TURN_SECONDS,
  type SkyState,
  type Star,
} from '@/routes/first-run/star-motion';

const STARS: readonly Star[] = [
  { angle: 0.2, radius: 0.1, near: 0 },
  { angle: 2.4, radius: 0.6, near: 0.5 },
  { angle: 5.9, radius: 1, near: 1 },
];
const WAITING: SkyState = { settledAt: null, turns: [], leftAt: null };
const SETTLED: SkyState = { settledAt: 0, turns: [], leftAt: null };

/**
 * How far the sky turns between two moments.
 *
 * @param state - What it has been told.
 * @param from - From when, in milliseconds.
 * @param to - Until when.
 * @returns The angle, in radians.
 */
function turnedBetween(state: SkyState, from: number, to: number): number {
  let turned = 0;

  for (let now = from; now < to; now += 5) {
    turned += skyAt(now, state).speed * 0.005;
  }

  return turned;
}

describe('the sky', () => {
  it('turns every star by the same angle, wherever it is, at any moment', () => {
    for (const now of [0, 700, 1900, 3000]) {
      const moment = skyAt(now, SETTLED);
      const moved = STARS.map(
        (star) => placeAt(star, moment, 0.3).angle - placeAt(star, moment, 0.3, 0.09).angle,
      );

      expect(moved[1]).toBeCloseTo(moved[0] ?? 0, 10);
      expect(moved[2]).toBeCloseTo(moved[0] ?? 0, 10);
    }
  });

  it('goes on slowly while it waits, for as long as it takes', () => {
    expect(skyAt(0, WAITING)).toEqual(skyAt(3_600_000, WAITING));
    expect(skyAt(0, WAITING).speed).toBeGreaterThan(0);
    expect(isAtRest(3_600_000, WAITING)).toBe(false);
  });

  it('comes to rest, and stays there', () => {
    const later = REST_SECONDS * 1000 * 1.4;

    expect(skyAt(later, SETTLED).glow).toBeCloseTo(0, 10);
    expect(skyAt(later, SETTLED).speed).toBeCloseTo(0, 10);
    expect(skyAt(later, SETTLED).breath).toBeCloseTo(0, 10);
    expect(isAtRest(1000, SETTLED)).toBe(false);
    expect(isAtRest(later, SETTLED)).toBe(true);
  });

  it('turns a touch further at each step, and as much back', () => {
    const at = 10_000;
    const end = at + TURN_SECONDS * 1000;

    expect(turnedBetween({ ...SETTLED, turns: [{ at, way: 1 }] }, at, end)).toBeCloseTo(
      STEP_RADIANS,
      3,
    );
    expect(turnedBetween({ ...SETTLED, turns: [{ at, way: -1 }] }, at, end)).toBeCloseTo(
      -STEP_RADIANS,
      3,
    );
  });

  it('opens as one passes through it, what is near first', () => {
    const moment = skyAt(20_500, { ...SETTLED, leftAt: 20_000 });
    const [far, , near] = STARS.map((star) => placeAt(star, moment, 0).distance / star.radius);

    expect(far).toBeGreaterThan(1);
    expect(near).toBeGreaterThan(far ?? 0);
  });
});
