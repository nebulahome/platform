/**
 * The island at the top left of the editor: the way back, the automation's icon and name, a line
 * on how it stands, and its On/Off switch (Appendix C §4.2, item 1).
 *
 * The line says whether it is running, whether it cannot run for an entity the house lacks, how
 * its last run went or that it never ran, and how many blocks it has; while there are unsaved
 * changes it says only how many, and opens their list. The switch acts at once, as the list's
 * does: it is saved, so it is not a change waiting to be saved.
 */
import { useLayoutEffect, useRef, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { forEachBlock, type JsonObject } from '@nebulahome/contracts';
import type { AutomationLastRun } from '@nebulahome/contracts';
import {
  AppIcon,
  IconButton,
  IconWell,
  Island,
  IslandDivider,
  playMotion,
  StatusDot,
  Switch,
} from '@nebulahome/ui';

import { clockText, runDayTime } from '@/lib/format-time';
import { runOutcome } from '@/lib/run-outcome';
import type { AutomationDraft } from '@/library/automation-draft';
import { missingOfAutomations } from '@/library/library-import';
import type { RunningRun } from '@/live/use-running-automations';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { isDirty, useEditor } from '@/routes/library/automation-tree/editor-store';
import { ChangesMenu } from '@/routes/library/automation-tree/islands/changes-menu';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';

/** What the island needs. */
export type IdentityIslandProps = {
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
 * @param props - See {@link IdentityIslandProps}.
 * @returns The island.
 */
export function IdentityIsland(props: IdentityIslandProps) {
  const { lastRun, running, isNew, isSwitching, onBack, onSwitch, ref } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const name = useEditor((state) => state.draft.name);
  const icon = useEditor((state) => state.draft.icon);
  const isEnabled = useEditor((state) => state.draft.isEnabled);
  const draft = useEditor((state) => state.draft);
  const hasChanges = useEditor(isDirty);
  const subtitle = useRef<HTMLElement>(null);
  const wasChanged = useRef(hasChanges);

  // The line fades in anew when it changes between how it stands and the changes.
  useLayoutEffect(() => {
    if (wasChanged.current !== hasChanges && subtitle.current !== null) {
      playMotion(
        subtitle.current,
        [
          { opacity: 0, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    }

    wasChanged.current = hasChanges;
  }, [hasChanges]);
  const icons = useCatalogueIcons([icon]);
  const drawing = icon === null ? undefined : icons.get(icon);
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

  let status: {
    readonly tone: 'cyan' | 'danger' | 'neutral' | ReturnType<typeof runOutcome>['tone'];
    readonly text: string;
    readonly isBusy?: boolean;
  };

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
    <Island
      ref={ref}
      label={t('automationTree.identity.label', 'Automation')}
      className="absolute top-4 left-[calc(var(--rail-inset,0px)+16px)] z-10 pr-2"
    >
      <IconButton
        label={t('automationTree.identity.back', 'Back to Automations')}
        title={t('automationTree.identity.back', 'Back to Automations')}
        onClick={onBack}
      >
        <AppIcon id="chevron-left" size={16} />
      </IconButton>
      <IslandDivider />
      <IconWell size={32} tone="neutral" look="framed">
        {drawing === undefined ? (
          <AppIcon id="zap" size={16} />
        ) : (
          <DeviceIcon icon={drawing} size={16} />
        )}
      </IconWell>
      <span className="flex min-w-0 flex-col pr-2 pl-1 leading-[1.2]">
        <b className="text-[15px] font-medium tracking-[-0.01em] whitespace-nowrap">
          {name === '' ? t('automationTree.identity.untitled', 'New automation') : name}
        </b>
        <small
          ref={subtitle}
          className="flex items-center gap-1.5 text-caption whitespace-nowrap text-foreground-subtle"
        >
          {hasChanges ? (
            <>
              <StatusDot
                isBare
                tone="warning"
                title={t('automationTree.changes.unsaved', 'Unsaved changes')}
              />
              <ChangesMenu />
            </>
          ) : (
            <>
              <StatusDot
                isBare
                tone={status.tone}
                isBusy={status.isBusy ?? false}
                title={status.text}
              />
              {status.text} · {blocks}
            </>
          )}
        </small>
      </span>
      <IslandDivider />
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
    </Island>
  );
}
