import { describe, expect, it } from 'vitest';

import {
  AT_REST,
  capSpeed,
  clampPosition,
  CORNER_INSET_PX,
  cornerPosition,
  cornerToward,
  holdInside,
  isSettled,
  MAX_THROW_SPEED,
  PEEK_PX,
  pickCorner,
  readPlacements,
  restingPosition,
  stepSpring,
  throwVelocity,
  tuckedPosition,
  type SpringState,
  type Vector,
} from '@/extensions/floating/spring';

const BOUNDS = { width: 1000, height: 700 };
const SIZE = { width: 300, height: 120 };

/**
 * Runs the spring at 60 frames a second until it settles.
 *
 * @param from - Where it starts.
 * @param target - Where it goes.
 * @param velocity - How fast it starts.
 * @returns The frames it took and how far past the target it went along x.
 */
function run(from: Vector, target: Vector, velocity: Vector = AT_REST) {
  let state: SpringState = { position: from, velocity };
  let frames = 0;
  let overshoot = 0;
  const direction = Math.sign(target.x - from.x);

  while (!isSettled(state, target) && frames < 600) {
    state = stepSpring(state, target, 1 / 60);
    overshoot = Math.max(overshoot, (state.position.x - target.x) * direction);
    frames += 1;
  }

  return { frames, overshoot, state };
}

describe('stepSpring', () => {
  it('converges on the target and settles within a second', () => {
    const { frames, state } = run({ x: 0, y: 0 }, { x: 500, y: 300 });

    expect(frames).toBeLessThan(60);
    expect(state.position.x).toBeCloseTo(500, 0);
    expect(state.position.y).toBeCloseTo(300, 0);
  });

  it('goes a little past the target, once', () => {
    const { overshoot } = run({ x: 0, y: 0 }, { x: 400, y: 0 });

    // A damping ratio of about 0.8: some 1.5% over, from rest.
    expect(overshoot).toBeGreaterThan(1);
    expect(overshoot).toBeLessThan(10);
  });

  it('takes about a quarter of a second to cross a wide page', () => {
    let state: SpringState = { position: { x: 0, y: 0 }, velocity: AT_REST };
    let frames = 0;

    while (state.position.x < 0.95 * 800) {
      state = stepSpring(state, { x: 800, y: 0 }, 1 / 60);
      frames += 1;
    }

    expect(frames).toBeGreaterThanOrEqual(12);
    expect(frames).toBeLessThanOrEqual(18);
  });

  it('keeps even the hardest throw across a wide page inside the margin', () => {
    const { overshoot } = run({ x: 0, y: 0 }, { x: 1200, y: 0 }, capSpeed({ x: 20_000, y: 0 }));

    expect(overshoot).toBeLessThan(CORNER_INSET_PX);
  });

  it('treats a late frame as a short one', () => {
    const state = { position: { x: 0, y: 0 }, velocity: AT_REST };

    expect(stepSpring(state, { x: 100, y: 0 }, 2)).toEqual(
      stepSpring(state, { x: 100, y: 0 }, 0.032),
    );
  });
});

describe('pickCorner', () => {
  it('picks the nearest corner of a window put down', () => {
    expect(pickCorner({ x: 100, y: 80 }, AT_REST, BOUNDS, SIZE)).toEqual({
      corner: 'top-left',
      isTucked: false,
    });
    expect(pickCorner({ x: 600, y: 500 }, AT_REST, BOUNDS, SIZE)).toEqual({
      corner: 'bottom-right',
      isTucked: false,
    });
  });

  it('picks the corner a window is thrown at', () => {
    expect(pickCorner({ x: 100, y: 80 }, { x: 3000, y: 0 }, BOUNDS, SIZE)).toEqual({
      corner: 'top-right',
      isTucked: false,
    });
    expect(pickCorner({ x: 600, y: 500 }, { x: -2500, y: -2500 }, BOUNDS, SIZE).corner).toBe(
      'top-left',
    );
  });

  it('tucks a window thrown hard to the right, in the right corner nearest', () => {
    expect(pickCorner({ x: 600, y: 500 }, { x: 3000, y: 0 }, BOUNDS, SIZE)).toEqual({
      corner: 'bottom-right',
      isTucked: true,
    });
    expect(pickCorner({ x: 400, y: 60 }, { x: 4000, y: 200 }, BOUNDS, SIZE)).toEqual({
      corner: 'top-right',
      isTucked: true,
    });
  });

  it('does not tuck a window put down slowly near the right edge', () => {
    expect(pickCorner({ x: 690, y: 500 }, { x: 200, y: 0 }, BOUNDS, SIZE)).toEqual({
      corner: 'bottom-right',
      isTucked: false,
    });
  });

  it('tucks a window let go of with its middle past the right edge', () => {
    expect(pickCorner({ x: 900, y: 500 }, AT_REST, BOUNDS, SIZE)).toEqual({
      corner: 'bottom-right',
      isTucked: true,
    });
  });
});

describe('tuckedPosition', () => {
  it('leaves exactly the strip showing, at the corner’s height', () => {
    const tucked = tuckedPosition('bottom-right', BOUNDS, SIZE);

    expect(BOUNDS.width - tucked.x).toBe(PEEK_PX);
    expect(tucked.y).toBe(cornerPosition('bottom-right', BOUNDS, SIZE).y);
  });

  it('is as far as a drag may take a window to the right', () => {
    const tucked = tuckedPosition('top-right', BOUNDS, SIZE);

    expect(clampPosition({ x: 5000, y: tucked.y }, BOUNDS, SIZE, true)).toEqual(tucked);
  });
});

describe('cornerPosition and clampPosition', () => {
  it('rests a window inside the margin', () => {
    expect(cornerPosition('bottom-right', BOUNDS, SIZE)).toEqual({
      x: BOUNDS.width - SIZE.width - CORNER_INSET_PX,
      y: BOUNDS.height - SIZE.height - CORNER_INSET_PX,
    });
  });

  it('keeps the window inside the layer', () => {
    expect(clampPosition({ x: -40, y: 900 }, BOUNDS, SIZE)).toEqual({
      x: 0,
      y: BOUNDS.height - SIZE.height,
    });
  });

  it('keeps a thrown window inside the layer while it overshoots', () => {
    const target = cornerPosition('bottom-right', BOUNDS, SIZE);
    let state: SpringState = { position: { x: 30, y: 30 }, velocity: { x: 6000, y: 6000 } };

    for (let frame = 0; frame < 120; frame += 1) {
      state = stepSpring(state, target, 1 / 60);
      const drawn = clampPosition(state.position, BOUNDS, SIZE);

      expect(drawn.x + SIZE.width).toBeLessThanOrEqual(BOUNDS.width);
      expect(drawn.y + SIZE.height).toBeLessThanOrEqual(BOUNDS.height);
    }
  });
});

describe('capSpeed and holdInside', () => {
  it('caps a throw at the most a window sets off with, keeping its direction', () => {
    const capped = capSpeed({ x: 6000, y: 8000 });

    expect(Math.hypot(capped.x, capped.y)).toBeCloseTo(MAX_THROW_SPEED);
    expect(capped.x / capped.y).toBeCloseTo(0.75);
    expect(capSpeed({ x: 300, y: -200 })).toEqual({ x: 300, y: -200 });
  });

  it('stops a window at the edge rather than holding it pressed there', () => {
    const state = { position: { x: 760, y: 300 }, velocity: { x: 900, y: -40 } };

    expect(holdInside(state, BOUNDS, SIZE)).toEqual({
      position: { x: BOUNDS.width - SIZE.width, y: 300 },
      velocity: { x: 0, y: -40 },
    });
    expect(holdInside(state, BOUNDS, SIZE, true)).toEqual(state);
  });
});

describe('readPlacements', () => {
  it('reads the corner and the tuck kept for each window', () => {
    expect(
      readPlacements({
        'demo.player': { corner: 'bottom-right', isTucked: true },
        'demo.timer': { corner: 'top-left', isTucked: false },
      }),
    ).toEqual({
      'demo.player': { corner: 'bottom-right', isTucked: true },
      'demo.timer': { corner: 'top-left', isTucked: false },
    });
  });

  it('reads a bare corner, as kept before the tuck was', () => {
    expect(readPlacements({ 'demo.player': 'top-right' })).toEqual({
      'demo.player': { corner: 'top-right', isTucked: false },
    });
  });

  it('leaves out what is not ours, and a tuck in a left corner', () => {
    expect(
      readPlacements({
        a: 'middle',
        b: { corner: 'top-left', isTucked: true },
        c: 7,
        d: null,
        e: { isTucked: true },
      }),
    ).toEqual({ b: { corner: 'top-left', isTucked: false } });
    expect(readPlacements('bottom-right')).toEqual({});
    expect(readPlacements(null)).toEqual({});
  });

  it('rests a tucked place in its strip, and another in its corner', () => {
    expect(restingPosition({ corner: 'top-right', isTucked: true }, BOUNDS, SIZE)).toEqual(
      tuckedPosition('top-right', BOUNDS, SIZE),
    );
    expect(restingPosition({ corner: 'top-right', isTucked: false }, BOUNDS, SIZE)).toEqual(
      cornerPosition('top-right', BOUNDS, SIZE),
    );
  });
});

describe('throwVelocity', () => {
  it('reads the speed of the last moment of the drag', () => {
    expect(
      throwVelocity([
        { time: 0, x: 0, y: 0 },
        { time: 100, x: 10, y: 0 },
        { time: 150, x: 60, y: 0 },
        { time: 180, x: 90, y: 30 },
      ]),
    ).toEqual({ x: 1000, y: 375 });
  });

  it('is still for a pointer that stopped', () => {
    expect(throwVelocity([{ time: 0, x: 0, y: 0 }])).toEqual(AT_REST);
  });
});

describe('cornerToward', () => {
  it('moves to the corner an arrow points at, and stays at the edge', () => {
    expect(cornerToward('bottom-right', 'ArrowLeft')).toBe('bottom-left');
    expect(cornerToward('bottom-right', 'ArrowUp')).toBe('top-right');
    expect(cornerToward('top-left', 'ArrowUp')).toBe('top-left');
    expect(cornerToward('top-left', 'Enter')).toBeNull();
  });
});
