/**
 * Where everything on an automation's tree goes.
 *
 * A static top-to-bottom layout, worked out again on every change, in the tree's own pixels: the
 * start card (When and If) on top, the Then head under it, the actions stacked down the trunk, a
 * control block's branches side by side under it, joined again below the tallest. Everything is
 * centred on x = 0. The numbers are the mockup's (Appendix C §5), so the tree reads as it was drawn.
 *
 * Pure: the canvas draws what this returns, and React Flow only pans and zooms it. The lines are
 * given as shapes - where a line starts, turns and ends - rather than as drawn paths, so the canvas
 * can move a line from one shape to the next as the blocks slide (`edges/edge-motion.ts`); `pathOf`
 * draws one.
 */
import type { AutomationAction } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import type { AutomationDraft } from '@/library/automation-draft';
import type { BlockSlot } from '@/library/block-path';

/** A node's width. */
export const NODE_WIDTH = 320;

/** A node's height. */
export const NODE_HEIGHT = 54;

/** The start card's width. */
export const START_WIDTH = 470;

/** The Then head's width and height. */
export const THEN_HEAD = { width: 380, height: 44 } as const;

/** The start card's height before it is measured. */
export const START_HEIGHT_GUESS = 420;

/**
 * The gaps: between two nodes (`seq`), after a list's last (`tail`), from a control block to its
 * branches (`fork`), to the bus the branches turn on (`bus`), to a branch's label (`lab`), above a
 * branch's first node to its + (`pre`), from the tallest branch to the join (`join`), above the
 * join to where the branches turn in (`mt`), between branches (`bgap`), round a loop (`loop`).
 */
export const GAPS = {
  seq: 52,
  tail: 60,
  fork: 96,
  bus: 18,
  lab: 42,
  pre: 20,
  join: 36,
  mt: 16,
  bgap: 40,
  loop: 30,
} as const;

/** The Add buttons: in a branch (`w`, `h`) and at the end of the trunk (`mw`, `mh`). */
export const ADD = { w: 80, h: 32, mw: 146, mh: 38 } as const;

/** A branch with nothing in it is this wide. */
const EMPTY_BRANCH_WIDTH = 160;

/** The blocks that run their branch again: a dashed edge goes back up to them. */
const LOOPS: ReadonlySet<string> = new Set(['for', 'while', 'do_while']);

/** What a branch is called over its first block. */
export type BranchLabel =
  | { readonly kind: 'then' | 'else' | 'otherwise' | 'each' | 'forEach' | 'repeat' | 'do' }
  | { readonly kind: 'inOrder' }
  | { readonly kind: 'case'; readonly value: string; readonly entityId: string }
  | { readonly kind: 'branch'; readonly number: number };

/** A box on the tree. */
type Box = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** Something the tree draws as a node. */
export type TreeNode =
  | (Box & { readonly kind: 'start'; readonly key: 'start' })
  | (Box & { readonly kind: 'thenHead'; readonly key: 'thenHead' })
  | (Box & {
      readonly kind: 'block';
      readonly key: string;
      readonly path: string;
      readonly block: AutomationAction;
    })
  | (Box & {
      readonly kind: 'add';
      readonly key: string;
      readonly slot: BlockSlot;
      readonly isMain: boolean;
    });

/** A size along the trunk (`m`, down) and across it (`c`). */
type Size = { readonly m: number; readonly c: number };

/**
 * A line's shape, in the tree's pixels: straight down; down, across with rounded corners at
 * `turn`, and down again; or the dashed one from under a loop's branches back up beside it.
 */
export type EdgeShape =
  | { readonly kind: 'straight'; readonly m1: number; readonly m2: number; readonly c: number }
  | { readonly kind: 'elbow'; readonly from: Size; readonly to: Size; readonly turn: number }
  | {
      readonly kind: 'loop';
      readonly join: number;
      readonly cc: number;
      readonly side: number;
      readonly middle: number;
      readonly tip: number;
    };

/** A line between blocks. */
export type TreeEdge = {
  /** Who it is, the same from one layout to the next while what it joins stays. */
  readonly key: string;

  /** Its shape. */
  readonly shape: EdgeShape;

  /** The block it leads to, which a run must have reached for it to light up; `*` for the trunk. */
  readonly dep: string;

  /** A dashed edge going back up to a loop, with an arrowhead. */
  readonly isLoop: boolean;

  /** The + on it, for a block to go in there. */
  readonly plus?: { readonly slot: BlockSlot; readonly x: number; readonly y: number };

  /** The name of the branch it leads to. */
  readonly label?: { readonly text: BranchLabel; readonly x: number; readonly y: number };

  /** The dot where branches join again, at its end. */
  readonly join?: { readonly x: number; readonly y: number };
};

/** The whole tree. */
export type TreeLayout = {
  readonly nodes: readonly TreeNode[];
  readonly edges: readonly TreeEdge[];

  /** The box round every node and Add button. */
  readonly bounds: Box;
};

/** A branch of a control block. */
type Branch = {
  readonly label: BranchLabel;
  readonly list: string;
  readonly blocks: readonly AutomationAction[];
};

/** The layout being built. */
type Out = {
  readonly nodes: TreeNode[];
  readonly edges: TreeEdge[];
};

/**
 * A point in SVG terms.
 *
 * @param m - Down.
 * @param c - Across.
 * @returns `x y`.
 */
function point(m: number, c: number): string {
  return `${String(c)} ${String(m)}`;
}

/**
 * A straight line down.
 *
 * @param m1 - Where it starts.
 * @param m2 - Where it ends.
 * @param c - Across.
 * @returns The shape.
 */
function straight(m1: number, m2: number, c: number): EdgeShape {
  return { kind: 'straight', m1, m2, c };
}

/**
 * A line down that turns across at `turn`, then down again.
 *
 * @param from - Where it starts.
 * @param to - Where it ends.
 * @param turn - Where it runs across.
 * @returns The shape.
 */
function elbow(from: Size, to: Size, turn: number): EdgeShape {
  return { kind: 'elbow', from, to, turn };
}

/**
 * Draws a straight line down.
 *
 * @param m1 - Where it starts.
 * @param m2 - Where it ends.
 * @param c - Across.
 * @returns The path.
 */
function straightPath(m1: number, m2: number, c: number): string {
  return `M${point(m1, c)} L${point(m2, c)}`;
}

/**
 * Draws a line down that turns across at `turn` with rounded corners, then down again; straight
 * when it does not go across.
 *
 * @param from - Where it starts.
 * @param to - Where it ends.
 * @param turn - Where it runs across.
 * @returns The path.
 */
function elbowPath(from: Size, to: Size, turn: number): string {
  const dc = to.c - from.c;

  if (Math.abs(dc) < 0.5) {
    return straightPath(from.m, to.m, from.c);
  }

  const s = Math.sign(dc);
  const r = Math.min(
    10,
    Math.abs(dc) / 2,
    Math.abs(turn - from.m) || 10,
    Math.abs(to.m - turn) || 10,
  );
  const s1 = Math.sign(turn - from.m) || 1;
  const s2 = Math.sign(to.m - turn) || 1;

  return [
    `M${point(from.m, from.c)}`,
    `L${point(turn - s1 * r, from.c)}`,
    `Q${point(turn, from.c)} ${point(turn, from.c + s * r)}`,
    `L${point(turn, to.c - s * r)}`,
    `Q${point(turn, to.c)} ${point(turn + s2 * r, to.c)}`,
    `L${point(to.m, to.c)}`,
  ].join(' ');
}

/** How round a loop's corners are. */
const LOOP_RADIUS = 10;

/**
 * Draws a line's shape as an SVG path.
 *
 * @param shape - The shape.
 * @returns The path.
 */
export function pathOf(shape: EdgeShape): string {
  switch (shape.kind) {
    case 'straight': {
      return straightPath(shape.m1, shape.m2, shape.c);
    }
    case 'elbow': {
      return elbowPath(shape.from, shape.to, shape.turn);
    }
    case 'loop': {
      const { join, cc, side, middle, tip } = shape;
      const r = LOOP_RADIUS;

      return [
        `M${point(join, cc)}`,
        `L${point(join, side - r)}`,
        `Q${point(join, side)} ${point(join - r, side)}`,
        `L${point(middle + r, side)}`,
        `Q${point(middle, side)} ${point(middle, side - r)}`,
        `L${point(middle, tip)}`,
      ].join(' ');
    }
  }
}

/**
 * The branches a block holds, or none for a plain action.
 *
 * @param block - The block.
 * @param path - Its path.
 * @returns Its branches, or null.
 */
export function branchesOf(block: AutomationAction, path: string): Branch[] | null {
  switch (block.type) {
    case 'if': {
      return [
        { label: { kind: 'then' }, list: `${path}.then`, blocks: block.then },
        ...(block.else === undefined
          ? []
          : [{ label: { kind: 'else' } as const, list: `${path}.else`, blocks: block.else }]),
      ];
    }
    case 'parallel': {
      return block.branches.map((blocks, index) => ({
        label: { kind: 'branch', number: index + 1 },
        list: `${path}.branches.${String(index)}`,
        blocks,
      }));
    }
    case 'switch': {
      return [
        ...block.cases.map((branch, index) => ({
          label: { kind: 'case', value: branch.value, entityId: block.entityId } as const,
          list: `${path}.cases.${String(index)}`,
          blocks: branch.actions,
        })),
        { label: { kind: 'otherwise' }, list: `${path}.default`, blocks: block.default ?? [] },
      ];
    }
    case 'for': {
      return [
        {
          label: { kind: block.over.kind === 'count' ? 'each' : 'forEach' },
          list: `${path}.actions`,
          blocks: block.actions,
        },
      ];
    }
    case 'while': {
      return [{ label: { kind: 'repeat' }, list: `${path}.actions`, blocks: block.actions }];
    }
    case 'do_while': {
      return [{ label: { kind: 'do' }, list: `${path}.actions`, blocks: block.actions }];
    }
    case 'sequence': {
      return [{ label: { kind: 'inOrder' }, list: `${path}.actions`, blocks: block.actions }];
    }
    default: {
      return null;
    }
  }
}

/** A control block's size, with its branches'. */
type ControlSize = Size & { readonly branches: readonly Size[]; readonly across: number };

/**
 * How much room a block takes.
 *
 * @param block - The block.
 * @param path - Its path.
 * @returns Its size; a control block's with its branches'.
 */
function measureNode(block: AutomationAction, path: string): Size | ControlSize {
  const branches = branchesOf(block, path);

  if (branches === null) {
    return { m: NODE_HEIGHT, c: NODE_WIDTH };
  }

  const loop = LOOPS.has(block.type) ? 2 * GAPS.loop : 0;
  const sizes = branches.map((branch) => measureList(branch.blocks, branch.list));
  const across =
    sizes.reduce((sum, size) => sum + size.c, 0) + GAPS.bgap * (sizes.length - 1) + loop;

  return {
    m: NODE_HEIGHT + GAPS.fork + Math.max(...sizes.map((size) => size.m)) + GAPS.join,
    c: Math.max(NODE_WIDTH + loop, across),
    branches: sizes,
    across,
  };
}

/**
 * How much room a list takes.
 *
 * @param blocks - Its blocks.
 * @param path - Its path.
 * @returns Its size.
 */
function measureList(blocks: readonly AutomationAction[], path: string): Size {
  if (blocks.length === 0) {
    return { m: ADD.h, c: EMPTY_BRANCH_WIDTH };
  }

  let m = 0;
  let c = 0;

  for (const [index, block] of blocks.entries()) {
    const size = measureNode(block, `${path}.${String(index)}`);

    m += size.m + (index > 0 ? GAPS.seq : 0);
    c = Math.max(c, size.c);
  }

  return { m: m + GAPS.tail, c };
}

/**
 * Puts an Add button at the end of a list.
 *
 * @param out - The layout.
 * @param list - The list's path.
 * @param listKey - Who the list is: the trunk, or a block's branch by the block's id.
 * @param length - How many blocks it holds.
 * @param m - Its centre, down.
 * @param c - Its centre, across.
 * @param isMain - The trunk's large one.
 */
function placeAdd(
  out: Out,
  list: string,
  listKey: string,
  length: number,
  m: number,
  c: number,
  isMain: boolean,
): void {
  const width = isMain ? ADD.mw : ADD.w;
  const height = isMain ? ADD.mh : ADD.h;

  out.nodes.push({
    kind: 'add',
    key: `add:${listKey}`,
    slot: { list, index: length },
    isMain,
    x: c - width / 2,
    y: m - height / 2,
    width,
    height,
  });
}

/**
 * Lays out a list from a point down.
 *
 * @param blocks - Its blocks.
 * @param path - Its path.
 * @param m0 - Where it starts, down.
 * @param cc - Its centre, across.
 * @param out - The layout.
 * @param options - How the list sits.
 * @param options.isMain - The trunk, whose Add is the large one.
 * @param options.isJoined - A branch, whose edge runs on to the join below.
 * @param options.dep - What its first edge depends on.
 * @param options.key - Who the list is, as its path is not: a path moves when a block before
 *   it comes or goes, and the list's Add and last line would be drawn afresh rather than slide.
 * @returns Where it ends, and its last block's id.
 */
function placeList(
  blocks: readonly AutomationAction[],
  path: string,
  m0: number,
  cc: number,
  out: Out,
  options: {
    readonly isMain?: boolean;
    readonly isJoined?: boolean;
    readonly dep: string;
    readonly key: string;
  },
): { readonly end: number; readonly last: string } {
  const isMain = options.isMain ?? false;
  const isJoined = options.isJoined ?? false;

  if (blocks.length === 0) {
    placeAdd(out, path, options.key, 0, m0 + ADD.h / 2, cc, isMain);

    return { end: m0 + ADD.h, last: options.dep };
  }

  let m = m0;
  let previous = 0;
  let last = options.dep;

  for (const [index, block] of blocks.entries()) {
    const id = blockIdOf(block);

    if (index > 0) {
      out.edges.push({
        key: `seq:${id}`,
        shape: straight(previous, m, cc),
        dep: id,
        isLoop: false,
        plus: { slot: { list: path, index }, x: cc, y: (previous + m) / 2 },
      });
    }

    previous = placeNode(block, `${path}.${String(index)}`, m, cc, out);
    last = id;
    m = previous + GAPS.seq;
  }

  const addAt = previous + GAPS.tail / 2 + (isJoined ? 0 : 10);

  out.edges.push({
    key: `tail:${options.key}`,
    shape: straight(previous, isJoined ? previous + GAPS.tail : addAt, cc),
    dep: last,
    isLoop: false,
  });
  placeAdd(out, path, options.key, blocks.length, addAt, cc, isMain);

  return { end: previous + GAPS.tail, last };
}

/**
 * Lays out a block and, for a control block, its branches.
 *
 * @param block - The block.
 * @param path - Its path.
 * @param m0 - Its top.
 * @param cc - Its centre, across.
 * @param out - The layout.
 * @returns Where it ends, down.
 */
function placeNode(
  block: AutomationAction,
  path: string,
  m0: number,
  cc: number,
  out: Out,
): number {
  const id = blockIdOf(block);

  out.nodes.push({
    kind: 'block',
    key: id,
    path,
    block,
    x: cc - NODE_WIDTH / 2,
    y: m0,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  });

  const branches = branchesOf(block, path);

  if (branches === null) {
    return m0 + NODE_HEIGHT;
  }

  const size = measureNode(block, path) as ControlSize;
  const header = m0 + NODE_HEIGHT;
  const branchTop = header + GAPS.fork;
  const join = m0 + size.m;
  const isLoop = LOOPS.has(block.type);
  let c = cc - size.across / 2 + (isLoop ? GAPS.loop : 0);

  for (const [index, branch] of branches.entries()) {
    const across = size.branches[index]?.c ?? EMPTY_BRANCH_WIDTH;
    const centre = c + across / 2;
    const first = branch.blocks[0];

    c += across + GAPS.bgap;
    out.edges.push({
      key: `out:${id}:${String(index)}`,
      shape: elbow({ m: header, c: cc }, { m: branchTop, c: centre }, header + GAPS.bus),
      dep: first === undefined ? id : blockIdOf(first),
      isLoop: false,
      label: { text: branch.label, x: centre, y: header + GAPS.lab },
      ...(first === undefined
        ? {}
        : { plus: { slot: { list: branch.list, index: 0 }, x: centre, y: branchTop - GAPS.pre } }),
    });

    const placed = placeList(branch.blocks, branch.list, branchTop, centre, out, {
      isJoined: true,
      dep: id,
      key: `${id}:${String(index)}`,
    });

    out.edges.push({
      key: `in:${id}:${String(index)}`,
      shape: elbow({ m: placed.end, c: centre }, { m: join, c: cc }, join - GAPS.mt),
      dep: placed.last,
      isLoop: false,
      ...(index === 0 ? { join: { x: cc, y: join } } : {}),
    });
  }

  if (isLoop) {
    out.edges.push({
      key: `loop:${id}`,
      shape: {
        kind: 'loop',
        join,
        cc,
        side: cc + Math.max(NODE_WIDTH, size.across - 2 * GAPS.loop) / 2 + 14,
        middle: m0 + NODE_HEIGHT / 2,
        tip: cc + NODE_WIDTH / 2 + 6,
      },
      dep: id,
      isLoop: true,
    });
  }

  return join;
}

/**
 * Lays out an automation's tree.
 *
 * @param draft - The automation.
 * @param startHeight - The start card's height as drawn.
 * @returns Every node and edge, and the box round them.
 */
export function layoutTree(draft: AutomationDraft, startHeight: number): TreeLayout {
  const out: Out = { nodes: [], edges: [] };
  const first = draft.then[0];

  out.nodes.push({
    kind: 'start',
    key: 'start',
    x: -START_WIDTH / 2,
    y: 0,
    width: START_WIDTH,
    height: startHeight,
  });

  const headTop = startHeight + 56;

  out.edges.push({
    key: 'start',
    shape: straight(startHeight, headTop, 0),
    dep: '*',
    isLoop: false,
  });
  out.nodes.push({
    kind: 'thenHead',
    key: 'thenHead',
    x: -22,
    y: headTop,
    width: THEN_HEAD.width,
    height: THEN_HEAD.height,
  });

  const trunkTop = headTop + THEN_HEAD.height + GAPS.seq;

  out.edges.push({
    key: 'trunk',
    shape: straight(headTop + THEN_HEAD.height, trunkTop, 0),
    dep: first === undefined ? '*' : blockIdOf(first),
    isLoop: false,
    ...(first === undefined
      ? {}
      : {
          plus: {
            slot: { list: 'then', index: 0 },
            x: 0,
            y: headTop + THEN_HEAD.height + GAPS.seq / 2,
          },
        }),
  });
  placeList(draft.then, 'then', trunkTop, 0, out, { isMain: true, dep: '*', key: 'then' });

  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;

  for (const node of out.nodes) {
    x0 = Math.min(x0, node.x);
    y0 = Math.min(y0, node.y);
    x1 = Math.max(x1, node.x + node.width);
    y1 = Math.max(y1, node.y + node.height);
  }

  return {
    nodes: out.nodes,
    edges: out.edges,
    bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
  };
}
