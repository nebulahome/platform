import { describe, expect, it } from 'vitest';

import type { AutomationAction } from '@nebulahome/contracts';

import { emptyDraft } from '@/library/automation-draft';
import {
  ADD,
  layoutTree,
  NODE_HEIGHT,
  pathOf,
  type TreeLayout,
} from '@/routes/library/automation-tree/layout';

/** A plain block. */
const STOP = { type: 'stop' } as const;

/**
 * The tree of a Then list, its keys and ids left out so it reads the same on every run.
 *
 * @param then - The actions.
 * @returns The geometry.
 */
function geometry(then: readonly object[]): unknown {
  const tree: TreeLayout = layoutTree(
    { ...emptyDraft(), then: structuredClone(then) as AutomationAction[] },
    300,
  );

  return {
    bounds: tree.bounds,
    nodes: tree.nodes.map((node) => ({
      kind: node.kind,
      at: [node.x, node.y, node.width, node.height],
      ...(node.kind === 'block' ? { path: node.path } : {}),
      ...(node.kind === 'add' ? { slot: node.slot } : {}),
    })),
    edges: tree.edges.map((edge) => ({
      d: pathOf(edge.shape),
      ...(edge.isLoop ? { isLoop: true } : {}),
      ...(edge.plus === undefined ? {} : { plus: edge.plus }),
      ...(edge.label === undefined ? {} : { label: edge.label }),
      ...(edge.join === undefined ? {} : { join: edge.join }),
    })),
  };
}

describe('the tree layout', () => {
  it('stacks a list down the trunk, a + between each two blocks', () => {
    expect(geometry([STOP, { type: 'wait_duration', durationMs: 1 }, STOP])).toMatchSnapshot();
  });

  it('puts the large Add under the Then head of an empty automation', () => {
    const tree = layoutTree(emptyDraft(), 300);
    const add = tree.nodes.find((node) => node.kind === 'add');

    // The head ends at 300 + 56 + 44; the trunk's first block would sit 52 below, the button
    // centred 16 below that.
    expect(add).toMatchObject({ width: ADD.mw, height: ADD.mh, y: 300 + 56 + 44 + 52 + 16 - 19 });
  });

  it('draws an If with its Else side by side', () => {
    expect(
      geometry([{ type: 'if', conditions: [], then: [STOP, STOP], else: [STOP] }]),
    ).toMatchSnapshot();
  });

  it('draws a Switch with three cases and Otherwise', () => {
    expect(
      geometry([
        {
          type: 'switch',
          entityId: 'select.mode',
          cases: [
            { value: 'Home', actions: [STOP] },
            { value: 'Away', actions: [] },
            { value: 'Night', actions: [STOP, STOP] },
          ],
        },
      ]),
    ).toMatchSnapshot();
  });

  it('draws a Parallel with three branches, one empty', () => {
    expect(
      geometry([{ type: 'parallel', branches: [[STOP], [STOP, STOP], []] }, STOP]),
    ).toMatchSnapshot();
  });

  it('draws a loop inside a branch, with its edge going back up', () => {
    const tree = geometry([
      {
        type: 'parallel',
        branches: [[{ type: 'for', over: { kind: 'count', count: 2 }, actions: [STOP] }], [STOP]],
      },
    ]);

    expect(tree).toMatchSnapshot();
  });

  it('gives an empty branch only its Add', () => {
    const tree = layoutTree(
      { ...emptyDraft(), then: [{ type: 'while', conditions: [], actions: [] }] },
      300,
    );
    const adds = tree.nodes.filter((node) => node.kind === 'add');

    expect(adds.map((node) => ('slot' in node ? node.slot : null))).toEqual([
      { list: 'then.0.actions', index: 0 },
      { list: 'then', index: 1 },
    ]);
    expect(tree.nodes.find((node) => node.kind === 'block')?.height).toBe(NODE_HEIGHT);
  });
});
