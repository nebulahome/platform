/**
 * Writing an automation as a tree (`/automations/new`, `/automations/:automationId`).
 *
 * The canvas is the whole page, running on under the rail: the start card with When and If, the
 * Then's blocks as a tree, three glass islands over it, the save bar rising at the bottom while
 * something is not saved. A child route of the list, which stays mounted under it (AT1).
 *
 * **The document is seeded once, from a fresh read.** An automation already in the cache - opened
 * a moment after its switch was flipped in the list - is read again first, or the page would start
 * from the old copy and save it back. A new automation opens empty, or as the starter it was
 * opened from (unsaved, so the save bar already shows); its first save gives it a key made from
 * its name, unique, and the page its address, in place.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactFlowProvider } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router';

import { type AutomationView, type JsonObject } from '@nebulahome/contracts';
import {
  ConfirmDialog,
  isMotionReduced,
  Loading,
  type MenuItem,
  Refusal,
  toast,
  useIsPhone,
} from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { toMessage } from '@/lib/error-message';
import {
  deleteAutomation,
  fetchAutomation,
  LIBRARY_QUERY_KEYS,
  updateAutomation,
} from '@/library/api';
import {
  blankAction,
  blankCondition,
  blankTrigger,
  draftFrom,
  emptyDraft,
  toCreate,
  toKey,
  type AutomationDraft,
} from '@/library/automation-draft';
import { familyOfList, type BlockSlot } from '@/library/block-path';
import { createWithFreeKey } from '@/library/create-automation';
import { duplicateAutomation } from '@/library/duplicate-automation';
import type { ImportedAutomation } from '@/library/ha-import';
import { automationsFile, saveJsonFile } from '@/library/library-file';
import { runNow } from '@/library/run-now';
import { useRunningAutomations } from '@/live/use-running-automations';
import { EditorHouseProvider, useEditorHouse } from '@/routes/library/automation/editor-house';
import type { EditorEntry } from '@/routes/library/automation-row';
import { useBlockActions } from '@/routes/library/automation-tree/block-actions';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { useBlockClipboard } from '@/routes/library/automation-tree/clipboard';
import { TreeCodeView } from '@/routes/library/automation-tree/code/tree-code-view';
import { useTreeCode } from '@/routes/library/automation-tree/code/use-tree-code';
import { BlockContextMenu, type MenuTarget } from '@/routes/library/automation-tree/context-menu';
import {
  carryDraftBlockIds,
  copyOf,
  findBlock,
  insertAt,
} from '@/routes/library/automation-tree/document-ops';
import {
  createEditorStore,
  EditorStoreProvider,
  useEditor,
  useEditorStore,
  type EditorStore,
} from '@/routes/library/automation-tree/editor-store';
import { TreeActionsIsland } from '@/routes/library/automation-tree/islands/tree-actions-island';
import { TreeIdentityIsland } from '@/routes/library/automation-tree/islands/tree-identity-island';
import { ZoomIsland } from '@/routes/library/automation-tree/islands/zoom-island';
import { layoutTree, START_HEIGHT_GUESS } from '@/routes/library/automation-tree/layout';
import { StageMorphContext, useStage, useStageMorph } from '@/routes/library/automation-tree/morph';
import { EditorPanel } from '@/routes/library/automation-tree/panel/editor-panel';
import { STARTERS, type StarterKey } from '@/routes/library/automation-tree/starters';
import { useBlockTest } from '@/routes/library/automation-tree/test/use-block-test';
import { useAutomationRunSource } from '@/routes/library/automation-tree/trace/use-run-source';
import { traceOf } from '@/routes/library/automation-tree/trace/use-run-trace';
import { TreeCanvas } from '@/routes/library/automation-tree/tree-canvas';
import {
  TreeActionsContext,
  type TreeActions,
} from '@/routes/library/automation-tree/tree-context';
import { useTreeView, VIEW_MS, ZOOM } from '@/routes/library/automation-tree/tree-view';
import { BlockPickerDialog } from '@/routes/library/block-picker-dialog';
import { isDirty, isSameDocument } from '@/routes/library/editor/document-store';
import { RunDock } from '@/routes/library/editor/history/run-dock';
import { RunTraceContext } from '@/routes/library/editor/history/run-trace';
import { ImportDialog } from '@/routes/library/editor/import-dialog';
import { useLeaveGuard } from '@/routes/library/editor/leave-guard';
import { useEditorShortcuts } from '@/routes/library/editor/shortcuts';
import { undoAction } from '@/routes/library/editor/undo-action';
import { useEditorKey, type KeptEditor } from '@/routes/library/editor/use-editor-key';
import { useOneAtATime } from '@/routes/library/editor/use-one-at-a-time';
import { useSavedNote } from '@/routes/library/editor/use-saved-note';
import {
  ACTION_CHOICE_GROUPS,
  CONDITION_CHOICE_GROUPS,
  TRIGGER_CHOICE_GROUPS,
  type EditorChoiceGroup,
} from '@/routes/library/editor-choices';
import { LibraryImportFlow } from '@/routes/library/library-import-flow';

/** What the picker's Paste choice is called among the kinds. */
const PASTE = '__paste';

/** How long after the view starts moving a block shown from the list of changes glows. */
const GLOW_DELAY_MS = 380;

/** The zoom a run is drawn at when the whole tree does not fit at 90 %. */
const TRACE_ZOOM = 0.62;

/** How the editor was opened: from a row, from New automation or a starter. */
type EntryState = Partial<EditorEntry> & { readonly starter?: StarterKey };

/**
 * The store a new automation opens with: empty, or a starter not saved yet.
 *
 * @param starterKey - The starter it was opened from, if any.
 * @param untitled - What a new automation is called until it is named.
 * @returns The store.
 */
function newStore(starterKey: StarterKey | undefined, untitled: string): EditorStore {
  const starter = STARTERS.find((each) => each.key === starterKey);
  const blank: AutomationDraft = { ...emptyDraft(), name: untitled };

  if (starter === undefined) {
    return createEditorStore(blank);
  }

  return createEditorStore(
    {
      ...draftFrom({
        key: '',
        name: text(starter.name),
        description: text(starter.description),
        mode: 'single',
        maxRuntimeMs: 300_000,
        isEnabled: true,
        definition: starter.definition as never,
      }),
      icon: starter.icon,
    },
    blank,
  );
}

/**
 * Renders the editor.
 *
 * @returns The page.
 */
export function TreeEditorPage() {
  const { automationId } = useParams();
  const key = useEditorKey(automationId);

  return (
    <EditorHouseProvider>
      <EditorLoader key={key} editorKey={key} automationId={automationId} />
    </EditorHouseProvider>
  );
}

/**
 * Reads the automation, then opens the editor on it.
 *
 * @param props - Which automation.
 * @param props.automationId - Its id; undefined for a new one.
 * @param props.editorKey - The editor's key, handed to the address a first save gives.
 * @returns The editor, or where it stands while it is read.
 */
function EditorLoader(props: {
  readonly automationId: string | undefined;
  readonly editorKey: string;
}) {
  const { automationId, editorKey } = props;
  const { t } = useTranslation();
  const location = useLocation();
  const entry = (location.state ?? {}) as EntryState;
  const stage = useRef<HTMLDivElement>(null);
  const stageMorph = useStageMorph(stage, entry.morphFrom);
  const [store, setStore] = useState<EditorStore | null>(() =>
    automationId === undefined
      ? newStore(entry.starter, t('automationTree.identity.untitled', 'New automation'))
      : null,
  );
  const existing = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.automations, automationId ?? 'new'],
    enabled: automationId !== undefined && store === null,

    /**
     * Reads the automation being edited.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request when the page goes away.
     * @returns The automation.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      fetchAutomation(automationId ?? '', signal),
  });

  // Seeded once, from a read that is over and went well (RULES.md 15.2: derived in render): when the
  // fresh one fails, or waits for the network, what is in the cache is an old copy to write back.
  if (store === null && existing.isSuccess && existing.fetchStatus === 'idle') {
    const opened = createEditorStore(draftFrom(existing.data));

    if (entry.overlay === 'history') {
      opened.getState().openOverlay('history');
    }

    if (entry.showRun !== undefined) {
      opened.getState().showRun(entry.showRun);
    }

    setStore(opened);
  }

  // One stage from the first frame to the last, whatever it shows: it is what grows out of the
  // list and closes back onto it, and a second element would show unclipped.
  return (
    <StageMorphContext value={stageMorph}>
      <div
        ref={stage}
        data-tree-stage
        className="absolute inset-y-0 right-0 left-[calc(-1*var(--rail-inset,0px))] overflow-hidden bg-canvas"
      >
        {store === null ? (
          <div className="flex size-full items-center justify-center">
            {existing.isError && existing.fetchStatus === 'idle' ? (
              <Refusal>{toMessage(existing.error)}</Refusal>
            ) : (
              <Loading size="page" />
            )}
          </div>
        ) : (
          <EditorStoreProvider store={store}>
            <ReactFlowProvider>
              <Editor automationId={automationId} saved={existing.data} editorKey={editorKey} />
            </ReactFlowProvider>
          </EditorStoreProvider>
        )}
      </div>
    </StageMorphContext>
  );
}

/** What the editor needs. */
type EditorProps = {
  readonly automationId: string | undefined;

  /** The automation as it was read; undefined for a new one. */
  readonly saved: AutomationView | undefined;

  /** The editor's key, handed to the address a first save gives. */
  readonly editorKey: string;
};

/**
 * The editor, its document in the store.
 *
 * @param props - See {@link EditorProps}.
 * @returns The canvas, the islands and the save bar.
 */
function Editor(props: EditorProps) {
  const { saved, editorKey } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const store = useEditorStore();
  const draft = useEditor((state) => state.draft);
  const selectedId = useEditor((state) => state.selectedId);
  const isPanelOpen = useEditor((state) => state.selectedId !== null || state.overlay !== null);
  const panelWidth = useEditor((state) => state.panelWidth);
  const [automationId, setAutomationId] = useState(props.automationId);
  const isNew = automationId === undefined;
  const running = useRunningAutomations((state) =>
    automationId === undefined ? undefined : state.running.get(automationId),
  );
  const [startHeight, setStartHeight] = useState<number | null>(null);
  const [picking, setPicking] = useState<BlockSlot | null>(null);
  const [menuTarget, setMenuTarget] = useState<MenuTarget | null>(null);
  const [imported, setImported] = useState<ImportedAutomation | null>(null);
  const [isImporting, setImporting] = useState(false);
  const copied = useBlockClipboard((state) => state.copied);
  const house = useEditorHouse();
  const [isSaving, setSaving] = useState(false);
  const [isJustSaved, showSaved] = useSavedNote();
  const identity = useRef<HTMLDivElement>(null);
  const zoomIsland = useRef<HTMLDivElement>(null);
  const [isSwitching, setSwitching] = useState(false);
  const [isDeleting, setDeleting] = useState(false);
  const [isAskingDelete, setAskingDelete] = useState(false);

  const layout = useMemo(
    () => layoutTree(draft, startHeight ?? START_HEIGHT_GUESS),
    [draft, startHeight],
  );
  const isPhone = useIsPhone();
  // On a phone the panel is a sheet, which takes nothing from the tree's width.
  const view = useTreeView(layout.bounds, isPanelOpen && !isPhone, panelWidth);
  const { switchView, applyCode } = useTreeCode();

  // What the actions read when they run, not when they were made.
  const latest = useRef({ layout, view });

  useEffect(() => {
    latest.current = { layout, view };
  }, [layout, view]);

  // The view starts once the start card is measured, and the tree under it laid out.
  const isHome = useRef(false);
  const traceId = useEditor((state) => state.traceId);
  const editorView = useEditor((state) => state.view);
  const source = useAutomationRunSource(automationId);
  const tracedRun = source.runs.find((run) => run.id === traceId);
  const trace = useMemo(
    () => (tracedRun === undefined ? null : traceOf(tracedRun, draft)),
    [tracedRun, draft],
  );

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
      (findBlock(draft, selectedId)?.family === 'action'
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
        if (store.getState().view === 'code' && !switchView('canvas')) {
          return;
        }

        const { layout: laid, view: moving } = latest.current;
        const node =
          laid.nodes.find((each) => each.key === id) ??
          (findBlock(store.getState().draft, id)?.family === 'action'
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
      /**
       * Takes the start card's height.
       *
       * @param height - As drawn.
       */
      setStartHeight: (height) => {
        setStartHeight((current) => (current === height ? current : height));
      },
    }),
    [store, switchView],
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
    const block =
      type === PASTE && copied !== null
        ? copyOf(copied.block)
        : family === 'trigger'
          ? blankTrigger(type)
          : family === 'condition'
            ? blankCondition(type)
            : blankAction(type);
    const id = blockIdOf(block);
    const slot = picking;

    setPicking(null);
    store.getState().edit((current) => insertAt(current, slot, block, family), {
      born: [id],
      select: id,
    });
  };

  /**
   * Validates the document and saves it: created the first time, changed after.
   */
  const saveOnce = useCallback(async (): Promise<boolean> => {
    // What is saved is what is on the page, code just typed included.
    if (!applyCode()) {
      return false;
    }

    const current = store.getState().draft;

    if (current.triggers.length === 0) {
      toast.warning({
        title: t('automationTree.save.addTrigger', 'Add a trigger first'),
        message: t('automationTree.save.addTriggerNote', 'Add at least one trigger before saving.'),
      });

      return false;
    }

    if (current.then.length === 0) {
      toast.warning({
        title: t('automationTree.save.addAction', 'Add an action first'),
        message: t('automationTree.save.addActionNote', 'Add at least one action before saving.'),
      });

      return false;
    }

    const body = toCreate(
      automationId === undefined ? { ...current, key: toKey(current.name) } : current,
    );

    if (!body.ok) {
      toast.error({
        title: t('library.automationEditor.notSaved', 'Not saved'),
        message: body.problems.slice(0, 4).join(' · '),
      });

      return false;
    }

    setSaving(true);

    try {
      const answer =
        automationId === undefined
          ? await createWithFreeKey(body.body)
          : await updateAutomation(automationId, {
              name: body.body.name,
              description: body.body.description,
              icon: body.body.icon ?? null,
              definition: body.body.definition,
              mode: body.body.mode,
              maxRuntimeMs: body.body.maxRuntimeMs,
              isEnabled: body.body.isEnabled,
            });

      const synced = carryDraftBlockIds(current, draftFrom(answer));

      if (isSameDocument(store.getState().draft, current)) {
        const { selectedId: currentSelectedId } = store.getState();

        store.setState({
          draft: synced,
          savedDraft: synced,
          ...(currentSelectedId !== null && findBlock(synced, currentSelectedId) === null
            ? { selectedId: null }
            : {}),
        });
      } else {
        store.getState().markSaved(synced);
      }
      queryClient.setQueryData([...LIBRARY_QUERY_KEYS.automations, answer.id], answer);
      await queryClient.invalidateQueries({
        queryKey: LIBRARY_QUERY_KEYS.automations,
        exact: true,
      });
      // «Saved» stands in the actions island for a moment, in place of a toast.
      showSaved();

      if (automationId === undefined) {
        // The versions Undo goes back to were made before it had a key.
        store.getState().revise((version) => ({ ...version, key: answer.key }));
        setAutomationId(answer.id);
        void navigate(`/automations/${answer.id}`, {
          replace: true,
          state: { editorKey } satisfies KeptEditor,
        });
      }

      return true;
    } catch (error: unknown) {
      toast.error({
        title: t('library.automationEditor.notSavedTitle', 'The automation was not saved'),
        message: toMessage(error),
      });

      return false;
    } finally {
      setSaving(false);
    }
  }, [applyCode, automationId, editorKey, navigate, queryClient, showSaved, store, t]);
  const save = useOneAtATime(saveOnce);

  /**
   * Runs the automation now; with changes not saved yet, it saves them first, so what runs is
   * what is on the tree.
   */
  const saveThenRun = async (): Promise<void> => {
    if (isDirty(store.getState()) && !(await save())) {
      return;
    }

    if (automationId === undefined) {
      saveFirst(t('automationTree.saveFirstRun', 'Save this automation before running it.'));
    } else {
      await runNow(automationId);
    }
  };

  /** Puts the saved version back, with Undo in the toast. */
  const discard = (): void => {
    store.getState().discard();
    toast.info({
      title: t('automationTree.save.discarded', 'Discarded'),
      message: t('automationTree.save.discardedNote', 'Reverted to saved version.'),
      action: undoAction(store),
    });
  };

  /**
   * Turns the automation on or off, at once.
   *
   * @param isEnabled - On or off.
   */
  const onSwitch = (isEnabled: boolean): void => {
    if (automationId === undefined) {
      return;
    }

    setSwitching(true);
    updateAutomation(automationId, { isEnabled })
      .then(async (answer) => {
        store.getState().setEnabled(isEnabled);
        queryClient.setQueryData([...LIBRARY_QUERY_KEYS.automations, answer.id], answer);
        await queryClient.invalidateQueries({
          queryKey: LIBRARY_QUERY_KEYS.automations,
          exact: true,
        });
      })
      .catch((error: unknown) => {
        toast.error({
          title: t('automationTree.switch.failed', 'Could not update state'),
          message: toMessage(error),
        });
      })
      .finally(() => {
        setSwitching(false);
      });
  };

  const blockActions = useBlockActions();

  const stage = useStage();
  const blockTest = useBlockTest();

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
    /** Saves. */
    onSave: () => {
      void save();
    },
    onDuplicate: blockActions.duplicate,
    onRemove: blockActions.remove,
    onCopy: blockActions.copy,
    onPaste: blockActions.pasteAfter,
  });

  /** Goes back to the list, which shows the automation's row. */
  const guard = useLeaveGuard({
    name: draft.name,
    onSave: save,

    /**
     * Leaves: back to the list closing onto the automation's row, elsewhere at once.
     *
     * @param to - Where.
     * @param state - What the place is handed.
     */
    onLeave: (to, state) => {
      if (to === '/automations') {
        void stage.close(automationId).then(() => {
          void navigate(to, { state });
        });
      } else {
        void navigate(to, state === undefined ? {} : { state });
      }
    },
  });

  /** Goes back to the list, which shows the automation's row; asks first with changes. */
  const back = (): void => {
    guard.leave('/automations', automationId === undefined ? null : { returnedFrom: automationId });
  };

  /**
   * Says a new automation must be saved before it can do that.
   *
   * @param message - What it can do once saved.
   */
  const saveFirst = (message: string): void => {
    toast.info({ title: t('automationTree.saveFirst', 'Save first'), message });
  };

  const menu: MenuItem[] = [
    {
      label: t('automationTree.menu.duplicate', 'Duplicate'),
      description: t('automationTree.menu.duplicateNote', 'Create an editable copy'),
      icon: 'copy-plus',

      /** Copies the saved automation, the copy off. */
      onSelect: () => {
        const current =
          automationId === undefined
            ? undefined
            : (queryClient.getQueryData<AutomationView>([
                ...LIBRARY_QUERY_KEYS.automations,
                automationId,
              ]) ?? saved);

        if (automationId === undefined || current === undefined) {
          saveFirst(
            t('automationTree.saveFirstDuplicate', 'Save this automation before duplicating it.'),
          );

          return;
        }

        const names = new Set(
          (
            queryClient.getQueryData<readonly AutomationView[]>(LIBRARY_QUERY_KEYS.automations) ??
            []
          ).map((each) => each.name),
        );

        duplicateAutomation(current, names)
          .then(async ({ copy, name }) => {
            await queryClient.invalidateQueries({
              queryKey: LIBRARY_QUERY_KEYS.automations,
              exact: true,
            });
            toast.success({
              title: t('automationList.duplicated', 'Duplicated'),
              message: t(
                'automationList.duplicatedNote',
                '“{{name}}” starts disabled so the two do not run twice.',
                { name },
              ),
              action: {
                label: t('common.open', 'Open'),
                /** Opens the copy. */
                onSelect: () => {
                  void navigate(`/automations/${copy.id}`);
                },
              },
            });
          })
          .catch((error: unknown) => {
            toast.error({
              title: t('automationList.notDuplicated', 'Could not duplicate automation'),
              message: toMessage(error),
            });
          });
      },
    },
    {
      label: t('automationTree.menu.export', 'Export'),
      description: t('automationTree.menu.exportNote', 'Download as .json'),
      icon: 'download',

      /** Saves the automation as it now is in a file. */
      onSelect: () => {
        const current = store.getState().draft;
        const fileKey = current.key === '' ? toKey(current.name) : current.key;

        const definition: unknown = {
          triggers: current.triggers,
          if: current.if,
          then: current.then,
        };

        saveJsonFile(
          automationsFile([
            {
              key: fileKey,
              name: current.name,
              description: current.description,
              icon: current.icon,
              mode: current.mode,
              maxRuntimeMs: current.maxRuntimeMs,
              isEnabled: current.isEnabled,
              definition: definition as JsonObject,
            },
          ]),
          `${fileKey}.json`,
        );
        toast.success({
          title: t('automationList.exported', 'Exported'),
          message: `${fileKey}.json`,
        });
      },
    },
    {
      label: t('automationTree.menu.delete', 'Delete'),
      description: t('automationTree.menu.deleteNote', 'Remove this automation'),
      icon: 'trash-2',
      tone: 'danger',

      /** Asks before deleting it; a new one is only left. */
      onSelect: () => {
        if (automationId === undefined) {
          void navigate('/automations');
        } else {
          setAskingDelete(true);
        }
      },
    },
  ];

  return (
    <TreeActionsContext value={actions}>
      <RunTraceContext value={trace}>
        <div data-view={editorView} className="tree-stage-canvas absolute inset-0">
          <TreeCanvas layout={layout} view={view} isMeasured={startHeight !== null} />
        </div>
        <TreeCodeView />
        <TreeIdentityIsland
          ref={identity}
          lastRun={saved?.lastRun ?? null}
          running={running}
          isNew={isNew}
          isSwitching={isSwitching}
          onBack={back}
          onSwitch={onSwitch}
        />
        <TreeActionsIsland
          onView={switchView}
          menu={menu.toSpliced(1, 0, {
            label: t('automationTree.menu.import', 'Import…'),
            description: t('automationTree.menu.importNote', 'Import a .json file'),
            icon: 'upload',
            /** Opens the Import dialog. */
            onSelect: () => {
              setImporting(true);
            },
          })}
          isSaving={isSaving}
          isRunning={running !== undefined}
          isNew={isNew}
          isJustSaved={isJustSaved}
          identity={identity}
          onSave={() => {
            void save();
          }}
          onDiscard={discard}
          onRunNow={() => {
            void saveThenRun();
          }}
        />
        <LibraryImportFlow
          kind="automations"
          isSingle
          isQuiet
          takenKeys={[]}
          onImport={(result) => {
            const [item] = result.kind === 'automations' ? result.items : [];

            setImported(item ?? null);
          }}
        >
          {(unused, readFile) => (
            <ImportDialog
              isOpen={isImporting}
              {...importWords(imported, t)}
              onFile={readFile}
              onApply={(way) => {
                if (imported === null || !applyCode()) {
                  return null;
                }

                const read = draftFrom(imported);

                store
                  .getState()
                  .edit(
                    (current) =>
                      way === 'append'
                        ? { ...current, then: [...current.then, ...read.then] }
                        : { ...current, triggers: read.triggers, if: read.if, then: read.then },
                    { select: null },
                  );

                return way === 'append'
                  ? t('automationTree.import.added', {
                      count: read.then.length,
                      defaultValue_one: 'Added {{count}} action at the end',
                      defaultValue_other: 'Added {{count}} actions at the end',
                    })
                  : t('automationTree.import.imported', 'Imported');
              }}
              onClose={() => {
                setImporting(false);
                setImported(null);
              }}
            />
          )}
        </LibraryImportFlow>
        {editorView === 'code' ? null : <ZoomIsland ref={zoomIsland} view={view} />}
        <EditorPanel source={source} onTest={blockTest.run} />
        <RunDock source={source} beside={zoomIsland} />
        {guard.dialog}
        <BlockContextMenu
          target={menuTarget}
          test={blockTest}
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
        <ConfirmDialog
          isOpen={isAskingDelete}
          onClose={() => {
            setAskingDelete(false);
          }}
          title={t('library.automations.deleteName', 'Delete {{name}}?', { name: draft.name })}
          description={t(
            'library.automations.itStopsRunningAt',
            'Stops running immediately. Past runs remain in history until they expire.',
          )}
          confirmLabel={t('common.delete', 'Delete')}
          isBusy={isDeleting}
          onConfirm={() => {
            if (automationId === undefined) {
              return;
            }

            setDeleting(true);
            deleteAutomation(automationId)
              .then(async () => {
                await queryClient.invalidateQueries({
                  queryKey: LIBRARY_QUERY_KEYS.automations,
                  exact: true,
                });
                toast.success({
                  title: t('automationList.deleted', '{{name}} deleted', { name: draft.name }),
                  message: t(
                    'library.automations.itStopsRunningAtHistory',
                    'Past runs remain in history until they expire.',
                  ),
                });
                void navigate('/automations');
              })
              .catch((error: unknown) => {
                setDeleting(false);
                toast.error({
                  title: t('automationTree.notDeleted', 'Could not delete automation'),
                  message: toMessage(error),
                });
              });
          }}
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

/**
 * The Import dialog's words for an automation: what the file holds, and what each way keeps.
 *
 * @param item - The automation read from the file, or null while none is.
 * @param t - The translator.
 * @returns The words.
 */
function importWords(
  item: ImportedAutomation | null,
  t: ReturnType<typeof useTranslation>['t'],
): Pick<Parameters<typeof ImportDialog>[0], 'lead' | 'chosen' | 'ways'> {
  const read = item === null ? null : draftFrom(item);

  return {
    lead: t('automationTree.import.lead', 'Import an automation from a JSON file.'),
    chosen:
      read === null
        ? null
        : {
            name: read.name,
            detail: [
              t('automationTree.import.triggers', {
                count: read.triggers.length,
                defaultValue_one: '{{count}} trigger',
                defaultValue_other: '{{count}} triggers',
              }),
              t('automationTree.import.conditions', {
                count: read.if.length,
                defaultValue_one: '{{count}} condition',
                defaultValue_other: '{{count}} conditions',
              }),
              t('automationTree.import.actions', {
                count: read.then.length,
                defaultValue_one: '{{count}} action',
                defaultValue_other: '{{count}} actions',
              }),
            ].join(' · '),
          },
    ways: {
      append: {
        label: t('automationTree.import.append', 'Append actions'),
        note: t(
          'automationTree.import.appendNote',
          'Keeps existing blocks; ignores triggers and conditions.',
        ),
      },
      replace: {
        label: t('automationTree.import.replace', 'Replace everything'),
        note: t(
          'automationTree.import.replaceNote',
          'Replaces triggers, conditions, and actions. Undo restores them.',
        ),
      },
    },
  };
}
