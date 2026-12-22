/**
 * Writing a scene as a grid of blocks (`/scenes/new`, `/scenes/:sceneId`): how each entity, room or
 * tag it sets will be, a row for each kind of thing, with the panel of the open one beside them
 * and the islands of every editor over them.
 *
 * **The scene is seeded once, from a fresh read**, as an automation is: one already in the cache is
 * read again first, or the page would start from the old copy and save it back. A new scene opens
 * empty, or as the copy it was made as; its first save gives it a key made from its name, unique,
 * and the page its address, in place.
 *
 * What is read of it after that - when it was last applied - is followed as it changes; the scene
 * being written is not.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router';

import {
  MAX_SCENE_MEMBERS,
  sceneSettingOf,
  type CommandStep,
  type EntityView,
} from '@nebulahome/contracts';
import {
  cn,
  ConfirmDialog,
  isMotionReduced,
  Loading,
  type MenuItem,
  Refusal,
  toast,
  useIsPhone,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { toMessage, whyFailed } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { keepFocus } from '@/lib/keep-focus';
import {
  createScene,
  deleteScene,
  fetchScene,
  fetchSceneUsers,
  LIBRARY_QUERY_KEYS,
  updateScene,
} from '@/library/api';
import { toKey } from '@/library/automation-draft';
import { withFreeKey } from '@/library/free-key';
import type { ImportedScene } from '@/library/ha-import';
import { saveJsonFile, scenesFile } from '@/library/library-file';
import { namesText } from '@/library/scene-apply-toast';
import {
  captureOf,
  carryMemberIds,
  draftFromScene,
  newSceneDraft,
  type SceneDraft,
} from '@/library/scene-draft';
import { CodeView } from '@/routes/library/editor/code/code-view';
import { HistoryPanelBody, HistoryPanelFoot } from '@/routes/library/editor/history/history-panel';
import { RunDock } from '@/routes/library/editor/history/run-dock';
import { RunTraceContext } from '@/routes/library/editor/history/run-trace';
import { ImportDialog } from '@/routes/library/editor/import-dialog';
import { ActionsIsland } from '@/routes/library/editor/islands/actions-island';
import { useLeaveGuard } from '@/routes/library/editor/leave-guard';
import { useEditorShortcuts } from '@/routes/library/editor/shortcuts';
import { undoAction } from '@/routes/library/editor/undo-action';
import { useEditorKey, type KeptEditor } from '@/routes/library/editor/use-editor-key';
import { useOneAtATime } from '@/routes/library/editor/use-one-at-a-time';
import { useSavedNote } from '@/routes/library/editor/use-saved-note';
import { LibraryImportFlow } from '@/routes/library/library-import-flow';
import { HoldBar } from '@/routes/library/scene-editor/islands/hold-bar';
import { SceneIdentityIsland } from '@/routes/library/scene-editor/islands/scene-identity-island';
import { ScenePanel } from '@/routes/library/scene-editor/panel/scene-panel';
import {
  SceneActionsContext,
  type SceneActions,
} from '@/routes/library/scene-editor/scene-actions';
import { membersFor } from '@/routes/library/scene-editor/scene-adding';
import { readSceneCode, sceneToCode, useSceneCode } from '@/routes/library/scene-editor/scene-code';
import { domainOf, faceOf } from '@/routes/library/scene-editor/scene-face';
import { SceneGrid, type SceneGridHandle } from '@/routes/library/scene-editor/scene-grid';
import {
  GoneNote,
  traceOfScene,
  useSceneRunSource,
} from '@/routes/library/scene-editor/scene-history';
import { SceneHouseProvider, useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import {
  addMembers,
  memberById,
  mergeMembers,
  removeMembers,
  setCommands,
} from '@/routes/library/scene-editor/scene-ops';
import {
  createSceneStore,
  SceneStoreProvider,
  useScene,
  useSceneStore,
  withPicked,
  type SceneStore,
} from '@/routes/library/scene-editor/scene-store';
import { useSceneSend } from '@/routes/library/scene-editor/use-scene-send';
import { settingsOf } from '@/routes/library/set-entity/setting-choices';
import { PICK } from '@/routes/library/targets/pick';
import { TargetPicker } from '@/routes/library/targets/target-picker';
import { domainLabel } from '@/routes/library/targets/target-words';

/** How long after the grid starts moving a block shown from the list of changes glows. */
const GLOW_DELAY_MS = 380;

/** Says a scene takes no more blocks. */
function sayFull(): void {
  toast.warning({
    title: translate('sceneEditor.full.title', 'The scene is full'),
    message: translate('sceneEditor.full.note', 'It holds {{max}} blocks at most.', {
      max: MAX_SCENE_MEMBERS,
    }),
  });
}

/** What the editor was opened with. */
type EntryState = {
  /** The scene a copy starts as, not saved yet. */
  readonly copy?: SceneDraft;
};

/**
 * Renders the editor.
 *
 * @returns The page.
 */
export function SceneEditorPage() {
  const { sceneId } = useParams();
  const key = useEditorKey(sceneId);

  return (
    <SceneHouseProvider>
      <SceneLoader key={key} editorKey={key} sceneId={sceneId} />
    </SceneHouseProvider>
  );
}

/**
 * Reads the scene, then opens the editor on it.
 *
 * @param props - Which scene.
 * @param props.sceneId - Its id; undefined for a new one.
 * @param props.editorKey - The editor's key, handed to the address a first save gives.
 * @returns The editor, or where it stands while it is read.
 */
function SceneLoader(props: { readonly sceneId: string | undefined; readonly editorKey: string }) {
  const { sceneId, editorKey } = props;
  const { t } = useTranslation();
  const { copy } = (useLocation().state ?? {}) as EntryState;
  const [store, setStore] = useState<SceneStore | null>(() => {
    const blank = newSceneDraft(t('sceneEditor.identity.untitled', 'New scene'));

    return sceneId === undefined ? createSceneStore(copy ?? blank, blank) : null;
  });
  const existing = useSceneQuery(sceneId);

  // Seeded once, from a read that is over and went well (RULES.md 15.2: derived in render): when the
  // fresh one fails, or waits for the network, what is in the cache is an old copy to write back.
  if (store === null && existing.isSuccess && existing.fetchStatus === 'idle') {
    setStore(createSceneStore(draftFromScene(existing.data)));
  }

  return (
    <div
      className={cn(
        'absolute inset-y-0 right-0 left-[calc(-1*var(--rail-inset,0px))] overflow-hidden bg-canvas',
        // Over the rail on a phone, where the grid wants the whole width, once it has its own way
        // back.
        store !== null && 'max-sm:z-30',
      )}
    >
      <div className="absolute inset-0 max-sm:[--rail-inset:0px]">
        {store === null ? (
          <div className="flex size-full items-center justify-center">
            {existing.isError && existing.fetchStatus === 'idle' ? (
              <Refusal>{toMessage(existing.error)}</Refusal>
            ) : (
              <Loading size="page" />
            )}
          </div>
        ) : (
          <SceneStoreProvider store={store}>
            <Editor sceneId={sceneId} editorKey={editorKey} />
          </SceneStoreProvider>
        )}
      </div>
    </div>
  );
}

/**
 * Reads one scene, under the scenes' own key: what tells the page that scenes changed reads it
 * again.
 *
 * @param sceneId - Which; none while it is new.
 * @returns The query.
 */
function useSceneQuery(sceneId: string | undefined) {
  return useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.scenes, sceneId ?? 'new'],
    enabled: sceneId !== undefined,

    /**
     * Reads the scene.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request when the page goes away.
     * @returns The scene.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => fetchScene(sceneId ?? '', signal),
  });
}

/** What the editor needs. */
type EditorProps = {
  readonly sceneId: string | undefined;

  /** The editor's key, handed to the address a first save gives. */
  readonly editorKey: string;
};

/**
 * The editor, its scene in the store.
 *
 * @param props - See {@link EditorProps}.
 * @returns The grid, the islands and the panel.
 */
function Editor(props: EditorProps) {
  const { editorKey } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const store = useSceneStore();
  const house = useSceneHouse();
  const can = useSession((state) => state.can);
  const draft = useScene((state) => state.draft);
  const editorView = useScene((state) => state.view);
  const sending = useScene((state) => state.sending);
  const traceId = useScene((state) => state.traceId);
  const [sceneId, setSceneId] = useState(props.sceneId);
  const saved = useSceneQuery(sceneId).data;
  const [adding, setAdding] = useState<{ readonly domain: string | null } | null>(null);
  const [isImporting, setImporting] = useState(false);
  const [imported, setImported] = useState<ImportedScene | null>(null);
  const [isAskingDelete, setAskingDelete] = useState(false);
  const [isDeleting, setDeleting] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [isJustSaved, showSaved] = useSavedNote();
  const identity = useRef<HTMLDivElement>(null);
  const grid = useRef<SceneGridHandle>(null);
  const { apply, tryBlocks } = useSceneSend();
  const { switchView, applyCode } = useSceneCode();
  const source = useSceneRunSource(sceneId);
  const traced = source.runs.find((run) => run.id === traceId);
  const trace = useMemo(
    () => (traced === undefined ? null : traceOfScene(traced, draft.members)),
    [traced, draft.members],
  );
  const isPhone = useIsPhone();
  const isHolding = useScene((state) => state.isHolding);
  const isNew = sceneId === undefined;
  const canWrite = can('scene:write');
  const canApply = can('scene:apply');
  const missing = draft.members.filter((member) => !house.has(member.target)).length;
  const toCode = useCallback(() => sceneToCode(draft), [draft]);

  // A run drawn over the grid has History open beside it, and nothing chosen; on a phone the sheet
  // would cover the grid, and closes.
  useEffect(() => {
    if (traceId !== null) {
      store.getState().openOverlay(isPhone ? null : 'history');
    }
  }, [traceId, store, isPhone]);

  // What went wrong in it is not left in a folded row, as after a send.
  useEffect(() => {
    const { draft: current, fold } = store.getState();

    if (traced === undefined) {
      return;
    }

    const { tags } = traceOfScene(traced, current.members);

    for (const member of current.members) {
      const tone = tags.get(blockIdOf(member))?.tone;

      if (tone === 'danger' || tone === 'warning') {
        fold(domainOf(member.target, house), false);
      }
    }
    // Once for each run drawn: a row folded after it stays so.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traced?.id]);

  const actions = useMemo(
    (): SceneActions => ({
      canWrite,
      canTry: canWrite && canApply,
      tryBlocks,

      /**
       * Sets some blocks as their entities are now.
       *
       * @param ids - Which.
       */
      capture: (ids) => {
        if (!applyCode()) {
          return;
        }

        const state = store.getState();
        const now = new Map<string, readonly CommandStep[]>();
        const names: string[] = [];

        for (const id of ids) {
          const member = memberById(state.draft, id);
          const entity =
            member?.target.kind === 'entity' ? house.entityOf(member.target.entityId) : undefined;

          if (member === undefined || entity === undefined) {
            continue;
          }

          const also = new Set(member.commands.flatMap((step) => sceneSettingOf(step)?.key ?? []));
          const commands = captureOf(entity, house.stateOf(entity), also);

          if (commands.length > 0) {
            now.set(id, commands);
            names.push(faceOf(member.target, house).name);
          }
        }

        if (names.length === 0) {
          toast.info({
            title: t('sceneEditor.capture.nothing', 'Nothing to take'),
            message: t(
              'sceneEditor.capture.nothingNote',
              'What is chosen does not say how it is right now.',
            ),
          });

          return;
        }

        state.edit((current) => setCommands(current, now));
        toast.success({
          title: t('sceneEditor.capture.done', {
            count: names.length,
            who: namesText(names),
            defaultValue_one: '{{who}}: set as it is now',
            defaultValue_other: '{{who}}: set as they are now',
          }),
          message: t('sceneEditor.capture.note', 'Save to keep it.'),
        });
      },

      /**
       * Takes some blocks out, with Undo in the toast.
       *
       * @param ids - Which.
       */
      remove: (ids) => {
        if (!canWrite || !applyCode()) {
          return;
        }

        const state = store.getState();
        const removed = state.draft.members.filter((member) => ids.has(blockIdOf(member)));
        const names = removed.map((member) => faceOf(member.target, house).name);
        const next = grid.current?.beside(ids) ?? null;

        state.edit((current) => removeMembers(current, ids), { select: null });
        keepFocus(() => grid.current?.buttonOf(next));
        toast.info({
          title: t('sceneEditor.removed', {
            count: names.length,
            who: namesText(names),
            defaultValue_one: '{{who}} removed',
            defaultValue_other: '{{who}} removed',
          }),
          // With newer changes they come back beside them.
          action: undoAction(store, () => {
            store.getState().edit((current) => addMembers(current, removed));
          }),
        });
      },

      /**
       * Opens the picker.
       *
       * @param domain - The kind of thing to add; null for any.
       */
      add: (domain) => {
        if (store.getState().draft.members.length >= MAX_SCENE_MEMBERS) {
          sayFull();
        } else {
          setAdding({ domain });
        }
      },

      /**
       * Brings a block into sight and makes it glow.
       *
       * @param id - The block.
       */
      show: (id) => {
        const state = store.getState();

        if (state.view === 'code' && !switchView('canvas')) {
          return;
        }

        const member = memberById(store.getState().draft, id);

        if (member === undefined) {
          return;
        }

        state.fold(domainOf(member.target, house), false);
        requestAnimationFrame(() => {
          grid.current?.reveal(id, 'center');
        });
        globalThis.setTimeout(
          () => {
            store.getState().glowAt(id);
          },
          isMotionReduced() ? 0 : GLOW_DELAY_MS,
        );
      },
    }),
    [store, house, canWrite, canApply, applyCode, tryBlocks, switchView, t],
  );

  /** Checks the scene and saves it: created the first time, changed after. */
  const saveOnce = useCallback(async (): Promise<boolean> => {
    // What is saved is what is on the page, code just typed included.
    if (!applyCode()) {
      return false;
    }

    const { draft: current, savedDraft } = store.getState();
    const name = current.name.trim();

    if (name === '') {
      store.getState().openOverlay('details');
      toast.warning({ title: t('sceneEditor.save.name', 'Give it a name first') });

      return false;
    }

    if (current.members.length === 0) {
      toast.warning({
        title: t('sceneEditor.save.empty', 'Add an entity first'),
        message: t('sceneEditor.save.emptyNote', 'Without one it does nothing.'),
      });

      return false;
    }

    const { areaKey, icon, onFailure, members } = current;
    const areaId = areaKey === null ? null : house.areaOf(areaKey)?.id;
    const body = { name, icon, onFailure, members: [...members] };

    // An area not changed is not sent, nor one that cannot be read: it would be taken away.
    const area = areaKey === savedDraft.areaKey || areaId === undefined ? {} : { areaId };

    setSaving(true);

    try {
      const answer =
        sceneId === undefined
          ? await withFreeKey({ ...body, areaId: areaId ?? null, key: toKey(name) }, createScene)
          : await updateScene(sceneId, { ...body, ...area });
      const synced: SceneDraft = {
        ...draftFromScene(answer),
        members: carryMemberIds(current.members, answer.members),
      };

      // What was typed while it was being saved is not saved, and stays a change.
      if (store.getState().draft === current) {
        store.setState({ draft: synced });
      }

      store.getState().markSaved(synced);
      queryClient.setQueryData([...LIBRARY_QUERY_KEYS.scenes, answer.id], answer);
      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.scenes, exact: true });
      showSaved();

      if (sceneId === undefined) {
        // The versions Undo goes back to were made before it had a key.
        store.getState().revise((version) => ({ ...version, key: answer.key }));
        setSceneId(answer.id);
        void navigate(`/scenes/${answer.id}`, {
          replace: true,
          state: { editorKey } satisfies KeptEditor,
        });
      }

      return true;
    } catch (error: unknown) {
      toast.error({
        title: t('sceneEditor.save.failed', 'The scene was not saved'),
        ...whyFailed(error),
      });

      return false;
    } finally {
      setSaving(false);
    }
  }, [applyCode, editorKey, house, navigate, queryClient, sceneId, showSaved, store, t]);
  const save = useOneAtATime(saveOnce);

  /** Puts the saved version back, with Undo in the toast. */
  const discard = (): void => {
    store.getState().discard();
    toast.info({
      title: t('automationTree.save.discarded', 'Discarded'),
      message: t('automationTree.save.discardedNote', 'Reverted to saved version.'),
      action: undoAction(store),
    });
  };

  useEditorShortcuts({
    /** Saves. */
    onSave: () => {
      void save();
    },

    /**
     * Lets several go before anything else.
     *
     * @returns True when it did.
     */
    onEscape: () => {
      const { picked, unpick } = store.getState();

      if (picked.size === 0) {
        return false;
      }

      unpick();

      return true;
    },

    /**
     * Takes out the block, or all those chosen with it.
     *
     * @param id - The block.
     */
    onRemove: (id) => {
      actions.remove(withPicked(store.getState(), id));
    },
  });

  const guard = useLeaveGuard({ name: draft.name, onSave: save });

  /**
   * Whether an entity can be added: a scene can set it, and does not on its own yet.
   *
   * @param entity - The entity.
   * @returns True when it can.
   */
  const accept = (entity: EntityView): boolean =>
    (adding?.domain ?? entity.domain) === entity.domain &&
    settingsOf(entity).length > 0 &&
    !draft.members.some(
      (member) => member.target.kind === 'entity' && member.target.entityId === entity.entityId,
    );

  /**
   * Adds what was chosen, opens the first and chooses the others of its kind with it.
   *
   * @param choice - What was chosen.
   * @param entities - The entities it holds.
   */
  const addChosen: Parameters<typeof TargetPicker>[0]['onChoose'] = (choice, entities) => {
    const state = store.getState();
    const members = membersFor(choice, entities, state.draft, house);
    const [first] = members;

    setAdding(null);

    if (first === undefined) {
      const place =
        choice.kind === 'area'
          ? house.areaOf(choice.areaKey)?.name
          : choice.kind === 'tag'
            ? house.tagOf(choice.tagKey)?.name
            : undefined;

      toast.info({
        title: t('sceneEditor.adding.all', 'Every kind in {{name}} is already in the scene', {
          name: place ?? '',
        }),
      });

      return;
    }

    const domain = domainOf(first.target, house);
    const together = members
      .filter((member) => domainOf(member.target, house) === domain)
      .map((member) => blockIdOf(member));

    state.edit((current) => addMembers(current, members), {
      born: members.map((member) => blockIdOf(member)),
      select: blockIdOf(first),
    });

    for (const member of members) {
      state.fold(domainOf(member.target, house), false);
    }

    if (together.length > 1) {
      state.pickAll(together);
    }
  };

  const exporting: MenuItem = {
    label: t('automationTree.menu.export', 'Export'),
    description: t('automationTree.menu.exportNote', 'Download as .json'),
    icon: 'download',

    /** Saves the scene as it now is in a file. */
    onSelect: () => {
      const fileKey = draft.key === '' ? toKey(draft.name) : draft.key;

      saveJsonFile(scenesFile([{ ...draft, key: fileKey }]), `${fileKey}.json`);
      toast.success({
        title: t('automationList.exported', 'Exported'),
        message: `${fileKey}.json`,
      });
    },
  };
  const menu: MenuItem[] = [
    {
      label: t('sceneEditor.menu.captureAll', 'Use current for all'),
      description: t('sceneEditor.menu.captureAllNote', 'Set every entity as it is right now'),
      icon: 'scan-line',
      disabled: !draft.members.some((member) => member.target.kind === 'entity'),

      /** Sets them all as they are. */
      onSelect: () => {
        actions.capture(new Set(draft.members.map((member) => blockIdOf(member))));
      },
    },
    {
      label: t('automationTree.menu.duplicate', 'Duplicate'),
      description: t('automationTree.menu.duplicateNote', 'Create an editable copy'),
      icon: 'copy-plus',
      disabled: isNew,

      /** Opens the saved scene's copy, not saved yet. */
      onSelect: () => {
        const { savedDraft } = store.getState();
        const state: EntryState = {
          copy: {
            ...savedDraft,
            key: '',
            name: t('automationList.copyName', '{{name}} (copy)', { name: savedDraft.name }),
          },
        };

        guard.leave('/scenes/new', state);
      },
    },
    {
      label: t('automationTree.menu.import', 'Import…'),
      description: t('automationTree.menu.importNote', 'Import a .json file'),
      icon: 'upload',

      /** Opens the Import dialog. */
      onSelect: () => {
        setImporting(true);
      },
    },
    exporting,
    {
      label: t('automationTree.menu.delete', 'Delete'),
      description: t('sceneEditor.menu.deleteNote', 'Remove this scene'),
      icon: 'trash-2',
      tone: 'danger',

      /** Asks before deleting it; a new one is only left. */
      onSelect: () => {
        if (isNew) {
          void navigate('/scenes');
        } else {
          setAskingDelete(true);
        }
      },
    },
  ];

  return (
    <SceneActionsContext value={actions}>
      <RunTraceContext value={trace}>
        <div data-view={editorView} className="tree-stage-canvas absolute inset-0">
          <SceneGrid ref={grid} />
        </div>
        <CodeView
          toCode={toCode}
          check={readSceneCode}
          fileName={`${draft.key || toKey(draft.name) || 'scene'}.scene.json`}
          label={t('sceneEditor.code.label', 'Scene as JSON')}
          changedWords={(count) =>
            t('sceneEditor.code.changed', {
              count,
              defaultValue_one: '{{count}} line changed · applied on return to Grid',
              defaultValue_other: '{{count}} lines changed · applied on return to Grid',
            })
          }
          sameWords={t('sceneEditor.code.same', 'Matches the grid')}
          isReadOnly={!canWrite}
        />
        <SceneIdentityIsland
          ref={identity}
          lastRun={saved?.lastRun ?? null}
          missing={missing}
          onBack={() => {
            // The way back ends the choosing first.
            if (isHolding) {
              store.getState().settle(false);
            } else {
              guard.leave('/scenes');
            }
          }}
        />
        {isHolding ? <HoldBar /> : null}
        <ActionsIsland
          isHidden={isHolding}
          menu={canWrite ? menu : [exporting]}
          canvas={{ label: t('sceneEditor.view.grid', 'Grid'), icon: 'layout-grid' }}
          onView={switchView}
          primary={{
            label: t('sceneEditor.apply.now', 'Apply now'),
            busyLabel: t('sceneEditor.apply.busy', 'Applying…'),
            title: isNew
              ? t('sceneEditor.apply.new', 'Add something and save, to apply it')
              : missing > 0
                ? t('sceneEditor.apply.missing', 'Something it sets is missing')
                : canApply
                  ? t('sceneEditor.apply.title', 'Set the house as this scene says, now')
                  : t('sceneEditor.apply.denied', 'You may not apply scenes'),
            isDisabled: isNew || missing > 0 || !canApply || sending !== null,
            isBusy: sending === 'apply',

            /** Applies the scene as it is saved. */
            onPress: () => {
              if (sceneId !== undefined) {
                apply(sceneId);
              }
            },
          }}
          onSave={() => {
            void save();
          }}
          onDiscard={discard}
          isSaving={isSaving}
          isJustSaved={isJustSaved}
          identity={identity}
        />
        <ScenePanel
          history={{
            body: (
              <>
                {traced === undefined ? null : <GoneNote entry={traced} />}
                <HistoryPanelBody source={source} />
              </>
            ),
            foot: <HistoryPanelFoot source={source} />,
          }}
        />
        <RunDock source={source} />
        {guard.dialog}
        <TargetPicker
          isOpen={adding !== null}
          onClose={() => {
            setAdding(null);
          }}
          title={
            adding?.domain == null
              ? t('sceneEditor.add', 'Add to the scene')
              : t('sceneEditor.row.add', 'Add to {{kind}}', { kind: domainLabel(adding.domain) })
          }
          pick={PICK.anything}
          value={null}
          accept={accept}
          confirmLabel={() => t('sceneEditor.adding.confirm', 'Add')}
          maxEntities={MAX_SCENE_MEMBERS - draft.members.length}
          onChoose={addChosen}
        />
        <LibraryImportFlow
          kind="scenes"
          isSingle
          isQuiet
          takenKeys={[]}
          onImport={(result) => {
            const [item] = result.kind === 'scenes' ? result.items : [];

            setImported(item ?? null);
          }}
        >
          {(unused, readFile) => (
            <ImportDialog
              isOpen={isImporting}
              lead={t('sceneEditor.import.lead', 'Import a scene from a JSON file.')}
              chosen={
                imported === null
                  ? null
                  : {
                      name: imported.name,
                      detail: t('sceneEditor.import.blocks', {
                        count: imported.members.length,
                        defaultValue_one: '{{count}} block',
                        defaultValue_other: '{{count}} blocks',
                      }),
                    }
              }
              ways={{
                append: {
                  label: t('sceneEditor.import.add', 'Add to the scene'),
                  note: t(
                    'sceneEditor.import.addNote',
                    'Keeps what is here; one for the same thing takes its place.',
                  ),
                },
                replace: {
                  label: t('sceneEditor.import.replace', 'Replace everything'),
                  note: t('sceneEditor.import.replaceNote', 'Undo brings back what is here.'),
                },
              }}
              onFile={readFile}
              onApply={(way) => {
                if (imported === null || !applyCode()) {
                  return null;
                }

                const { members, onFailure } = imported;
                const { draft: current, edit } = store.getState();
                const next =
                  way === 'append'
                    ? mergeMembers(current, members)
                    : { ...current, onFailure, members };

                if (next.members.length > MAX_SCENE_MEMBERS) {
                  sayFull();

                  return null;
                }

                edit(() => next, { select: null });

                return t('automationTree.import.imported', 'Imported');
              }}
              onClose={() => {
                setImporting(false);
                setImported(null);
              }}
            />
          )}
        </LibraryImportFlow>
        <DeleteDialog
          isOpen={isAskingDelete}
          isBusy={isDeleting}
          sceneId={sceneId}
          name={draft.name}
          onClose={() => {
            setAskingDelete(false);
          }}
          onConfirm={() => {
            if (sceneId === undefined) {
              return;
            }

            setDeleting(true);
            deleteScene(sceneId)
              .then(async () => {
                queryClient.removeQueries({
                  queryKey: [...LIBRARY_QUERY_KEYS.scenes, sceneId],
                });
                await queryClient.invalidateQueries({
                  queryKey: LIBRARY_QUERY_KEYS.scenes,
                  exact: true,
                });
                toast.success({
                  title: t('automationList.deleted', '{{name}} deleted', { name: draft.name }),
                });
                void navigate('/scenes');
              })
              .catch((error: unknown) => {
                setDeleting(false);
                toast.error({
                  title: t('sceneEditor.delete.failed', 'The scene was not deleted'),
                  ...whyFailed(error),
                });
              });
          }}
        />
      </RunTraceContext>
    </SceneActionsContext>
  );
}

/**
 * Asks before deleting a scene, naming the automations and the aliases that apply it: they will not
 * any more.
 *
 * @param props - The scene and what to do.
 * @param props.isOpen - Whether it asks.
 * @param props.isBusy - Whether it is being deleted.
 * @param props.sceneId - The scene; none for one never saved.
 * @param props.name - What it is called.
 * @param props.onClose - Called to keep it.
 * @param props.onConfirm - Called to delete it.
 * @returns The dialog.
 */
function DeleteDialog(props: {
  readonly isOpen: boolean;
  readonly isBusy: boolean;
  readonly sceneId: string | undefined;
  readonly name: string;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}) {
  const { isOpen, isBusy, sceneId, name, onClose, onConfirm } = props;
  const { t } = useTranslation();
  const using = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.scenes, sceneId ?? 'new', 'users'],
    enabled: isOpen && sceneId !== undefined,

    /**
     * Reads what applies the scene.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The names.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => fetchSceneUsers(sceneId ?? '', signal),
  });
  const { data, error } = using;
  const users = data === undefined ? [] : [...data.automations, ...data.aliases];
  const isReading = isWaiting(using);

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onClose={onClose}
      title={t('library.automations.deleteName', 'Delete {{name}}?', { name })}
      // Nothing is said of what will fail before it is known, nor can it be deleted.
      isDisabled={isReading}
      description={
        isReading ? (
          <Loading size="line" />
        ) : data === undefined && error !== null ? (
          toMessage(error)
        ) : users.length === 0 ? (
          t('sceneEditor.delete.note', 'What it set stays as it is. This cannot be undone.')
        ) : (
          t('sceneEditor.delete.used', {
            count: users.length,
            names: namesText(users),
            defaultValue_one: '{{names}} applies it, and will fail at that step.',
            defaultValue_other: '{{names}} apply it, and will fail at that step.',
          })
        )
      }
      confirmLabel={t('common.delete', 'Delete')}
      isBusy={isBusy}
      onConfirm={onConfirm}
    />
  );
}
