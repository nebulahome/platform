/**
 * The islands at the top left of the alias editor (`IdentityIsland`): over the flow, the alias, how
 * it is doing and its switch; over an action's tree, what starts it and the value it is of. And the
 * list of what changed, which both open from their subtitle.
 */
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { Switch, type MenuItem } from '@nebulahome/ui';

import { actionOf } from '@/library/alias-draft';
import { partLabel, typeLabel, typeOf, uiIcon } from '@/library/alias-model';
import { useOpenAction } from '@/routes/library/aliases/action/start-lanes';
import { useAliasActions } from '@/routes/library/aliases/editor/alias-actions';
import {
  useAliasChanges,
  type AliasChange,
  type AliasField,
} from '@/routes/library/aliases/editor/alias-changes';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';
import { actionTitle, partIcon } from '@/routes/library/aliases/editor/flow/flow-face';
import { ChangesMenu } from '@/routes/library/editor/islands/changes-menu';
import { IdentityIsland, type EditorStatus } from '@/routes/library/editor/islands/identity-island';
import { faceOf } from '@/routes/library/tree/block-face';

/** The fields that are the code's, which the code shows. */
const CODE_FIELDS: ReadonlySet<AliasField> = new Set(['code', 'cases', 'clearsMemory']);

/**
 * Renders the list of what changed.
 *
 * @returns The button that opens it.
 */
export function AliasChangesMenu() {
  const { t } = useTranslation();
  const { defs, house, reading } = useAliasScope();
  const { show, openCode } = useAliasActions();
  const changes = useAliasChanges();
  const draft = useAlias((state) => state.draft);
  const saved = useAlias((state) => state.savedDraft);
  const openOverlay = useAlias((state) => state.openOverlay);
  const fieldWords: Record<AliasField, string> = {
    name: t('automationTree.changes.name', 'Name'),
    icon: t('automationTree.changes.icon', 'Icon'),
    area: t('aliasEditor.details.room', 'Room'),
    display: t('aliasEditor.display.title', 'How it is shown'),
    ifOneStops: t('aliasEditor.silent.title', 'If a device stops answering'),
    debounceMs: t('aliasEditor.details.wait', 'Wait before updating'),
    code: t('aliasEditor.code.title', 'Code'),
    cases: t('aliasEditor.code.cases', 'Cases'),
    clearsMemory: t('aliasEditor.code.memory', 'It remembers'),
  };
  const kindWords = {
    changed: t('automationTree.changes.changed', 'changed'),
    added: t('automationTree.changes.added', 'added'),
    removed: t('automationTree.changes.removed', 'removed'),
  } as const;

  /**
   * One change as a row of the list.
   *
   * @param change - The change.
   * @returns The row.
   */
  const rowOf = (change: AliasChange): MenuItem => {
    if (change.kind === 'details') {
      const { field } = change;

      return {
        id: `details-${field}`,
        label: fieldWords[field],
        description: kindWords.changed,
        icon: CODE_FIELDS.has(field) ? 'braces' : 'sliders-horizontal',
        tone: 'warning',
        /** Opens where the field is. */
        onSelect: () => {
          if (CODE_FIELDS.has(field)) {
            openCode();
          } else {
            openOverlay('details');
          }
        },
      };
    }

    const def = defs.find((each) => each.key === change.part);
    const part = def === undefined ? change.part : partLabel(def);
    const isGone = change.kind === 'removed';
    const action =
      change.piece === 'part'
        ? undefined
        : actionOf(isGone ? saved : draft, change.part, change.action);
    const shared = {
      id: change.id,
      tone: 'warning',
      isStruck: isGone,
      /** Shows it where it is. */
      onSelect: () => {
        show(change.id);
      },
    } as const;

    if (change.piece === 'block') {
      const face = faceOf(change.block.block, change.block.family, house.names);

      return {
        ...shared,
        label: face.summary,
        description: `${part} · ${kindWords[change.kind]}`,
        icon: face.glyph,
      };
    }

    return {
      ...shared,
      label:
        action === undefined || def === undefined
          ? part
          : actionTitle(def, action, { draft: isGone ? saved : draft, reading }),
      description:
        change.piece === 'part'
          ? kindWords[change.kind]
          : `${t('aliasEditor.changes.action', 'Action of {{part}}', { part })} · ${kindWords[change.kind]}`,
      icon: change.piece === 'part' && def !== undefined ? partIcon(def) : 'zap',
    };
  };

  return <ChangesMenu count={changes.count} items={changes.items.map(rowOf)} />;
}

/**
 * How the alias is doing.
 *
 * @returns The dot and the words.
 */
function useAliasStatus(): EditorStatus {
  const { t } = useTranslation();
  const { detail, house } = useAliasScope();
  const area = useAlias((state) => state.draft.area);
  const { alias, inputs } = detail;
  const room = area === null ? undefined : house.names.area?.(area);
  const place = [typeLabel(typeOf(alias.behavesAs)), room].filter((part) => part !== undefined);

  if (!alias.isEnabled) {
    return {
      tone: 'neutral',
      text: [t('aliasEditor.identity.disabled', 'Disabled'), ...place].join(' · '),
    };
  }

  if (inputs.some((input) => !input.isPresent)) {
    return {
      tone: 'danger',
      text: t('aliasEditor.identity.missing', 'An input is missing'),
    };
  }

  switch (alias.health) {
    case 'failing': {
      return { tone: 'danger', text: t('library.aliases.failing', 'Failing') };
    }
    case 'unavailable': {
      return { tone: 'warning', text: t('library.aliases.unavailable', 'Unavailable') };
    }
    default: {
      return { tone: 'success', text: place.join(' · ') };
    }
  }
}

/** What the islands need. */
export type AliasIslandProps = {
  readonly onBack: () => void;

  /** The island's element, which the actions island keeps clear of. */
  readonly ref?: Ref<HTMLDivElement> | undefined;
};

/**
 * Renders the island over the flow.
 *
 * @param props - See {@link AliasIslandProps}, and the switch.
 * @param props.isSwitching - Whether it is being enabled or disabled.
 * @param props.onSwitch - Enables it, or disables it.
 * @returns The island.
 */
export function AliasIdentityIsland(
  props: AliasIslandProps & {
    readonly isSwitching: boolean;
    readonly onSwitch: (isEnabled: boolean) => void;
  },
) {
  const { onBack, isSwitching, onSwitch, ref } = props;
  const { t } = useTranslation();
  const { detail, canWrite } = useAliasScope();
  const { alias } = detail;
  const { name, icon } = useAlias((state) => state.draft);
  const status = useAliasStatus();

  return (
    <IdentityIsland
      ref={ref}
      label={t('library.aliasPage.alias', 'Alias')}
      backLabel={t('aliasEditor.identity.back', 'Back to Aliases')}
      onBack={onBack}
      icon={icon}
      fallbackIcon={uiIcon(typeOf(alias.behavesAs).icon)}
      name={name}
      status={status}
      changes={<AliasChangesMenu />}
      trailing={
        <span className="flex items-center gap-2">
          <Switch
            size="small"
            label={t('aliasEditor.identity.enabled', 'Enabled')}
            isOn={alias.isEnabled}
            isBusy={isSwitching}
            disabled={!canWrite}
            onChange={onSwitch}
          />
          <span className="min-w-5.5 text-ui-sm text-foreground-muted">
            {alias.isEnabled
              ? t('aliasEditor.identity.enabled', 'Enabled')
              : t('aliasEditor.identity.disabled', 'Disabled')}
          </span>
        </span>
      }
    />
  );
}

/**
 * Renders the island over an action's tree.
 *
 * @param props - See {@link AliasIslandProps}.
 * @returns The island, or nothing once the action is gone.
 */
export function ActionIdentityIsland(props: AliasIslandProps) {
  const { onBack, ref } = props;
  const { t } = useTranslation();
  const open = useOpenAction();
  const { reading } = useAliasScope();
  const draft = useAlias((state) => state.draft);

  return open === null ? null : (
    <IdentityIsland
      ref={ref}
      label={t('aliasEditor.action.title', 'Action')}
      backLabel={t('aliasEditor.identity.backToFlow', 'Back to {{name}}', { name: draft.name })}
      onBack={onBack}
      icon={null}
      fallbackIcon={partIcon(open.def)}
      name={actionTitle(open.def, open.action, { draft, reading })}
      status={{
        tone: open.action.isEnabled === false ? 'neutral' : 'cyan',
        text: [
          ...(open.action.isEnabled === false
            ? [t('automationTree.identity.off', 'Disabled')]
            : []),
          draft.name,
          partLabel(open.def),
        ].join(' · '),
      }}
      changes={<AliasChangesMenu />}
    />
  );
}
