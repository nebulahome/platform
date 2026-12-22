/**
 * The start card of an action: what starts it, which is one thing and always there, and what it
 * checks first, as an automation does.
 */
import { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';

import type { AliasAction, AliasPartDef } from '@nebulahome/contracts';
import { AppIcon, BlockLaneSection, BlockNode, BlockStatus } from '@nebulahome/ui';

import { partLabel } from '@/library/alias-model';
import { whenIcon, whenWords } from '@/library/alias-starts';
import { aliasChanges } from '@/routes/library/aliases/editor/alias-changes';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { actionKey, useAlias, WHEN_ID } from '@/routes/library/aliases/editor/alias-store';
import { useRunTrace } from '@/routes/library/editor/history/run-trace';
import { IfLane, StartRule } from '@/routes/library/tree/nodes/tree-nodes';
import { useTests } from '@/routes/library/tree/test/test-store';
import { useTreeActions } from '@/routes/library/tree/tree-context';

/** The action open in its tree. */
export type OpenAction = { readonly def: AliasPartDef; readonly id: string };

/** The action open, for its start card and its panel. */
export const OpenActionContext = createContext<OpenAction | null>(null);

/**
 * The action open in its tree, as it is being written.
 *
 * @returns It with its value, or null once it is gone.
 */
export function useOpenAction(): {
  readonly def: AliasPartDef;
  readonly action: AliasAction;
} | null {
  const open = useContext(OpenActionContext);
  const action = useAlias((state) =>
    open === null
      ? undefined
      : state.draft.parts[open.def.key]?.actions?.find((each) => each.id === open.id),
  );

  return open === null || action === undefined ? null : { def: open.def, action };
}

/**
 * Renders the lanes.
 *
 * @returns The When and the If.
 */
export function ActionStart() {
  const { t } = useTranslation();
  const open = useOpenAction();
  const actions = useTreeActions();
  const { reading } = useAliasScope();
  const isSelected = useAlias((state) => state.selectedId === WHEN_ID);
  const config = useAlias((state) => state.draft.parts[open?.def.key ?? '']);
  const display = useAlias((state) => state.draft.display);
  const isEdited = useAlias(
    (state) =>
      open !== null &&
      aliasChanges(state.draft, state.savedDraft).changedIds.has(
        actionKey(open.def.key, open.action.id),
      ),
  );
  const isTracing = useRunTrace() !== null;
  const tag = useTests((state) => (isTracing ? undefined : state.tags.get(WHEN_ID)));
  const isLit = useTests((state) => !isTracing && state.lights.has(WHEN_ID));
  const flash = useTests((state) => (isTracing ? undefined : state.flashes.get(WHEN_ID)));

  if (open === null || config === undefined) {
    return null;
  }

  const { def, action } = open;
  const kind =
    action.when.kind === 'command'
      ? t('aliasEditor.when.setBySomeone', 'Set by someone')
      : t('aliasEditor.when.valueChange', 'Value change');
  const words = whenWords(action.when, { def, config, display, reading });

  return (
    <>
      <BlockLaneSection
        lane="when"
        glyph={<AppIcon id="zap" size={20} />}
        title={t('automationTree.start.when', 'When')}
        note={t('aliasEditor.when.starts', 'Starts this action of {{part}}.', {
          part: partLabel(def),
        })}
      >
        <BlockNode
          lane="when"
          size="row"
          glyph={<AppIcon id={whenIcon(def, action.when)} size={15} />}
          kind={kind}
          summary={words}
          label={`${kind}: ${words}`}
          isSelected={isSelected}
          isEdited={isEdited}
          testLight={isLit}
          flash={flash ?? null}
          trace={isTracing ? 'ran' : null}
          statuses={
            tag === undefined ? undefined : <BlockStatus tone={tag.tone}>{tag.label}</BlockStatus>
          }
          onSelect={() => {
            actions.open(WHEN_ID);
          }}
          onMenu={(at) => {
            actions.menu(WHEN_ID, at);
          }}
        />
      </BlockLaneSection>
      <StartRule />
      <IfLane />
    </>
  );
}
