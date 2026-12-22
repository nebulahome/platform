/**
 * The blocks lab's stage (development only): the block as the editor draws it - a node of the Then,
 * a row of the start card, and the one big word it shows from far away - beside the editor's own
 * panel for it, editable, with its Test tile, notes and footer. Everything here is the editor's:
 * its store, its panel, its tree block, its test and its run on the tree.
 */
import { ReactFlowProvider, useStoreApi } from '@xyflow/react';
import { useLayoutEffect, useMemo, type ReactNode } from 'react';

import { blockIdOf } from '@/lib/block-ids';
import type { BlockFamily } from '@/library/block-path';
import {
  useEditor,
  useEditorStore,
  type EditorStore,
} from '@/routes/library/automation-tree/editor-store';
import { EditorStoreProvider } from '@/routes/library/automation-tree/editor-store-provider';
import { EditorPanel } from '@/routes/library/automation-tree/panel/editor-panel';
import { useAutomationRunSource } from '@/routes/library/automation-tree/trace/use-run-source';
import { RunTraceContext, type RunTrace } from '@/routes/library/editor/history/run-trace';
import { TreeBlock } from '@/routes/library/tree/nodes/tree-block';
import { useBlockTest } from '@/routes/library/tree/test/use-block-test';
import { TreeActionsContext, type TreeActions } from '@/routes/library/tree/tree-context';
import { FAR_ZOOM } from '@/routes/library/tree/tree-view';

/** What the stage needs. */
export type LabStageProps = {
  /** The editor's store, holding the block alone. */
  readonly store: EditorStore;

  /** The run drawn, or none. */
  readonly trace: RunTrace | null;
};

/**
 * Renders the stage.
 *
 * @param props - See {@link LabStageProps}.
 * @returns The stage.
 */
export function LabStage(props: LabStageProps) {
  return (
    <EditorStoreProvider store={props.store}>
      <RunTraceContext.Provider value={props.trace}>
        <LabViews />
      </RunTraceContext.Provider>
    </EditorStoreProvider>
  );
}

/**
 * Draws a view zoomed out past the point where a node shows only its big word.
 *
 * @returns Nothing.
 */
function FarAway() {
  const flow = useStoreApi();

  useLayoutEffect(() => {
    flow.setState({ transform: [0, 0, FAR_ZOOM / 2] });
  }, [flow]);

  return null;
}

/**
 * One way the block is drawn, under its name.
 *
 * @param props - Its name and the drawing.
 * @param props.title - What the view is.
 * @param props.children - The block.
 * @returns The view.
 */
function View(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-[10px] tracking-[0.08em] text-foreground-subtle uppercase">
        {props.title}
      </span>
      {props.children}
    </div>
  );
}

/**
 * The block's views and its panel.
 *
 * @returns They, or a word when the block was removed.
 */
function LabViews() {
  const store = useEditorStore();
  const draft = useEditor((state) => state.draft);
  const test = useBlockTest();
  const source = useAutomationRunSource(undefined);
  const actions = useMemo<TreeActions>(
    () => ({
      /**
       * The lab has no lists to add to.
       *
       * @returns Nothing.
       */
      pick: () => undefined,
      /**
       * Nor a context menu: the panel's tiles and footer do the same.
       *
       * @returns Nothing.
       */
      menu: () => undefined,
      /**
       * Selects the block again, which opens its panel.
       *
       * @param id - The block.
       */
      open: (id) => {
        store.getState().select(id);
      },
      /**
       * No start card is laid out here.
       *
       * @returns Nothing.
       */
      setStartHeight: () => undefined,
      test,
      /**
       * Nothing to bring into sight on a single block.
       *
       * @returns Nothing.
       */
      show: () => undefined,
    }),
    [store, test],
  );
  const [family, block]: [BlockFamily, object | undefined] =
    draft.triggers[0] !== undefined
      ? ['trigger', draft.triggers[0]]
      : draft.if[0] !== undefined
        ? ['condition', draft.if[0]]
        : ['action', draft.then[0]];

  if (block === undefined) {
    return (
      <p className="p-8 text-ui text-foreground-muted">
        The block was removed. Pick a kind again to start over.
      </p>
    );
  }

  return (
    <TreeActionsContext.Provider value={actions}>
      <div className="relative min-h-[760px] pr-[26rem]">
        <div key={blockIdOf(block)} className="flex flex-col gap-6 p-6">
          <View title="Node of the Then">
            <div className="w-80">
              <ReactFlowProvider>
                <TreeBlock block={block} family={family} />
              </ReactFlowProvider>
            </div>
          </View>
          <View title="Row of the start card">
            <div className="w-[430px]">
              <ReactFlowProvider>
                <TreeBlock block={block} family={family} size="row" />
              </ReactFlowProvider>
            </div>
          </View>
          <View title="From far away">
            <div className="w-80">
              <ReactFlowProvider>
                <FarAway />
                <TreeBlock block={block} family={family} />
              </ReactFlowProvider>
            </div>
          </View>
        </div>
        <EditorPanel source={source} />
      </div>
    </TreeActionsContext.Provider>
  );
}
