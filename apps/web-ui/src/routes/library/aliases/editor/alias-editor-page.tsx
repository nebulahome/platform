/**
 * An alias in its editor (`/aliases/:aliasId`): where each value comes from, the alias alive, and
 * what it does, on the canvas of every editor. An action opens in the automations' own tree, over
 * the flow, and has an address: `?part=brightness&action=…`, so a reload and the browser's Back
 * stay inside.
 *
 * **The alias is seeded once, from a fresh read**, as an automation is. It is read again after that
 * as the house changes it: what is being written stays, and is measured from the new version
 * (`rebase`). What its stored values hold is not part of it.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactFlowProvider } from '@xyflow/react';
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
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';

import { type AliasDetail, type AliasPartDef } from '@nebulahome/contracts';
import {
  Button,
  cn,
  Loading,
  isMotionReduced,
  Modal,
  ModalActions,
  Refusal,
  toast,
  useIsPhone,
  type MenuItem,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { toMessage, whyFailed } from '@/lib/error-message';
import { actionOf, draftFromAlias, updateFrom, withPart } from '@/library/alias-draft';
import { partLabel } from '@/library/alias-model';
import { canFollow } from '@/library/alias-new';
import { failingCases, type CaseRun } from '@/library/alias-trial';
import { fetchAlias, LIBRARY_QUERY_KEYS, updateAlias } from '@/library/api';
import {
  actionDocument,
  givenBy,
  actionTree,
  prepareAliasTest,
} from '@/routes/library/aliases/action/action-document';
import { useActionMorph } from '@/routes/library/aliases/action/action-morph';
import { OpenActionContext, type OpenAction } from '@/routes/library/aliases/action/start-lanes';
import { DeleteAliasDialog } from '@/routes/library/aliases/alias-dialogs';
import {
  AliasActionsContext,
  useAliasActions,
  type AliasActions,
} from '@/routes/library/aliases/editor/alias-actions';
import { aliasChanges } from '@/routes/library/aliases/editor/alias-changes';
import {
  aliasToCode,
  readAliasCode,
  useAliasCode,
} from '@/routes/library/aliases/editor/alias-code';
import { useAliasHistory, type AliasEntry } from '@/routes/library/aliases/editor/alias-history';
import { AliasScopeProvider, useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import {
  actionKey,
  AliasStoreProvider,
  createAliasStore,
  partId,
  partOfId,
  useAlias,
  useAliasStore,
  WHEN_ID,
  type AliasStore,
} from '@/routes/library/aliases/editor/alias-store';
import { AliasCodeView } from '@/routes/library/aliases/editor/code/alias-code-view';
import { blockerOf } from '@/routes/library/aliases/editor/flow/flow-face';
import { FlowView, sayCopied } from '@/routes/library/aliases/editor/flow/flow-view';
import {
  ActionIdentityIsland,
  AliasIdentityIsland,
} from '@/routes/library/aliases/editor/islands/alias-islands';
import { AliasPanel } from '@/routes/library/aliases/editor/panel/alias-panel';
import { useAliasEdits } from '@/routes/library/aliases/editor/use-alias-edits';
import { useAliasCommands } from '@/routes/library/aliases/use-alias-commands';
import { EditorHouseProvider } from '@/routes/library/automation/editor-house';
import type { EditorEntry } from '@/routes/library/automation-row';
import { CodeView } from '@/routes/library/editor/code/code-view';
import { isDirty, type EditorView } from '@/routes/library/editor/document-store';
import { HistoryPanelBody, HistoryPanelFoot } from '@/routes/library/editor/history/history-panel';
import { RunDock } from '@/routes/library/editor/history/run-dock';
import type { RunSource } from '@/routes/library/editor/history/run-source';
import { ActionsIsland } from '@/routes/library/editor/islands/actions-island';
import { useLeaveGuard } from '@/routes/library/editor/leave-guard';
import { useEditorShortcuts } from '@/routes/library/editor/shortcuts';
import { StageMorphContext, useStage, useStageMorph } from '@/routes/library/editor/stage-morph';
import { undoAction } from '@/routes/library/editor/undo-action';
import { useOneAtATime } from '@/routes/library/editor/use-one-at-a-time';
import { useSavedNote } from '@/routes/library/editor/use-saved-note';
import { EntityPicker } from '@/routes/library/entity-picker/entity-picker';
import { useTests } from '@/routes/library/tree/test/test-store';
import { traceOf } from '@/routes/library/tree/trace-of';
import { useTreeActions } from '@/routes/library/tree/tree-context';
import { TreeDocumentContext } from '@/routes/library/tree/tree-document';
import { TreeStage } from '@/routes/library/tree/tree-stage';

/** How often what cannot be heard of is read again: how its actions went. */
const REREAD_MS = 20_000;

/** The least width the three columns stand side by side in. */
const COLUMNS_WIDTH = 760;

/** What the panel takes from the flow's width besides its own: its margins. */
const PANEL_MARGIN = 36;

/** How far apart what was saved lights up. */
const SAVED_GAP_MS = 110;

/** How long after a view changes what is pointed at lights up. */
const GLOW_DELAY_MS = 380;

/** The views an address may ask for, from before the editor had them side by side. */
const TABS: Readonly<Record<string, EditorView | 'history'>> = {
  code: 'script',
  file: 'code',
  history: 'history',
};

/**
 * Renders the editor.
 *
 * @returns The page.
 */
export function AliasEditorPage() {
  const { aliasId = '' } = useParams();

  return (
    <EditorHouseProvider>
      <AliasLoader key={aliasId} aliasId={aliasId} />
    </EditorHouseProvider>
  );
}

/**
 * Reads the alias, then opens the editor on it.
 *
 * @param props - Which alias.
 * @param props.aliasId - Its id.
 * @returns The editor, or where it stands while it is read.
 */
function AliasLoader(props: { readonly aliasId: string }) {
  const { aliasId } = props;
  const entry = (useLocation().state ?? {}) as Partial<EditorEntry>;
  const [search] = useSearchParams();
  const stage = useRef<HTMLDivElement>(null);
  const stageMorph = useStageMorph(stage, entry.morphFrom);
  const [store, setStore] = useState<AliasStore | null>(null);
  const existing = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.aliases, aliasId],
    refetchInterval: REREAD_MS,

    /**
     * Reads the alias whole.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the read when the page goes away.
     * @returns The alias, what it reads and what uses it.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => fetchAlias(aliasId, signal),
  });
  const { data } = existing;

  // Seeded once, from a read that is over and went well (RULES.md 15.2: derived in render): when the
  // fresh one fails, or waits for the network, what is in the cache is an old copy to write back.
  if (store === null && existing.isSuccess && existing.fetchStatus === 'idle') {
    const opened = createAliasStore(draftFromAlias(existing.data.alias));
    const tab = search.get('tab') ?? '';
    // The JSON is for developer mode, as the island that leads to it.
    const asked =
      entry.overlay ?? (tab === 'file' && !existing.data.developerMode ? undefined : TABS[tab]);

    if (asked === 'history') {
      opened.getState().openOverlay('history');
    } else if (asked !== undefined) {
      opened.getState().setView(asked);
    }

    setStore(opened);
  }

  // The marks of this alias's tests and saves are not the next one's.
  useEffect(
    () => () => {
      useTests.getState().reset();
    },
    [aliasId],
  );

  // One stage from the first frame to the last, whatever it shows: it is what grows out of the
  // list and closes back onto it.
  return (
    <StageMorphContext value={stageMorph}>
      <div
        ref={stage}
        data-tree-stage
        className={cn(
          'absolute inset-y-0 right-0 left-[calc(-1*var(--rail-inset,0px))] overflow-hidden bg-canvas',
          store !== null && 'max-sm:z-30',
        )}
      >
        <div className="absolute inset-0 max-sm:[--rail-inset:0px]">
          {store === null || data === undefined ? (
            <div className="flex size-full items-center justify-center">
              {existing.isError && existing.fetchStatus === 'idle' ? (
                <Refusal>{toMessage(existing.error)}</Refusal>
              ) : (
                <Loading size="page" />
              )}
            </div>
          ) : (
            <AliasStoreProvider store={store}>
              <AliasScopeProvider detail={data}>
                <ReactFlowProvider>
                  <Editor detail={data} />
                </ReactFlowProvider>
              </AliasScopeProvider>
            </AliasStoreProvider>
          )}
        </div>
      </div>
    </StageMorphContext>
  );
}

/**
 * The editor, its alias in the store.
 *
 * @param props - The alias.
 * @param props.detail - The alias as last read.
 * @returns The flow or the tree, the islands and the panel.
 */
function Editor(props: { readonly detail: AliasDetail }) {
  const { detail } = props;
  const { alias } = detail;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const store = useAliasStore();
  const scope = useAliasScope();
  const { defs, valueOf, house, reading, canWrite, canCode, issuesOf, customFields } = scope;
  const can = useSession((state) => state.can);
  const edits = useAliasEdits();
  const draft = useAlias((state) => state.draft);
  const view = useAlias((state) => state.view);
  const hasText = useAlias((state) => state.codeText !== null);
  const traceId = useAlias((state) => state.traceId);
  const [search, setSearch] = useSearchParams();

  // What the server has now goes under what is being written. A text being written was made from
  // what there was: it is applied first.
  useEffect(() => {
    if (!hasText) {
      store.getState().rebase(draftFromAlias(alias));
    }
  }, [store, alias, hasText]);
  const [isSaving, setSaving] = useState(false);
  const [isSwitching, setSwitching] = useState(false);
  const [isJustSaved, showSaved] = useSavedNote();
  const [failing, setFailing] = useState<readonly CaseRun[] | null>(null);
  const [choosing, setChoosing] = useState<AliasPartDef | null>(null);
  const [codeAt, setCodeAt] = useState<string | null>(null);
  const [isDeleting, setDeleting] = useState(false);
  const identity = useRef<HTMLDivElement>(null);
  const zoomIsland = useRef<HTMLDivElement>(null);
  const flowLayer = useRef<HTMLDivElement>(null);
  const treeLayer = useRef<HTMLDivElement>(null);
  const { switchView, applyCode } = useAliasCode();
  const commands = useAliasCommands();
  const stage = useStage();
  const part = search.get('part');
  const actionId = search.get('action');
  const openDef = defs.find((def) => def.key === part);
  const isOpen =
    openDef !== undefined &&
    actionId !== null &&
    actionOf(draft, openDef.key, actionId) !== undefined;
  const open = useMemo(
    (): OpenAction | null => (isOpen ? { def: openDef, id: actionId } : null),
    [isOpen, openDef, actionId],
  );
  const morph = useActionMorph(
    flowLayer,
    treeLayer,
    open === null ? null : { part: open.def.key, action: open.id },
  );

  // What was open in the flow, to be put back as the tree is left.
  const kept = useRef<{ readonly selectedId: string | null } | null>(null);

  /**
   * Goes back to the flow, which is as it was left.
   */
  const closeAction = useCallback((): void => {
    morph.leaveTree();
    setSearch((current) => {
      current.delete('part');
      current.delete('action');

      return current;
    });
  }, [morph, setSearch]);

  // An action gone - taken out, or by Undo - leaves nothing to show.
  useEffect(() => {
    if ((part !== null || actionId !== null) && !isOpen) {
      setSearch(
        (current) => {
          current.delete('part');
          current.delete('action');

          return current;
        },
        { replace: true },
      );
    }
  }, [part, actionId, isOpen, setSearch]);

  // Each place has its own choice: the flow's comes back with it.
  const wasOpen = useRef(isOpen);
  const lastOpen = useRef(open);

  useEffect(() => {
    if (open !== null) {
      lastOpen.current = open;
    }
  }, [open]);

  useEffect(() => {
    if (wasOpen.current && !isOpen) {
      const { selectedId, showRun } = store.getState();
      const left = lastOpen.current;

      // The focus goes back to the block the tree came out of.
      if (left !== null) {
        flowLayer.current
          ?.querySelector<HTMLElement>(
            `[data-action="${CSS.escape(left.def.key)}/${CSS.escape(left.id)}"] button`,
          )
          ?.focus({ preventScroll: true });
      }

      showRun(null);

      if (partOfId(selectedId) === null) {
        store.getState().select(kept.current?.selectedId ?? null);
      }
    }

    wasOpen.current = isOpen;
  }, [isOpen, store]);

  /**
   * Opens an action in its tree.
   *
   * @param key - The value it is of.
   * @param id - Its id.
   * @param isNew - Whether it was just added: what starts it is then chosen.
   * @returns False when it stays where it is: what is written in the JSON cannot be read.
   */
  const openAction = useCallback(
    (key: string, id: string, isNew = false): boolean => {
      const state = store.getState();

      if (state.view !== 'canvas' && !switchView('canvas')) {
        return false;
      }

      if (partOfId(state.selectedId) !== null || state.selectedId === null) {
        kept.current = { selectedId: state.selectedId };
      }

      morph.leaveFlow(key, id);
      state.select(isNew ? WHEN_ID : null);
      setSearch((current) => {
        current.set('part', key);
        current.set('action', id);

        return current;
      });

      return true;
    },
    [morph, setSearch, store, switchView],
  );

  const whole = useAliasHistory();
  const ofAction = useAliasHistory(
    open === null ? { part: '', action: '' } : { part: open.def.key, action: open.id },
  );
  const source: RunSource<AliasEntry> = open === null ? whole : ofAction;
  const traced = [...ofAction.runs, ...whole.runs].find((entry) => entry.id === traceId);
  const tracedRun = traced?.kind === 'action' ? traced.run : undefined;
  const openTree = useMemo(() => {
    const action = open === null ? undefined : actionOf(draft, open.def.key, open.id);

    return action === undefined ? null : { triggers: [], if: action.if, then: action.then };
  }, [draft, open]);
  const trace = useMemo(
    () => (tracedRun === undefined || openTree === null ? null : traceOf(tracedRun, openTree)),
    [tracedRun, openTree],
  );

  // A run shown from History is drawn on its own action's tree, unless the tree was just left or the
  // action is gone since.
  useEffect(() => {
    const state = store.getState();

    if (tracedRun === undefined || isOpen || state.traceId !== tracedRun.id) {
      return;
    }

    if (actionOf(state.draft, tracedRun.part, tracedRun.actionId) === undefined) {
      state.showRun(null);
    } else {
      if (!openAction(tracedRun.part, tracedRun.actionId)) {
        state.showRun(null);
      }
    }
  }, [store, tracedRun, isOpen, openAction]);

  /**
   * Validates the alias and saves what changed.
   *
   * @param isForced - Whether to save although some of its cases no longer pass.
   * @returns True once it is saved.
   */
  const saveAs = useCallback(
    async (isForced: boolean): Promise<boolean> => {
      // What is saved is what is on the page, text just typed included.
      if (!applyCode()) {
        return false;
      }

      // And what others changed meanwhile, which waited for the text to be applied.
      store.getState().rebase(draftFromAlias(alias));

      const { draft: current, savedDraft } = store.getState();
      const blocker = blockerOf({ defs, draft: current, issuesOf });

      if (blocker !== null) {
        toast.error({
          title: t('aliasEditor.save.cannot', 'It cannot be saved yet'),
          message: blocker,
        });

        return false;
      }

      if (!isForced && current.cases.length > 0) {
        const failed = await failingCases(current.code, current.cases, alias.memory);

        if (failed.length > 0) {
          setFailing(failed);

          return false;
        }
      }

      setSaving(true);

      try {
        const changes = aliasChanges(current, savedDraft);
        const answer = await updateAlias(alias.id, updateFrom(savedDraft, current));

        // What was typed while it was being saved is not saved, and stays a change.
        store.getState().markSaved(current);
        store.getState().rebase(draftFromAlias(answer));
        queryClient.setQueryData<AliasDetail>([...LIBRARY_QUERY_KEYS.aliases, alias.id], (read) =>
          read === undefined ? read : { ...read, alias: answer },
        );
        await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.aliases });
        showSaved();

        // What was saved lights up once, from the first to the last.
        const touched = new Set(
          changes.items.flatMap((item) =>
            item.kind === 'details' || item.kind === 'removed'
              ? []
              : [item.piece === 'part' ? item.id : actionKey(item.part, item.action)],
          ),
        );

        [...touched].forEach((id, index) => {
          window.setTimeout(() => {
            useTests.getState().flash(id, 'success');
          }, index * SAVED_GAP_MS);
        });

        return true;
      } catch (error: unknown) {
        toast.error({
          title: t('aliasEditor.save.failed', 'The alias was not saved'),
          ...whyFailed(error),
        });

        return false;
      } finally {
        setSaving(false);
      }
    },
    [alias, applyCode, defs, issuesOf, queryClient, showSaved, store, t],
  );
  const save = useOneAtATime(useCallback(async () => saveAs(false), [saveAs]));
  const onSave = useCallback((): void => {
    // The code's own Ctrl+S comes here with nothing changed as well.
    if (isDirty(store.getState())) {
      void save();
    }
  }, [save, store]);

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
   * Enables the alias or disables it, at once: it is no part of what Save writes.
   *
   * @param isEnabled - Which.
   */
  const onSwitch = useCallback(
    (isEnabled: boolean): void => {
      setSwitching(true);
      updateAlias(alias.id, { isEnabled })
        .then(async (answer) => {
          queryClient.setQueryData<AliasDetail>(
            [...LIBRARY_QUERY_KEYS.aliases, alias.id],
            (read) => (read === undefined ? read : { ...read, alias: answer }),
          );
          await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.aliases });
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
    },
    [alias.id, queryClient, t],
  );

  const guard = useLeaveGuard({
    name: draft.name,
    onSave: save,

    /**
     * Leaves: back to the list closing onto the alias's row, elsewhere at once.
     *
     * @param to - Where.
     * @param state - What the place is handed.
     */
    onLeave: (to, state) => {
      if (to === '/aliases') {
        void stage.close(alias.id).then(() => {
          void navigate(to, { state });
        });
      } else {
        void navigate(to, state === undefined ? {} : { state });
      }
    },
  });

  const aliasMenu: MenuItem[] = [
    ...(canWrite
      ? [
          {
            label: t('automationTree.menu.duplicate', 'Duplicate'),
            description: t('aliasEditor.menu.duplicateNote', 'A copy, disabled'),
            icon: 'copy-plus' as const,
            /** Copies the alias as saved. */
            onSelect: () => {
              commands.duplicate(alias);
            },
          },
        ]
      : []),
    {
      label: t('automationTree.menu.export', 'Export'),
      description: t('automationTree.menu.exportNote', 'Download as .json'),
      icon: 'download',
      /** Saves it in a file. */
      onSelect: () => {
        commands.exportFile([alias]);
      },
    },
    ...(canWrite
      ? [
          {
            label: t('automationTree.menu.delete', 'Delete'),
            icon: 'trash-2' as const,
            tone: 'danger' as const,
            /** Asks before deleting it. */
            onSelect: () => {
              setDeleting(true);
            },
          },
        ]
      : []),
  ];

  /**
   * Tests an action from the flow: its steps, in order, with the value as it is.
   *
   * @param key - The value it is of.
   * @param id - The action.
   */
  const testAction = useCallback(
    (key: string, id: string): void => {
      const def = defs.find((each) => each.key === key);
      const action = actionOf(store.getState().draft, key, id);

      if (def === undefined || action === undefined) {
        return;
      }

      const prepared = prepareAliasTest(
        alias.id,
        'action',
        { type: 'sequence', actions: action.then },
        () => givenBy(action.when, valueOf(def)),
      );

      if ('problem' in prepared) {
        toast.warning({
          title: t('automationTree.test.notWhole', 'Cannot be tested yet'),
          message: prepared.problem,
        });

        return;
      }

      const block = actionKey(key, id);
      const testId = crypto.randomUUID();

      useTests.getState().start({ id: block, testId, isRunning: true, reply: null });
      useTests.getState().light(block, true);
      prepared
        .start(testId)
        .then((reply) => {
          const isWorked = reply.kind === 'action' && reply.result !== 'failed';

          useTests.getState().flash(block, isWorked ? 'success' : 'danger');

          if (isWorked) {
            toast.success({ title: t('aliasEditor.test.worked', 'It worked') });
          } else {
            toast.error({
              title: t('aliasEditor.test.failed', 'A step did not work'),
              message: reply.kind === 'action' ? (reply.error ?? '') : '',
            });
          }
        })
        .catch((error: unknown) => {
          useTests.getState().flash(block, 'danger');
          toast.error({
            title: t('aliasEditor.test.failed', 'A step did not work'),
            ...whyFailed(error),
          });
        })
        .finally(() => {
          useTests.getState().light(block, false);
          useTests.getState().end(null);
        });
    },
    [alias.id, defs, store, t, valueOf],
  );

  /**
   * Shows the code.
   *
   * @param name - The function to bring into sight.
   */
  const openCode = useCallback(
    (name?: string): void => {
      if (switchView('script')) {
        setCodeAt(name ?? null);
        store.getState().select(null);
      }
    },
    [store, switchView],
  );

  /**
   * Brings a piece into sight and makes it glow once.
   *
   * @param id - A value, an action, or a block inside one.
   */
  const show = useCallback(
    (id: string): void => {
      if (store.getState().view !== 'canvas' && !switchView('canvas')) {
        return;
      }

      const { draft: current, savedDraft } = store.getState();
      const change = aliasChanges(current, savedDraft).items.find(
        (item) => item.kind !== 'details' && item.id === id,
      );

      if (change !== undefined && change.kind !== 'details' && change.piece === 'block') {
        openAction(change.part, change.action);
      } else if (isOpen) {
        closeAction();
      }

      globalThis.setTimeout(
        () => {
          store.getState().glowAt(id);
          flowLayer.current
            ?.querySelector(
              id.startsWith('a:')
                ? `[data-action="${CSS.escape(id.slice(2)).replaceAll('\\/', '/')}"]`
                : `[data-part="${CSS.escape(partOfId(id) ?? '')}"]`,
            )
            ?.scrollIntoView({
              block: 'nearest',
              behavior: isMotionReduced() ? 'auto' : 'smooth',
            });
        },
        isMotionReduced() ? 0 : GLOW_DELAY_MS,
      );
    },
    [closeAction, isOpen, openAction, store, switchView],
  );

  const actions: AliasActions = {
    ...edits,
    openAction,
    testAction,
    chooseInput: setChoosing,
    /**
     * Adds a value, asking first what it follows when it can only be another's.
     *
     * @param def - The value.
     */
    addPart: (def) => {
      if (def.kind === 'picture' || def.kind === 'rooms') {
        // It can only be another's: which one comes first.
        setChoosing(def);
      } else {
        edits.putPart(def);
      }
    },
    openCode,
    show,
    aliasMenu: [
      {
        label: t('editor.view.details', 'Details'),
        icon: 'sliders-horizontal',
        /** Opens them. */
        onSelect: () => {
          store.getState().openOverlay('details');
        },
      },
      ...(canWrite
        ? [
            {
              label: alias.isEnabled
                ? t('automationTree.panel.disable', 'Disable')
                : t('automationTree.panel.enable', 'Enable'),
              icon: alias.isEnabled ? ('circle-slash' as const) : ('circle-check' as const),
              /** Disables it, or enables it again. */
              onSelect: () => {
                onSwitch(!alias.isEnabled);
              },
            },
          ]
        : []),
      {
        label: t('aliasEditor.menu.copyId', 'Copy ID'),
        icon: 'copy',
        /** Copies its address. */
        onSelect: () => {
          sayCopied(alias.entityId, t);
        },
      },
      ...aliasMenu,
    ],
  };

  // Read by the same function while the house around it changes, or each reading would start the
  // tree's listeners over and take a test's answer with them.
  const getTree = useMemo(
    () => (open === null ? null : actionTree(store, { def: open.def, action: open.id })),
    [open, store],
  );
  const document = useMemo(
    () =>
      open === null || getTree === null
        ? null
        : actionDocument(store, { aliasId: alias.id, def: open.def, action: open.id }, getTree, {
            isReadOnly: !canWrite,
            /**
             * The house as it is now.
             *
             * @returns It.
             */
            house: () => house,
            /**
             * What the value is now.
             *
             * @returns It.
             */
            now: () => valueOf(open.def),
            /**
             * What its number is written from.
             *
             * @returns It.
             */
            reading: () => reading,
            /** Takes the action out. */
            onRemove: () => {
              edits.removeAction(open.def, open.id);
            },
          }),
    [open, getTree, store, alias.id, canWrite, house, valueOf, reading, edits],
  );
  const toCode = useCallback(() => aliasToCode(alias, draft), [alias, draft]);
  const chosenConfig = choosing === null ? undefined : draft.parts[choosing.key];
  const isChoosingMany = chosenConfig?.from === 'entities';
  const hasCode = Object.values(draft.parts).some((config) => config.from === 'code');
  const isScriptShown = canCode || hasCode || draft.code !== '';
  const isCanvas = view === 'canvas';

  /**
   * The island of the actions.
   *
   * @param primary - What the place is for.
   * @returns The island.
   */
  const actionsIsland = (primary?: Parameters<typeof ActionsIsland>[0]['primary']) => (
    <ActionsIsland
      menu={aliasMenu}
      canvas={{
        label:
          open === null
            ? t('aliasEditor.view.flow', 'Flow')
            : t('automationTree.view.tree', 'Tree'),
        icon: 'workflow',
      }}
      text={{ label: t('aliasEditor.view.json', 'JSON'), icon: 'code-xml' }}
      {...(isScriptShown
        ? { script: { label: t('aliasEditor.view.code', 'Code'), icon: 'braces' } }
        : {})}
      onView={switchView}
      primary={primary}
      onSave={onSave}
      onDiscard={discard}
      isSaving={isSaving}
      isJustSaved={isJustSaved}
      identity={identity}
    />
  );
  const history = {
    body: <HistoryPanelBody source={source} />,
    foot: <HistoryPanelFoot source={source} />,
  };

  return (
    <AliasActionsContext value={actions}>
      <OpenActionContext value={open}>
        <FlowLayer ref={flowLayer} isShown={open === null} isCanvas={isCanvas} />
        {view === 'script' ? (
          <AliasCodeView functionName={codeAt} onFunction={setCodeAt} onSave={onSave} />
        ) : null}
        <CodeView
          toCode={toCode}
          check={(text) => readAliasCode(text, alias, customFields)}
          fileName={`${alias.key}.alias.json`}
          label={t('aliasEditor.json.label', 'Alias as JSON')}
          changedWords={(count) =>
            t('aliasEditor.json.changed', {
              count,
              defaultValue_one: '{{count}} line changed · applied as you leave the JSON',
              defaultValue_other: '{{count}} lines changed · applied as you leave the JSON',
            })
          }
          sameWords={t('aliasEditor.json.same', 'Matches the alias')}
          isReadOnly={!canWrite}
        />
        {document === null ? (
          <>
            <FlowKeys onSave={onSave} />
            <AliasIdentityIsland
              ref={identity}
              isSwitching={isSwitching}
              onSwitch={onSwitch}
              onBack={() => {
                guard.leave('/aliases', { returnedFrom: alias.id });
              }}
            />
            {actionsIsland()}
            <AliasPanel history={history} />
          </>
        ) : (
          <TreeDocumentContext value={document}>
            <div ref={treeLayer} className="contents">
              <TreeStage
                key={`${open?.def.key ?? ''}/${open?.id ?? ''}`}
                trace={trace}
                toCanvas={() => switchView('canvas')}
                onSave={onSave}
                onReady={morph.enterTree}
                onEscape={() => {
                  const { selectedId, overlay } = store.getState();

                  // With nothing open beside it, Escape goes back to the alias.
                  if (selectedId === null && overlay === null) {
                    closeAction();

                    return true;
                  }

                  return false;
                }}
                zoomIsland={zoomIsland}
              >
                <ActionIdentityIsland ref={identity} onBack={closeAction} />
                <TestAll canTest={canWrite && can('entity:control')}>{actionsIsland}</TestAll>
                <AliasPanel history={history} />
                <RunDock source={ofAction} beside={zoomIsland} />
              </TreeStage>
            </div>
          </TreeDocumentContext>
        )}
        {guard.dialog}
        <EntityPicker
          isOpen={choosing !== null}
          onClose={() => {
            setChoosing(null);
          }}
          title={
            choosing === null
              ? ''
              : t('aliasEditor.input.chooseFor', 'Choose for {{part}}', {
                  part: partLabel(choosing),
                })
          }
          isMultiple={isChoosingMany}
          value={
            chosenConfig?.from === 'entities'
              ? chosenConfig.entities
              : chosenConfig?.from === 'entity' && chosenConfig.entity !== ''
                ? [chosenConfig.entity]
                : []
          }
          accept={(entity) =>
            choosing !== null && entity.entityId !== alias.entityId && canFollow(choosing, entity)
          }
          onChoose={(entities) => {
            const [first] = entities;
            const def = choosing;

            setChoosing(null);

            if (def === null || first === undefined) {
              return;
            }

            if (chosenConfig === undefined) {
              edits.putPart(def, { from: 'entity', entity: first.entityId });

              return;
            }

            store
              .getState()
              .edit(
                (current) =>
                  withPart(current, def.key, (config) =>
                    config.from === 'entities'
                      ? { ...config, entities: entities.map((entity) => entity.entityId) }
                      : config.from === 'entity'
                        ? { ...config, entity: first.entityId }
                        : config,
                  ),
                { select: partId(def.key) },
              );
          }}
        />
        <CasesDialog
          failing={failing}
          onClose={() => {
            setFailing(null);
          }}
          onForce={() => {
            setFailing(null);
            void saveAs(true);
          }}
        />
        <DeleteAliasDialog
          alias={isDeleting ? { id: alias.id, name: alias.name } : null}
          isOnItsPage
          onClose={() => {
            setDeleting(false);
          }}
        />
      </OpenActionContext>
    </AliasActionsContext>
  );
}

/**
 * The flow's own ground, which stays while an action's tree is over it.
 *
 * @param props - How it stands.
 * @param props.isShown - Whether it is what is shown, and not a tree.
 * @param props.isCanvas - Whether the alias is drawn, and not written.
 * @param props.ref - Its element.
 * @returns The flow.
 */
function FlowLayer(props: {
  readonly isShown: boolean;
  readonly isCanvas: boolean;
  readonly ref: RefObject<HTMLDivElement | null>;
}) {
  const { isShown, isCanvas, ref } = props;
  const isPhone = useIsPhone();
  const isPanelOpen = useAlias((state) => state.selectedId !== null || state.overlay !== null);
  const panelWidth = useAlias((state) => state.panelWidth);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;

    if (element === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    // From its left inset to its far edge: what the panel takes is counted below, at once, and
    // not as the inset grows towards it.
    const observer = new ResizeObserver(() => {
      setWidth(element.clientWidth - Number.parseFloat(getComputedStyle(element).paddingLeft));
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [ref]);

  const isBeside = isPanelOpen && !isPhone && isShown;
  const free = width - (isBeside ? panelWidth + PANEL_MARGIN : 24);

  return (
    <div
      ref={ref}
      data-view={isCanvas ? 'canvas' : 'code'}
      inert={!isShown || !isCanvas}
      // eslint-disable-next-line react/forbid-dom-props -- the room the panel takes, as wide as it was made
      style={{ paddingRight: isBeside ? panelWidth + PANEL_MARGIN : undefined }}
      className={cn(
        'alias-canvas tree-stage-canvas absolute inset-0 overflow-auto pt-24 pr-6 pb-16 pl-[calc(var(--rail-inset,0px)+24px)] transition-[padding] duration-360 ease-out',
        'max-sm:px-3 max-sm:pt-20 max-sm:pb-24',
        !isShown && 'invisible',
      )}
    >
      {width === 0 ? null : <FlowView isNarrow={isPhone || free < COLUMNS_WIDTH} />}
    </div>
  );
}

/**
 * The keys of the flow: on the action that has the focus, and on the value that is chosen.
 *
 * @param props - What the page does.
 * @param props.onSave - Saves the alias.
 * @returns Nothing.
 */
function FlowKeys(props: { readonly onSave: () => void }) {
  const { onSave } = props;
  const { defs, canWrite } = useAliasScope();
  const actions = useAliasActions();
  /**
   * What a key is about.
   *
   * @param id - An action, or a value.
   * @returns The value, and the action when it is one; null for anything else.
   */
  const aimOf = (
    id: string,
  ): { readonly def: AliasPartDef; readonly action: string | null } | null => {
    const [part = '', action = null] = id.startsWith('a:')
      ? id.slice(2).split('/')
      : [partOfId(id) ?? ''];
    const def = defs.find((each) => each.key === part);

    return def === undefined ? null : { def, action };
  };

  useEditorShortcuts({
    onSave,
    /**
     * The block that has the focus: an action is never chosen in the flow, it opens.
     *
     * @returns Its id, or null.
     */
    aimed: () => {
      const block = document.activeElement?.closest<HTMLElement>('[data-action], [data-part]');
      const { action, part } = block?.dataset ?? {};

      return action !== undefined ? `a:${action}` : part !== undefined ? partId(part) : null;
    },
    ...(canWrite
      ? {
          /**
           * Copies the action beside itself.
           *
           * @param id - What it is about.
           */
          onDuplicate: (id) => {
            const aim = aimOf(id);

            if (aim?.action != null) {
              actions.duplicateAction(aim.def, aim.action);
            }
          },
          /**
           * Takes the action out, or the value.
           *
           * @param id - What it is about.
           */
          onRemove: (id) => {
            const aim = aimOf(id);

            if (aim?.action != null) {
              actions.removeAction(aim.def, aim.action);
            } else if (aim !== null) {
              actions.removePart(aim.def);
            }
          },
          /**
           * Keeps the action on the clipboard.
           *
           * @param id - What it is about.
           */
          onCopy: (id) => {
            const aim = aimOf(id);

            if (aim?.action != null) {
              actions.copyAction(aim.def, aim.action);
            }
          },
          /**
           * Puts the copied action on the value.
           *
           * @param id - What it is about.
           */
          onPaste: (id) => {
            const aim = aimOf(id);

            if (aim !== null && actions.canPaste) {
              actions.pasteAction(aim.def);
            }
          },
        }
      : {}),
  });

  return null;
}

/**
 * The actions island inside an action, whose primary action tests the whole of it.
 *
 * @param props - What draws the island.
 * @param props.canTest - Whether this person may.
 * @param props.children - Draws it with what it is for.
 * @returns The island.
 */
function TestAll(props: {
  readonly canTest: boolean;
  readonly children: (
    primary: NonNullable<Parameters<typeof ActionsIsland>[0]['primary']>,
  ) => ReactNode;
}) {
  const { canTest, children } = props;
  const { t } = useTranslation();
  const { test } = useTreeActions();
  const isRunning = useTests((state) => state.run?.isRunning === true);
  const action = useAlias((state) => state.draft);
  const { key, id } = useOpenAddress();
  const isEmpty = (actionOf(action, key, id)?.then.length ?? 0) === 0;

  return children({
    label: t('automationTree.panel.test', 'Test'),
    busyLabel: t('automationTree.panel.testing', 'Testing…'),
    title: canTest
      ? isEmpty
        ? t('aliasEditor.issue.noSteps', 'No steps yet')
        : t(
            'aliasEditor.test.title',
            'Run its steps now, with the value as it is. Waits are skipped, and the If is not checked.',
          )
      : t('aliasEditor.test.denied', 'You may not command its devices'),
    isDisabled: !canTest || isEmpty,
    isBusy: isRunning,
    /** Runs every step. */
    onPress: () => {
      test.runAll(WHEN_ID);
    },
  });
}

/**
 * The address of the action open.
 *
 * @returns The value it is of, and its id.
 */
function useOpenAddress(): { readonly key: string; readonly id: string } {
  const [search] = useSearchParams();

  return { key: search.get('part') ?? '', id: search.get('action') ?? '' };
}

/**
 * Asks before saving code whose cases no longer pass.
 *
 * @param props - The cases.
 * @param props.failing - Those that no longer pass; null while there is nothing to ask.
 * @param props.onClose - Goes on editing.
 * @param props.onForce - Saves anyway.
 * @returns The dialog.
 */
function CasesDialog(props: {
  readonly failing: readonly CaseRun[] | null;
  readonly onClose: () => void;
  readonly onForce: () => void;
}) {
  const { failing, onClose, onForce } = props;
  const { t } = useTranslation();

  return (
    <Modal
      isOpen={failing !== null}
      onClose={onClose}
      size="brief"
      layout="card"
      title={t('aliasEditor.cases.title', {
        count: failing?.length ?? 0,
        defaultValue_one: '{{count}} case no longer passes',
        defaultValue_other: '{{count}} cases no longer pass',
      })}
      description={t(
        'aliasEditor.cases.note',
        'The code gives another answer than the one you kept.',
      )}
      footer={
        <ModalActions>
          <Button variant="bare" onClick={onClose}>
            {t('leaveGuard.keep', 'Keep editing')}
          </Button>
          <Button onClick={onForce}>{t('aliasEditor.cases.anyway', 'Save anyway')}</Button>
        </ModalActions>
      }
    >
      <ul className="flex flex-col gap-2">
        {(failing ?? []).map((run) => (
          <li key={run.id} className="flex flex-col text-ui text-foreground">
            {run.name}
            <span className="font-mono text-mono-caption text-foreground-subtle">
              {run.message}
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
