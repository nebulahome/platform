/**
 * What can be done to the values and the actions of an alias, from anywhere in its editor: a
 * panel, a menu, a key. Each says so in a toast, and what goes can be taken back.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
  aliasActionSchema,
  aliasChangeProblem,
  defaultAliasPart,
  MAX_ALIAS_ACTIONS,
  type AliasAction,
  type AliasPartConfig,
  type AliasPartDef,
} from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import {
  actionOf,
  newActionId,
  partsWith,
  withAction,
  withActions,
  type AliasDraft,
} from '@/library/alias-draft';
import { partLabel } from '@/library/alias-model';
import { startIdOf, startsOf, type AliasStart } from '@/library/alias-starts';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { actionKey, partId, useAliasStore } from '@/routes/library/aliases/editor/alias-store';
import { actionTitle } from '@/routes/library/aliases/editor/flow/flow-face';
import { undoAction } from '@/routes/library/editor/undo-action';
import { useBlockClipboard } from '@/routes/library/tree/clipboard';
import { copyOf } from '@/routes/library/tree/document-ops';

/** What can be done. */
export type AliasEdits = {
  /** Everything that can start an action of a value. */
  readonly startsOf: (def: AliasPartDef) => readonly AliasStart[];

  /** Adds an action with nothing to do yet; its id, or null when the value holds no more. */
  readonly addAction: (def: AliasPartDef, start: AliasStart) => string | null;
  readonly duplicateAction: (def: AliasPartDef, id: string) => void;
  readonly copyAction: (def: AliasPartDef, id: string) => void;
  readonly toggleAction: (def: AliasPartDef, id: string) => void;
  readonly removeAction: (def: AliasPartDef, id: string) => void;

  /** Whether an action was copied, and puts it on a value. */
  readonly canPaste: boolean;
  readonly pasteAction: (def: AliasPartDef) => void;

  /** Puts a value in, with those that go with it, as they start or as given. */
  readonly putPart: (def: AliasPartDef, config?: AliasPartConfig) => void;
  readonly removePart: (def: AliasPartDef) => void;
};

/**
 * The edits of the alias being written.
 *
 * @returns The edits.
 */
export function useAliasEdits(): AliasEdits {
  const { t } = useTranslation();
  const store = useAliasStore();
  const { defs, valueOf, reading } = useAliasScope();
  const copied = useBlockClipboard((state) => state.copied);
  const copy = useBlockClipboard((state) => state.copy);

  return useMemo((): AliasEdits => {
    /**
     * Everything that can start an action of a value.
     *
     * @param def - The value.
     * @returns The starts.
     */
    const starts = (def: AliasPartDef): readonly AliasStart[] => {
      const { parts, display } = store.getState().draft;

      return startsOf({ defs, parts, def, now: valueOf(def), display });
    };
    /**
     * An action and the words it is called by in a toast.
     *
     * @param def - The value.
     * @param id - The action.
     * @returns Both, or null when it is gone.
     */
    const found = (def: AliasPartDef, id: string) => {
      const { draft } = store.getState();
      const action = actionOf(draft, def.key, id);

      return action === undefined
        ? null
        : { action, title: actionTitle(def, action, { draft, reading }) };
    };
    /**
     * Whether a value holds as many actions as it can, which is said.
     *
     * @param def - The value.
     * @returns True when it is full.
     */
    const isFull = (def: AliasPartDef): boolean => {
      const count = store.getState().draft.parts[def.key]?.actions?.length ?? 0;

      if (count >= MAX_ALIAS_ACTIONS) {
        toast.warning({
          title: t('aliasEditor.actions.full', '{{part}} is full', { part: partLabel(def) }),
          message: t('aliasEditor.actions.fullNote', 'It holds {{max}} actions at most.', {
            max: MAX_ALIAS_ACTIONS,
          }),
        });
      }

      return count >= MAX_ALIAS_ACTIONS;
    };
    /**
     * Puts an action in after another, or last.
     *
     * @param def - The value.
     * @param action - The action.
     * @param after - The one it follows.
     */
    const put = (def: AliasPartDef, action: AliasAction, after?: string): void => {
      store.getState().edit(
        (draft) =>
          withActions(draft, def.key, (actions) => {
            const at = actions.findIndex((each) => each.id === after);

            return actions.toSpliced(at < 0 ? actions.length : at + 1, 0, action);
          }),
        { born: [actionKey(def.key, action.id)] },
      );
    };

    return {
      startsOf: starts,

      /**
       * Adds an action with nothing to do yet.
       *
       * @param def - The value.
       * @param start - What starts it.
       * @returns Its id, or null when the value holds no more.
       */
      addAction: (def, start) => {
        if (isFull(def)) {
          return null;
        }

        const id = newActionId(store.getState().draft.parts[def.key]?.actions ?? []);

        put(def, { id, when: start.when, if: [], then: [] });

        return id;
      },

      /**
       * Copies an action right after itself.
       *
       * @param def - The value.
       * @param id - The action.
       */
      duplicateAction: (def, id) => {
        const action = found(def, id)?.action;

        if (action !== undefined && !isFull(def)) {
          const actions = store.getState().draft.parts[def.key]?.actions ?? [];

          put(def, { ...copyOf(action), id: newActionId(actions) }, id);
          toast.success({ title: t('automationTree.block.duplicated', 'Duplicated') });
        }
      },

      /**
       * Copies an action to the clipboard.
       *
       * @param def - The value.
       * @param id - The action.
       */
      copyAction: (def, id) => {
        const one = found(def, id);

        if (one !== null) {
          copy({ family: 'alias_action', block: one.action });
          toast.success({
            title: t('automationTree.block.copied', 'Copied'),
            message: t('aliasEditor.actions.copied', '“{{title}}”. Paste it on any value.', {
              title: one.title,
            }),
          });
        }
      },

      /**
       * Disables an action, or enables it again.
       *
       * @param def - The value.
       * @param id - The action.
       */
      toggleAction: (def, id) => {
        store.getState().edit((draft) =>
          withAction(draft, def.key, id, (action) => {
            const { isEnabled, ...rest } = action;

            return isEnabled === false ? rest : { ...rest, isEnabled: false };
          }),
        );
      },

      /**
       * Takes an action out, with Undo in the toast.
       *
       * @param def - The value.
       * @param id - The action.
       */
      removeAction: (def, id) => {
        const one = found(def, id);

        if (one === null) {
          return;
        }

        store
          .getState()
          .edit((draft) =>
            withActions(draft, def.key, (actions) => actions.filter((each) => each.id !== id)),
          );
        toast.info({
          title: t('aliasEditor.actions.removed', 'Action removed'),
          message: one.title,
          action: undoAction(store),
        });
      },

      canPaste: copied?.family === 'alias_action',

      /**
       * Puts the copied action on a value. One that starts in a way this value cannot takes the
       * first of its own kind of start, and says so.
       *
       * @param def - The value.
       */
      pasteAction: (def) => {
        const parsed =
          copied?.family === 'alias_action' ? aliasActionSchema.safeParse(copied.block) : null;
        const config = store.getState().draft.parts[def.key];
        const all = starts(def);

        if (parsed?.success !== true || config === undefined || isFull(def)) {
          return;
        }

        const { when } = parsed.data;
        const fits =
          all.some((start) => start.id === startIdOf(def, when)) &&
          (when.kind === 'command'
            ? when.match === undefined || def.kind === 'number'
            : aliasChangeProblem(def, config, when) === null);
        const near =
          all.find((start) => start.group === (when.kind === 'command' ? 'set' : 'change')) ??
          all[0];

        if (!fits && near === undefined) {
          toast.warning({
            title: t('automationTree.block.notPasted', 'Not pasted'),
            message: t(
              'aliasEditor.actions.neverStarts',
              'Nothing can start an action of {{part}}.',
              {
                part: partLabel(def),
              },
            ),
          });

          return;
        }

        const action: AliasAction = {
          ...parsed.data,
          id: newActionId(config.actions ?? []),
          ...(fits || near === undefined ? {} : { when: near.when }),
        };

        put(def, action);
        toast.info({
          title: t('aliasEditor.actions.pasted', 'Pasted on {{part}}', { part: partLabel(def) }),
          message:
            fits || near === undefined
              ? actionTitle(def, action, { draft: store.getState().draft, reading })
              : t('aliasEditor.actions.restarted', 'It now starts when: {{when}}', {
                  when: near.label.charAt(0).toLowerCase() + near.label.slice(1),
                }),
          action: undoAction(store),
        });
      },

      /**
       * Puts a value in, with those that go with it.
       *
       * @param def - The value.
       * @param config - Its configuration; the one its kind starts with when not given.
       */
      putPart: (def, config) => {
        const added = Object.fromEntries(
          partsWith(defs, def).flatMap((each) => {
            const start = each === def && config !== undefined ? config : defaultAliasPart(each);

            return start === null ? [] : [[each.key, start]];
          }),
        );

        store
          .getState()
          .edit((draft): AliasDraft => ({ ...draft, parts: { ...draft.parts, ...added } }), {
            select: partId(def.key),
            born: Object.keys(added).map(partId),
          });
      },

      /**
       * Takes a value out, with those that go with it, with Undo in the toast.
       *
       * @param def - The value.
       */
      removePart: (def) => {
        const gone = new Set(partsWith(defs, def).map((each) => each.key));

        if (def.isRequired) {
          return;
        }

        store.getState().edit((draft) => ({
          ...draft,
          parts: Object.fromEntries(Object.entries(draft.parts).filter(([key]) => !gone.has(key))),
        }));
        toast.info({
          title: t('aliasEditor.part.removed', '{{part}} removed', { part: partLabel(def) }),
          action: undoAction(store),
        });
      },
    };
  }, [store, defs, valueOf, reading, copied, copy, t]);
}
