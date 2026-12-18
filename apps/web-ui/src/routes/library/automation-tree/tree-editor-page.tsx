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

import type { AutomationView, JsonObject } from '@nebulahome/contracts';
import { ConfirmDialog, DetailPlaceholder, Refusal, toast, type MenuItem } from '@nebulahome/ui';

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
import { automationsFile, saveJsonFile } from '@/library/library-file';
import { runNow } from '@/library/run-now';
import { useRunningAutomations } from '@/live/use-running-automations';
import { EditorHouseProvider, useEditorHouse } from '@/routes/library/automation/editor-house';
import type { EditorEntry } from '@/routes/library/automation-row';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import {
  duplicateAt,
  findBlock,
  insertAt,
  removeAt,
} from '@/routes/library/automation-tree/document-ops';
import { EditorSaveBar } from '@/routes/library/automation-tree/editor-save-bar';
import {
  createEditorStore,
  EditorStoreProvider,
  useEditor,
  useEditorStore,
  type EditorStore,
} from '@/routes/library/automation-tree/editor-store';
import { IdentityIsland } from '@/routes/library/automation-tree/islands/identity-island';
import { ViewIsland } from '@/routes/library/automation-tree/islands/view-island';
import { ZoomIsland } from '@/routes/library/automation-tree/islands/zoom-island';
import { layoutTree, START_HEIGHT_GUESS } from '@/routes/library/automation-tree/layout';
import { useEditorShortcuts } from '@/routes/library/automation-tree/shortcuts';
import { STARTERS, type StarterKey } from '@/routes/library/automation-tree/starters';
import { TreeCanvas } from '@/routes/library/automation-tree/tree-canvas';
import {
  TreeActionsContext,
  type TreeActions,
} from '@/routes/library/automation-tree/tree-context';
import { useTreeView } from '@/routes/library/automation-tree/tree-view';
import { BlockPickerDialog } from '@/routes/library/block-picker-dialog';
import {
  ACTION_CHOICE_GROUPS,
  CONDITION_CHOICE_GROUPS,
  TRIGGER_CHOICE_GROUPS,
} from '@/routes/library/editor-choices';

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

  // A new automation's first save gives it an address; the editor stays the same one through it.
  const [created, setCreated] = useState<string | null>(null);
  const key = automationId === undefined || automationId === created ? 'new' : automationId;

  return (
    <EditorHouseProvider>
      <EditorLoader key={key} automationId={automationId} onCreated={setCreated} />
    </EditorHouseProvider>
  );
}

/**
 * Reads the automation, then opens the editor on it.
 *
 * @param props - Which automation, and what to call once a new one is saved.
 * @param props.automationId - Its id; undefined for a new one.
 * @param props.onCreated - Called with a new automation's id once it is saved.
 * @returns The editor, or where it stands while it is read.
 */
function EditorLoader(props: {
  readonly automationId: string | undefined;
  readonly onCreated: (id: string) => void;
}) {
  const { automationId, onCreated } = props;
  const { t } = useTranslation();
  const location = useLocation();
  const entry = (location.state ?? {}) as EntryState;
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

  // Seeded once, from a read that is not under way (RULES.md 15.2: derived in render).
  if (store === null && existing.data !== undefined && !existing.isFetching) {
    const opened = createEditorStore(draftFrom(existing.data));

    if (entry.overlay === 'history') {
      opened.getState().openOverlay('history');
    }

    if (entry.showRun !== undefined) {
      opened.getState().showRun(entry.showRun);
    }

    setStore(opened);
  }

  if (store === null) {
    return (
      <Stage>
        <div className="flex size-full items-center justify-center">
          {existing.isError ? (
            <Refusal>{toMessage(existing.error)}</Refusal>
          ) : (
            <DetailPlaceholder>{t('library.library.reading', 'Reading…')}</DetailPlaceholder>
          )}
        </div>
      </Stage>
    );
  }

  return (
    <EditorStoreProvider store={store}>
      <Stage>
        <ReactFlowProvider>
          <Editor automationId={automationId} saved={existing.data} onCreated={onCreated} />
        </ReactFlowProvider>
      </Stage>
    </EditorStoreProvider>
  );
}

/**
 * The editor's ground: the whole page, running on under the rail.
 *
 * @param props - What it holds.
 * @param props.children - The editor.
 * @returns The stage.
 */
function Stage(props: { readonly children: React.ReactNode }) {
  return (
    <div className="absolute inset-y-0 right-0 left-[calc(-1*var(--rail-inset,0px))] overflow-hidden bg-well">
      {props.children}
    </div>
  );
}

/** What the editor needs. */
type EditorProps = {
  readonly automationId: string | undefined;

  /** The automation as it was read; undefined for a new one. */
  readonly saved: AutomationView | undefined;

  readonly onCreated: (id: string) => void;
};

/**
 * The editor, its document in the store.
 *
 * @param props - See {@link EditorProps}.
 * @returns The canvas, the islands and the save bar.
 */
function Editor(props: EditorProps) {
  const { saved, onCreated } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const store = useEditorStore();
  const house = useEditorHouse();
  const draft = useEditor((state) => state.draft);
  const selectedId = useEditor((state) => state.selectedId);
  const isPanelOpen = useEditor((state) => state.selectedId !== null || state.overlay !== null);
  const [automationId, setAutomationId] = useState(props.automationId);
  const isNew = automationId === undefined;
  const running = useRunningAutomations((state) =>
    automationId === undefined ? undefined : state.running.get(automationId),
  );
  const [startHeight, setStartHeight] = useState<number | null>(null);
  const [picking, setPicking] = useState<BlockSlot | null>(null);
  const [isSaving, setSaving] = useState(false);
  const [isSwitching, setSwitching] = useState(false);
  const [isDeleting, setDeleting] = useState(false);
  const [isAskingDelete, setAskingDelete] = useState(false);

  const layout = useMemo(
    () => layoutTree(draft, startHeight ?? START_HEIGHT_GUESS),
    [draft, startHeight],
  );
  const view = useTreeView(layout.bounds, isPanelOpen);

  // The view starts once the start card is measured, and the tree under it laid out.
  const isHome = useRef(false);

  useEffect(() => {
    if (startHeight !== null && !isHome.current) {
      view.home();
      isHome.current = true;
    }
  }, [startHeight, view]);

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
       * Selects a block.
       *
       * @param id - Its id.
       */
      open: (id) => {
        store.getState().select(id);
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
    [store],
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
      family === 'trigger'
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
  const save = useCallback(async (): Promise<void> => {
    const current = store.getState().draft;

    if (current.triggers.length === 0) {
      toast.warning({
        title: t('automationTree.save.addTrigger', 'Add a trigger first'),
        message: t('automationTree.save.addTriggerNote', 'Without one it never runs.'),
      });

      return;
    }

    if (current.then.length === 0) {
      toast.warning({
        title: t('automationTree.save.addAction', 'Add an action first'),
        message: t('automationTree.save.addActionNote', 'Without one it does nothing.'),
      });

      return;
    }

    const body = toCreate(
      automationId === undefined
        ? { ...current, key: toKey(current.name) === '' ? 'automation' : toKey(current.name) }
        : current,
    );

    if (!body.ok) {
      toast.error({
        title: t('library.automationEditor.notSaved', 'Not saved'),
        message: body.problems.slice(0, 4).join(' · '),
      });

      return;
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

      store.getState().markSaved(current);
      queryClient.setQueryData([...LIBRARY_QUERY_KEYS.automations, answer.id], answer);
      await queryClient.invalidateQueries({
        queryKey: LIBRARY_QUERY_KEYS.automations,
        exact: true,
      });
      toast.success({
        title: t('automationTree.save.saved', 'Saved'),
        message: t('automationTree.save.savedNote', '{{name}} is up to date with your changes.', {
          name: answer.name,
        }),
      });

      if (automationId === undefined) {
        setAutomationId(answer.id);
        onCreated(answer.id);
        void navigate(`/automations/${answer.id}`, { replace: true });
      }
    } catch (error: unknown) {
      toast.error({
        title: t('library.automationEditor.notSavedTitle', 'The automation was not saved'),
        message: toMessage(error),
      });
    } finally {
      setSaving(false);
    }
  }, [automationId, navigate, onCreated, queryClient, store, t]);

  /** Puts the saved version back, with Undo in the toast. */
  const discard = (): void => {
    store.getState().discard();
    toast.info({
      title: t('automationTree.save.discarded', 'Discarded'),
      message: t('automationTree.save.discardedNote', 'Back to the saved version.'),
      action: {
        label: t('common.undo', 'Undo'),
        /** Brings the changes back. */
        onSelect: () => {
          store.getState().undo();
        },
      },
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
        toast.info(
          isEnabled
            ? {
                title: t('automationTree.switch.on', 'Turned on'),
                message: t('automationTree.switch.onNote', 'It runs whenever its triggers fire.'),
              }
            : {
                title: t('automationTree.switch.off', 'Turned off'),
                message: t(
                  'automationTree.switch.offNote',
                  'Its triggers are ignored until you turn it on. Run now still works.',
                ),
              },
        );
      })
      .catch((error: unknown) => {
        toast.error({
          title: t('automationTree.switch.failed', 'It was not switched'),
          message: toMessage(error),
        });
      })
      .finally(() => {
        setSwitching(false);
      });
  };

  /**
   * Copies a block right after itself.
   *
   * @param id - The block.
   */
  const onDuplicate = (id: string): void => {
    const copied = duplicateAt(store.getState().draft, id);

    if (copied !== null) {
      store.getState().edit(() => copied.draft, { born: [copied.id], select: copied.id });
      toast.success({ title: t('automationTree.block.duplicated', 'Duplicated') });
    }
  };

  /**
   * Takes a block out, with Undo in the toast.
   *
   * @param id - The block.
   */
  const onRemove = (id: string): void => {
    const place = findBlock(store.getState().draft, id);

    // A block in no list - a wait's trigger - is removed with the block that holds it.
    if (place === null) {
      return;
    }

    if (place.slot === null) {
      return;
    }

    const label = faceOf(place.block, place.family, house.names).summary;

    store.getState().edit((current) => removeAt(current, id), {
      ...(store.getState().selectedId === id ? { select: null } : {}),
    });
    toast.info({
      title: t('automationTree.block.removed', 'Removed'),
      message: `“${label}”`,
      action: {
        label: t('common.undo', 'Undo'),
        /** Puts it back. */
        onSelect: () => {
          store.getState().undo();
        },
      },
    });
  };

  useEditorShortcuts({
    view,
    /** Saves. */
    onSave: () => {
      void save();
    },
    onDuplicate,
    onRemove,
  });

  /** Goes back to the list, which shows the automation's row. */
  const back = (): void => {
    void navigate('/automations', {
      state: automationId === undefined ? null : { returnedFrom: automationId },
    });
  };

  /**
   * Says a new automation must be saved before it can do that.
   *
   * @param message - What it can do once saved.
   */
  const saveFirst = (message: string): void => {
    toast.info({ title: t('automationTree.saveFirst', 'Save it first'), message });
  };

  const menu: MenuItem[] = [
    {
      label: t('automationTree.menu.duplicate', 'Duplicate'),
      description: t('automationTree.menu.duplicateNote', 'A copy you can change'),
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
            t(
              'automationTree.saveFirstDuplicate',
              'A new automation can be duplicated once it is saved.',
            ),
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
                '“{{name}}” starts off, so the two don’t run twice.',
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
              title: t('automationList.notDuplicated', 'It was not copied'),
              message: toMessage(error),
            });
          });
      },
    },
    {
      label: t('automationTree.menu.export', 'Export'),
      description: t('automationTree.menu.exportNote', 'This automation as a .json file'),
      icon: 'download',

      /** Saves the automation as it now is in a file. */
      onSelect: () => {
        const current = store.getState().draft;
        const fileKey = current.key === '' ? toKey(current.name) || 'automation' : current.key;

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
      description: t('automationTree.menu.deleteNote', 'Remove the automation'),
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
      <TreeCanvas layout={layout} view={view} isMeasured={startHeight !== null} />
      <IdentityIsland
        lastRun={saved?.lastRun ?? null}
        running={running}
        isNew={isNew}
        isSwitching={isSwitching}
        onBack={back}
        onSwitch={onSwitch}
      />
      <ViewIsland
        menu={menu}
        onRunNow={() => {
          if (automationId === undefined) {
            saveFirst(
              t('automationTree.saveFirstRun', 'A new automation can run once it is saved.'),
            );
          } else {
            void runNow(automationId);
          }
        }}
      />
      <ZoomIsland view={view} />
      <EditorSaveBar
        isSaving={isSaving}
        onDiscard={discard}
        onSave={() => {
          void save();
        }}
      />
      <BlockPickerDialog
        isOpen={picking !== null}
        onClose={() => {
          setPicking(null);
        }}
        {...pickerWords(picking === null ? 'action' : familyOfList(picking.list), t)}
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
          'It stops running at once. Its past runs stay in the history until they expire.',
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
                  'Its past runs stay in the history until they expire.',
                ),
              });
              void navigate('/automations');
            })
            .catch((error: unknown) => {
              setDeleting(false);
              toast.error({
                title: t('automationTree.notDeleted', 'It was not deleted'),
                message: toMessage(error),
              });
            });
        }}
      />
    </TreeActionsContext>
  );
}

/**
 * The picker's words for a family.
 *
 * @param family - What it adds.
 * @param t - The translator.
 * @returns Its title, line and groups.
 */
function pickerWords(
  family: ReturnType<typeof familyOfList>,
  t: ReturnType<typeof useTranslation>['t'],
): Pick<Parameters<typeof BlockPickerDialog>[0], 'title' | 'description' | 'groups'> {
  if (family === 'trigger') {
    return {
      title: t('automation.triggerBlocks.addATrigger', 'Add a trigger'),
      description: t('automationTree.picker.trigger', 'Something that wakes the automation.'),
      groups: TRIGGER_CHOICE_GROUPS,
    };
  }

  if (family === 'condition') {
    return {
      title: t('automationTree.picker.addCondition', 'Add a condition'),
      description: t('automationTree.picker.condition', 'Something that must hold before it acts.'),
      groups: CONDITION_CHOICE_GROUPS,
    };
  }

  return {
    title: t('automation.actionBlocks.addAnAction', 'Add an action'),
    description: t(
      'automationTree.picker.action',
      'Something to do, or a block that holds other actions.',
    ),
    groups: ACTION_CHOICE_GROUPS,
  };
}
