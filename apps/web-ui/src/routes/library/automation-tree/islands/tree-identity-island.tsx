/**
 * The island at the top left of the automation editor (`IdentityIsland`): how the automation
 * stands, and its On/Off switch (Appendix C §4.2, item 1).
 *
 * The line says whether it is running, whether it cannot run for an entity the house lacks, how
 * its last run went or that it never ran, and how many blocks it has. The switch acts at once, as
 * the list's does: it is saved, so it is not a change waiting to be saved.
 */
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { forEachBlock, type AutomationLastRun, type JsonObject } from '@nebulahome/contracts';
import { Switch } from '@nebulahome/ui';

import { clockText, runDayTime } from '@/lib/format-time';
import { runOutcome } from '@/lib/run-outcome';
import type { AutomationDraft } from '@/library/automation-draft';
import { missingOfAutomations } from '@/library/library-import';
import type { RunningRun } from '@/live/use-running-automations';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { TreeChangesMenu } from '@/routes/library/automation-tree/islands/tree-changes-menu';
import { IdentityIsland, type EditorStatus } from '@/routes/library/editor/islands/identity-island';

/** What the island needs. */
export type TreeIdentityIslandProps = {
  /** The automation's last run, as saved; null when it never ran or is new. */
  readonly lastRun: AutomationLastRun | null;

  /** The run going on now, if any. */
  readonly running: RunningRun | undefined;

  /** Whether it has not been saved yet: its switch waits for the first save. */
  readonly isNew: boolean;

  /** Whether the switch's change is on its way. */
  readonly isSwitching: boolean;

  /** Goes back to the list. */
  readonly onBack: () => void;

  /** Turns it on or off, at once. */
  readonly onSwitch: (isEnabled: boolean) => void;

  /** The island's element, which the actions island keeps clear of. */
  readonly ref?: Ref<HTMLDivElement>;
};

/**
 * How many action blocks an automation has, nested ones included.
 *
 * @param draft - The automation.
 * @returns The count.
 */
export function blockCount(draft: AutomationDraft): number {
  let count = 0;

  forEachBlock(draft, (visited) => {
    if (visited.family === 'action') {
      count += 1;
    }
  });

  return count;
}

/**
 * Renders the island.
 *
 * @param props - See {@link TreeIdentityIslandProps}.
 * @returns The island.
 */
export function TreeIdentityIsland(props: TreeIdentityIslandProps) {
  const { lastRun, running, isNew, isSwitching, onBack, onSwitch, ref } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const draft = useEditor((state) => state.draft);
  const { name, icon, isEnabled } = draft;
  const definition: unknown = { triggers: draft.triggers, if: draft.if, then: draft.then };
  const missingFound = house.isPending
    ? null
    : missingOfAutomations([{ definition: definition as JsonObject }], {
        /**
         * Reports whether an entity exists in the house.
         *
         * @param entityId - Entity address.
         * @returns True when present.
         */
        entity: (entityId) => house.entityOf(entityId) !== undefined,
        /**
         * Reports whether an area exists in the house.
         *
         * @param areaKey - Area key.
         * @returns True when present.
         */
        area: (areaKey) => house.house.areas.has(areaKey),
        /**
         * Reports whether a tag exists in the house.
         *
         * @param tagKey - Tag key.
         * @returns True when present.
         */
        tag: (tagKey) => house.house.tagKeys.has(tagKey),
      });
  const missing =
    missingFound === null
      ? 0
      : missingFound.entities.length + missingFound.areas.length + missingFound.tags.length;
  const count = blockCount(draft);
  const blocks = t('automationTree.identity.blocks', {
    count,
    defaultValue_one: '{{count}} block',
    defaultValue_other: '{{count}} blocks',
  });
  const onTitle = isEnabled
    ? t('automationTree.identity.onTitle', 'Enabled: runs when triggered')
    : t('automationTree.identity.offTitle', 'Disabled: triggers are ignored');

  let status: EditorStatus;

  if (running !== undefined) {
    status = {
      tone: 'cyan',
      isBusy: true,
      text: t('automationTree.identity.running', 'Running now · since {{time}}', {
        time: clockText(running.since),
      }),
    };
  } else if (missing > 0) {
    status = {
      tone: 'danger',
      text: t('automationTree.identity.missing', {
        count: missing,
        defaultValue_one: 'Can’t run: an entity is missing',
        defaultValue_other: 'Can’t run: {{count}} entities are missing',
      }),
    };
  } else if (lastRun === null) {
    status = { tone: 'neutral', text: t('automationTree.identity.neverRan', 'Never ran') };
  } else {
    status = {
      tone: runOutcome(lastRun.result).tone,
      text: t('automationTree.identity.lastRun', 'Last run {{when}}', {
        when: runDayTime(new Date(lastRun.time)),
      }),
    };
  }

  return (
    <IdentityIsland
      ref={ref}
      label={t('automationTree.identity.label', 'Automation')}
      backLabel={t('automationTree.identity.back', 'Back to Automations')}
      onBack={onBack}
      icon={icon}
      fallbackIcon="zap"
      name={name === '' ? t('automationTree.identity.untitled', 'New automation') : name}
      status={{ ...status, text: `${status.text} · ${blocks}` }}
      changes={<TreeChangesMenu />}
      trailing={
        <span
          className="flex items-center gap-2"
          title={isNew ? t('automationTree.identity.saveFirst', 'Save first') : onTitle}
        >
          <Switch
            size="small"
            label={t('automationTree.identity.enabled', 'Enabled')}
            isOn={isEnabled}
            disabled={isNew}
            isBusy={isSwitching}
            onChange={onSwitch}
          />
          <span className="min-w-5.5 text-ui-sm text-foreground-muted">
            {isEnabled
              ? t('automationTree.identity.on', 'Enabled')
              : t('automationTree.identity.off', 'Disabled')}
          </span>
        </span>
      }
    />
  );
}
