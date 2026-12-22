/**
 * Where everything of the alias's flow stands, worked out before it is drawn: a row for each value,
 * its input at the left and its actions at the right, and the wires between them.
 *
 * Nothing is measured on the page: every height is known from what a block says (`PLATE_HEIGHTS`),
 * so the wires are right in the first frame. Values that follow the same thing, one after the
 * other, share one input that stands in the middle of their rows.
 */
import { PLATE_HEIGHTS } from '@nebulahome/ui';

/** The room between two columns, where the wires run. */
export const WIRE_WIDTH = 52;

/** The room between two blocks of the same value. */
const BETWEEN = 12;

/** The room over and under the blocks of a row. */
const AROUND = 20;

/** The lowest a row gets, and the row of a picture. */
const ROW = 80;
const PICTURE_ROW = 196;

/** How round a wire turns. */
const ELBOW = 10;

/** A value as the layout sees it. */
export type FlowPart = {
  readonly key: string;

  /** What it follows, when others may follow the same: they share its block. */
  readonly source: string | null;

  /** Whether something is wrong with where it comes from. */
  readonly hasIssue: boolean;

  /** Whether its value is drawn large: a picture. */
  readonly isPicture: boolean;

  readonly actions: readonly {
    readonly id: string;
    readonly lines: number;
    readonly hasIssue: boolean;
  }[];
};

/** One end of a wire: what it reaches, and how far down its box. */
export type WireEnd = { readonly key: string; readonly y: number };

/** The values one input block feeds. */
export type FlowInput = {
  /** The values, the first the one it is known by. */
  readonly keys: readonly string[];

  /** The row it starts at, and how many it spans. */
  readonly row: number;
  readonly height: number;

  /** Where its wires leave it, and where each reaches its value. */
  readonly from: number;
  readonly ends: readonly WireEnd[];
};

/** A value's row. */
export type FlowRow = {
  readonly key: string;
  readonly height: number;

  /** Where the wires reach its actions. */
  readonly ends: readonly WireEnd[];
};

/** The flow, laid out. */
export type FlowLayout = {
  readonly rows: readonly FlowRow[];
  readonly inputs: readonly FlowInput[];
};

/**
 * How tall an action's block is.
 *
 * @param action - What it says.
 * @returns Its height, what is wrong with it included.
 */
function actionHeight(action: FlowPart['actions'][number]): number {
  return (
    PLATE_HEIGHTS.around +
    PLATE_HEIGHTS.line * action.lines +
    (action.hasIssue ? PLATE_HEIGHTS.issue : 0)
  );
}

/**
 * Adds some numbers up.
 *
 * @param numbers - The numbers.
 * @returns Their sum.
 */
function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

/**
 * Lays the flow out.
 *
 * @param parts - The values, in the order they read.
 * @returns The rows and the inputs.
 */
export function layoutFlow(parts: readonly FlowPart[]): FlowLayout {
  const groups: number[][] = [];

  for (const [index, part] of parts.entries()) {
    const last = groups.at(-1);
    const before = parts[last?.[0] ?? -1];

    if (last !== undefined && part.source !== null && before?.source === part.source) {
      last.push(index);
    } else {
      groups.push([index]);
    }
  }

  const rows = parts.map((part, index): FlowRow => {
    const heights = part.actions.map(actionHeight);
    const filled = sum(heights) + BETWEEN * Math.max(0, heights.length - 1);
    // One that shares its input has the room of the others for what is wrong with it.
    const isAlone = groups.some((group) => group.length === 1 && group[0] === index);
    const height = Math.max(
      part.isPicture ? PICTURE_ROW : ROW,
      heights.length === 0 ? 0 : filled + AROUND,
      part.hasIssue && isAlone ? PLATE_HEIGHTS.head + PLATE_HEIGHTS.issue + AROUND : 0,
    );
    let top = (height - filled) / 2;
    const ends = part.actions.map((action, at): WireEnd => {
      const own = heights[at] ?? 0;
      const y = top + own / 2;

      top += own + BETWEEN;

      return { key: action.id, y };
    });

    return { key: part.key, height, ends };
  });

  return {
    rows,
    inputs: groups.map((group): FlowInput => {
      const spanned = group.map((index) => rows[index]?.height ?? 0);
      const height = sum(spanned);

      return {
        keys: group.map((index) => parts[index]?.key ?? ''),
        row: group[0] ?? 0,
        height,
        from: height / 2,
        ends: group.map((index, at) => ({
          key: parts[index]?.key ?? '',
          y: sum(spanned.slice(0, at)) + (spanned[at] ?? 0) / 2,
        })),
      };
    }),
  };
}

/**
 * The line of a wire: straight, or turning twice half way with rounded elbows, as in the tree.
 *
 * @param from - Where it leaves, down the box.
 * @param to - Where it arrives.
 * @returns The path.
 */
export function wirePath(from: number, to: number): string {
  const drop = to - from;

  if (Math.abs(drop) < 1) {
    return `M0 ${String(from)}H${String(WIRE_WIDTH)}`;
  }

  const half = WIRE_WIDTH / 2;
  const elbow = Math.min(ELBOW, Math.abs(drop) / 2);
  const way = Math.sign(drop);

  return [
    `M0 ${String(from)}`,
    `H${String(half - elbow)}`,
    `Q${String(half)} ${String(from)} ${String(half)} ${String(from + way * elbow)}`,
    `V${String(to - way * elbow)}`,
    `Q${String(half)} ${String(to)} ${String(half + elbow)} ${String(to)}`,
    `H${String(WIRE_WIDTH)}`,
  ].join('');
}
