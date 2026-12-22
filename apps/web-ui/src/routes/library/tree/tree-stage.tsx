/**
 * A tree of blocks as an editor shows it: its canvas, the zoom, the picker of blocks, the menu of
 * the right button, the keys and the tests, all on the document of `tree-document.ts`. The islands
 * and the panel around it are the editor's own, drawn inside it.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';

import { isMotionReduced, toast, useIsPhone } from '@nebulahome/ui';

import { blockIdOf } from '@/lib/block-ids';
import { blankAction, blankCondition, blankTrigger } from '@/library/automation-draft';
import { familyOfList, type BlockSlot } from '@/library/block-path';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { BlockPickerDialog } from '@/routes/library/block-picker-dialog';
import { useEditorShell, useEditorShellStore } from '@/routes/library/editor/document-store';
import { RunTraceContext, type RunTrace } from '@/routes/library/editor/history/run-trace';
import { useEditorShortcuts } from '@/routes/library/editor/shortcuts';
import {
  ACTION_CHOICE_GROUPS,
  CONDITION_CHOICE_GROUPS,
  TRIGGER_CHOICE_GROUPS,
  type EditorChoiceGroup,
} from '@/routes/library/editor-choices';
import { useBlockActions } from '@/routes/library/tree/block-actions';
import { faceOf } from '@/routes/library/tree/block-face';
import { useBlockClipboard } from '@/routes/library/tree/clipboard';
import { BlockContextMenu, type MenuTarget } from '@/routes/library/tree/context-menu';
import { copyOf, findBlock, insertAt } from '@/routes/library/tree/document-ops';
import { ZoomIsland } from '@/routes/library/tree/islands/zoom-island';
import { layoutTree, START_HEIGHT_GUESS } from '@/routes/library/tree/layout';
import { useBlockTest } from '@/routes/library/tree/test/use-block-test';
import { TreeCanvas } from '@/routes/library/tree/tree-canvas';
import { TreeActionsContext, type TreeActions } from '@/routes/library/tree/tree-context';
import { useTree, useTreeDocument } from '@/routes/library/tree/tree-document';
import { useTreeView, VIEW_MS, ZOOM } from '@/routes/library/tree/tree-view';

/** What the picker's Paste choice is called among the kinds. */
const PASTE = '__paste';

/** How long after the view starts moving a block shown from the list of changes glows. */
const GLOW_DELAY_MS = 380;

/** The zoom a run is drawn at when the whole tree does not fit at 90 %. */
const TRACE_ZOOM = 0.62;

/** What the stage needs. */
export type TreeStageProps = {
  /** The run drawn on the tree, or none. */
  readonly trace: RunTrace | null;

  /** Goes from the Code view to the tree; false when the code cannot be applied. */
  readonly toCanvas: () => boolean;

  /** Saves the document. */
  readonly onSave: () => void;

  /** What Escape does before it closes the panel; true when it did something. */
  readonly onEscape?: () => boolean;

  /** Called once the tree stands where it opens: measured, laid out and in view. */
  readonly onReady?: () => void;

  /** The zoom's island, which a run's dock keeps clear of. */
  readonly zoomIsland: RefObject<HTMLDivElement | null>;

  /** The islands, the panel and the dock. */
  readonly children: ReactNode;
};

/**
 * Renders the stage.
 *
 * @param props - See {@link TreeStageProps}.
 * @returns The tree and what is around it.
 */
export function TreeStage(props: TreeStageProps) {
  const { trace, toCanvas, onSave, onEscape, onReady, zoomIsland, children } = props;
  const { t } = useTranslation();
  const store = useEditorShellStore();
  const document = useTreeDocument();
  const tree = useTree();
  const house = useEditorHouse();
  const selectedId = useEditorShell((state) => state.selectedId);
  const isPanelOpen = useEditorShell(
    (state) => state.selectedId !== null || state.overlay !== null,
  );
  const panelWidth = useEditorShell((state) => state.panelWidth);
  const traceId = useEditorShell((state) => state.traceId);
  const isCanvas = useEditorShell((state) => state.view === 'canvas');
  const copied = useBlockClipboard((state) => state.copied);
  const [startHeight, setStartHeight] = useState<number | null>(null);
  const [isMapOn, setMapOn] = useState(true);
  const [picking, setPicking] = useState<BlockSlot | null>(null);
  const [menuTarget, setMenuTarget] = useState<MenuTarget | null>(null);
  const blockActions = useBlockActions();
  const test = useBlockTest();

  const layout = useMemo(
    () => layoutTree(tree, startHeight ?? START_HEIGHT_GUESS),
    [tree, startHeight],
  );
  const isPhone = useIsPhone();
  // On a phone the panel is a sheet, which takes nothing from the tree's width.
  const view = useTreeView(layout.bounds, isPanelOpen && !isPhone, panelWidth);

  // What the actions read when they run, not when they were made.
  const latest = useRef({ layout, view, test, toCanvas, onReady });

  useEffect(() => {
    latest.current = { layout, view, test, toCanvas, onReady };
  }, [layout, view, test, toCanvas, onReady]);

  // The view starts once the start card is measured, and the tree under it laid out.
  const isHome = useRef(false);

  /**
   * The view a run is drawn in: the whole tree when it fits at 90 %, else 62 % from its top.
   */
  const traceView = useCallback((): void => {
    const free = view.area();

    if (layout.bounds.height * ZOOM.home <= free.height) {
      view.fit(VIEW_MS.reveal);
    } else {
      view.goTo(
        free.x + free.width / 2,
        free.y + 16 - layout.bounds.y * TRACE_ZOOM,
        TRACE_ZOOM,
        VIEW_MS.reveal,
      );
    }
  }, [view, layout.bounds]);

  useEffect(() => {
    if (startHeight !== null && !isHome.current) {
      view.home();
      isHome.current = true;
      latest.current.onReady?.();
    }
  }, [startHeight, view]);

  // Drawing a run: nothing selected, History open beside it, the tree in view.
  const wasTracing = useRef(false);

  useEffect(() => {
    const isTracing = traceId !== null;

    if (isTracing && !wasTracing.current && startHeight !== null) {
      store.getState().openOverlay(isPhone ? null : 'history');
      traceView();
    }

    wasTracing.current = isTracing && startHeight !== null;
  }, [traceId, startHeight, store, traceView, isPhone]);

  // A block selected comes into sight: a node of the Then, or the start card holding the row.
  useEffect(() => {
    if (selectedId === null) {
      return;
    }

    const node =
      layout.nodes.find((each) => each.key === selectedId) ??
      (findBlock(tree, selectedId)?.family === 'action'
        ? undefined
        : layout.nodes.find((each) => each.kind === 'start'));

    if (node !== undefined) {
      view.reveal(node);
    }
    // Only when the selection changes: an edit of the selected block does not move the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const actions = useMemo(
    (): TreeActions => ({
      pick: setPicking,

      /**
       * Opens a block's menu.
       *
       * @param id - The block.
       * @param at - Where.
       */
      menu: (id, at) => {
        setMenuTarget({ id, at });
      },

      /**
       * Selects a block.
       *
       * @param id - Its id.
       */
      open: (id) => {
        store.getState().select(id);
      },

      /**
       * Brings a block to the middle and makes it glow, once the view is on its way.
       *
       * @param id - Its id.
       */
      show: (id) => {
        if (store.getState().view !== 'canvas' && !latest.current.toCanvas()) {
          return;
        }

        const { layout: laid, view: moving } = latest.current;
        const node =
          laid.nodes.find((each) => each.key === id) ??
          (findBlock(document.getTree(), id)?.family === 'action'
            ? undefined
            : laid.nodes.find((each) => each.kind === 'start'));

        if (node !== undefined) {
          moving.reveal(node, { isCentred: true });
        }

        globalThis.setTimeout(
          () => {
            store.getState().glowAt(id);
          },
          isMotionReduced() ? 0 : GLOW_DELAY_MS,
        );
      },
      test: {
        /**
         * Tests a block.
         *
         * @param id - The block.
         */
        run: (id) => {
          latest.current.test.run(id);
        },
        /**
         * Tests everything the tree does.
         *
         * @param id - What its light and its tag stand on.
         */
        runAll: (id) => {
          latest.current.test.runAll(id);
        },
        /** Stops the test under way. */
        stop: () => {
          latest.current.test.stop();
        },
      },
      /**
       * Takes the start card's height.
       *
       * @param height - As drawn.
       */
      setStartHeight: (height) => {
        setStartHeight((current) => (current === height ? current : height));
      },
    }),
    [store, document],
  );

  /**
   * Puts the block picked where the picker was opened.
   *
   * @param type - The kind picked.
   */
  const onPick = (type: string): void => {
    if (picking === null) {
      return;
    }

    const family = familyOfList(picking.list);
    const pasted = type === PASTE ? copied : null;
    const refusal = pasted === null ? null : document.kind.refusal(pasted.block, family);

    if (refusal !== null) {
      toast.warning({
        title: t('automationTree.block.notPasted', 'Not pasted'),
        message: refusal,
      });

      return;
    }

    const block =
      pasted !== null
        ? copyOf(pasted.block)
        : family === 'trigger'
          ? blankTrigger(type)
          : family === 'condition'
            ? blankCondition(type)
            : blankAction(type);
    const id = blockIdOf(block);
    const slot = picking;

    setPicking(null);
    document.edit((current) => insertAt(current, slot, block, family), { born: [id], select: id });
  };

  useEditorShortcuts({
    zoom: {
      /** Closer. */
      in: () => {
        view.zoomBy(ZOOM.step);
      },
      /** Farther. */
      out: () => {
        view.zoomBy(1 / ZOOM.step);
      },
      /** At its own size. */
      reset: () => {
        view.zoomTo(1);
      },
      /** The whole tree. */
      fit: () => {
        view.fit();
      },
    },
    onSave,
    ...(onEscape === undefined ? {} : { onEscape }),
    onCopy: blockActions.copy,
    ...(document.kind.isReadOnly
      ? {}
      : {
          onDuplicate: blockActions.duplicate,
          onRemove: blockActions.remove,
          onPaste: blockActions.pasteAfter,
        }),
  });

  return (
    <TreeActionsContext value={actions}>
      <RunTraceContext value={trace}>
        <div
          data-view={isCanvas ? 'canvas' : 'code'}
          className="tree-stage-canvas absolute inset-0"
        >
          <TreeCanvas
            layout={layout}
            view={view}
            isMapOn={isMapOn}
            isMeasured={startHeight !== null}
          />
        </div>
        {/* Before what is drawn around it: a run's dock measures it as it is laid out. */}
        {!isCanvas ? null : (
          <ZoomIsland
            ref={zoomIsland}
            view={view}
            map={{
              isOn: isMapOn,
              /** Shows or hides the map. */
              toggle: () => {
                setMapOn(!isMapOn);
              },
            }}
          />
        )}
        {children}
        <BlockContextMenu
          target={menuTarget}
          test={test}
          onClose={() => {
            setMenuTarget(null);
          }}
        />
        <BlockPickerDialog
          isOpen={picking !== null}
          onClose={() => {
            setPicking(null);
          }}
          {...pickerWords(picking === null ? 'action' : familyOfList(picking.list), t, (family) =>
            copied?.family !== family
              ? null
              : {
                  title: t('automationTree.picker.paste', 'Paste'),
                  lane: faceOf(copied.block, copied.family, house.names).lane,
                  choices: [
                    {
                      value: PASTE,
                      label: faceOf(copied.block, copied.family, house.names).kind,
                      description: faceOf(copied.block, copied.family, house.names).summary,
                      glyph: 'clipboard-paste',
                    },
                  ],
                },
          )}
          onPick={onPick}
        />
      </RunTraceContext>
    </TreeActionsContext>
  );
}

/**
 * The picker's words for a family.
 *
 * @param family - What it adds.
 * @param t - The translator.
 * @param pasteGroup - The Paste group for the family, when what was copied goes there.
 * @returns Its title, line and groups.
 */
function pickerWords(
  family: ReturnType<typeof familyOfList>,
  t: ReturnType<typeof useTranslation>['t'],
  pasteGroup: (family: ReturnType<typeof familyOfList>) => EditorChoiceGroup | null,
): Pick<Parameters<typeof BlockPickerDialog>[0], 'title' | 'description' | 'groups'> {
  const paste = pasteGroup(family);
  /**
   * The groups with Paste first, when there is something to paste.
   *
   * @param groups - The family's groups.
   * @returns The groups to offer.
   */
  const withPaste = (groups: readonly EditorChoiceGroup[]): readonly EditorChoiceGroup[] =>
    paste === null ? groups : [paste, ...groups];

  if (family === 'trigger') {
    return {
      title: t('automation.triggerBlocks.addATrigger', 'Add a trigger'),
      description: t('automationTree.picker.trigger', 'Starts this automation.'),
      groups: withPaste(TRIGGER_CHOICE_GROUPS),
    };
  }

  if (family === 'condition') {
    return {
      title: t('automationTree.picker.addCondition', 'Add a condition'),
      description: t('automationTree.picker.condition', 'Must match before actions run.'),
      groups: withPaste(CONDITION_CHOICE_GROUPS),
    };
  }

  return {
    title: t('automation.actionBlocks.addAnAction', 'Add an action'),
    description: t('automationTree.picker.action', 'An action or control block.'),
    groups: withPaste(ACTION_CHOICE_GROUPS),
  };
}
