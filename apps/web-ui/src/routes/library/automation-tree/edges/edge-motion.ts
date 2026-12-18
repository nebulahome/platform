/**
 * The tree's lines moving with its blocks.
 *
 * When the tree changes, its blocks slide to their new places (`.tree-node-move` in globals.css:
 * 360 ms on the curve below). A line that joins the same blocks before and after moves with them,
 * frame by frame, from the shape it had to the one it has now, so the two never part. A line that
 * is new - the first drawing, a block or a branch just added - fades in where it belongs, as it
 * mounts (`.tree-line-in`); one that is gone goes with its block. Nothing is drawn twice: a line
 * that stays keeps its element, so it never fades again.
 *
 * With less motion asked for, the lines take their new shapes at once, as the blocks do.
 */
import { useEffect, useState } from 'react';

import type { TreeEdge } from '@/routes/library/automation-tree/layout';

/** How long a block slides, and so how long a line takes to follow it. */
export const TREE_MOVE_MS = 360;

/** The curve the blocks slide on: `cubic-bezier(0.16, 1, 0.3, 1)`. */
const TREE_MOVE_CURVE = [0.16, 1, 0.3, 1] as const;

/**
 * A CSS `cubic-bezier()` easing as a function, so a value moved from script keeps pace with an
 * element moved by a transition on the same curve.
 *
 * @param x1 - The first control point, across.
 * @param y1 - The first control point, up.
 * @param x2 - The second control point, across.
 * @param y2 - The second control point, up.
 * @returns The easing: how far along, for how much of the time has passed.
 */
export function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): (time: number) => number {
  /**
   * One coordinate of the curve at a parameter.
   *
   * @param s - The parameter, 0 to 1.
   * @param p1 - The first control point's coordinate.
   * @param p2 - The second control point's coordinate.
   * @returns The coordinate.
   */
  const at = (s: number, p1: number, p2: number): number =>
    3 * (1 - s) ** 2 * s * p1 + 3 * (1 - s) * s ** 2 * p2 + s ** 3;

  return (time) => {
    if (time <= 0) {
      return 0;
    }

    if (time >= 1) {
      return 1;
    }

    // The parameter whose x is the time, by halving: the curve's x only grows, and 30 halvings
    // are well past a pixel's precision.
    let low = 0;
    let high = 1;

    for (let step = 0; step < 30; step += 1) {
      const middle = (low + high) / 2;

      if (at(middle, x1, x2) < time) {
        low = middle;
      } else {
        high = middle;
      }
    }

    return at((low + high) / 2, y1, y2);
  };
}

/** The blocks' curve. */
const treeEase = cubicBezier(...TREE_MOVE_CURVE);

/**
 * A value part of the way from one to another: every number in it moved, everything else - a
 * branch's name, a slot - as it is now.
 *
 * @param from - What it was.
 * @param to - What it is now.
 * @param progress - How far along, 0 to 1.
 * @returns The value between.
 */
function between<T>(from: T, to: T, progress: number): T {
  if (typeof from === 'number' && typeof to === 'number') {
    return (from + (to - from) * progress) as T;
  }

  if (
    typeof from !== 'object' ||
    typeof to !== 'object' ||
    from === null ||
    to === null ||
    Array.isArray(to)
  ) {
    return to;
  }

  const was = from as Record<string, unknown>;

  return Object.fromEntries(
    Object.entries(to).map(([key, value]) => [
      key,
      key in was ? between(was[key], value, progress) : value,
    ]),
  ) as T;
}

/**
 * The lines part of the way from how they were drawn to how they are now: a line kept moves, a new
 * one is already where it belongs, one gone is left out.
 *
 * @param from - The lines as they were drawn, by key.
 * @param to - The lines now.
 * @param progress - How far along the blocks' curve, 0 to 1.
 * @returns The lines to draw.
 */
export function edgesBetween(
  from: ReadonlyMap<string, TreeEdge>,
  to: readonly TreeEdge[],
  progress: number,
): TreeEdge[] {
  return to.map((edge) => {
    const was = from.get(edge.key);

    // A line that changed its kind of shape (a loop that is not one any more) is drawn anew.
    return was?.shape.kind === edge.shape.kind ? between(was, edge, progress) : edge;
  });
}

/** Where the lines are on their way. */
type Motion = {
  /** Where they are going: the lines as last laid out. */
  readonly target: readonly TreeEdge[];

  /** Where they set off from. */
  readonly from: ReadonlyMap<string, TreeEdge>;

  /** How much of the time has passed, 0 to 1; 1 when they have arrived. */
  readonly time: number;
};

/**
 * The lines to draw now, moving to each new layout as the blocks do.
 *
 * @param edges - The lines as laid out.
 * @param isReduced - Whether less motion is asked for: they arrive at once.
 * @returns The lines, part of the way while they move.
 */
export function useEdgeMotion(edges: readonly TreeEdge[], isReduced: boolean): readonly TreeEdge[] {
  const [motion, setMotion] = useState<Motion>(() => ({
    target: edges,
    from: new Map(),
    time: 1,
  }));

  // A new layout sets off from where the lines are drawn now, moving or not (RULES.md 15.2:
  // adjusted while rendering, so no frame shows the lines already there).
  if (motion.target !== edges) {
    const drawn = edgesBetween(motion.from, motion.target, treeEase(motion.time));

    setMotion({
      target: edges,
      from: new Map(drawn.map((edge) => [edge.key, edge])),
      time: isReduced ? 1 : 0,
    });
  }

  const isMoving = motion.time < 1;

  useEffect(() => {
    if (!isMoving) {
      return undefined;
    }

    const start = performance.now();
    let frame = requestAnimationFrame(function step(now: number): void {
      const time = Math.min(1, (now - start) / TREE_MOVE_MS);

      setMotion((current) => ({ ...current, time }));

      if (time < 1) {
        frame = requestAnimationFrame(step);
      }
    });

    return () => {
      cancelAnimationFrame(frame);
    };
    // Set off again for each layout, from wherever the last one had got to.
  }, [isMoving, motion.target]);

  return motion.time >= 1 ? edges : edgesBetween(motion.from, edges, treeEase(motion.time));
}
