/**
 * One automation in the list's table, as the editor's mockup draws it: its icon, its name over
 * its description, how its last run went (or that it runs now), its last runs as a strip, its
 * mode, its switch and its menu.
 *
 * The whole row opens the editor; its last run opens the editor on that run drawn on the tree,
 * its strip on the editor's History. The switch acts at once, and the menu - or a right-click on
 * the row - holds what is done to it.
 *
 * An automation that names an entity the house does not have says so in red under its name: it
 * does not run until that is fixed.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { AutomationView, IconView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  cn,
  ContextMenu,
  IconWell,
  OverflowMenu,
  Pill,
  RunStrip,
  StatusDot,
  Switch,
  type MenuItem,
} from '@nebulahome/ui';

import { clockText, runDayTime } from '@/lib/format-time';
import { runOutcome } from '@/lib/run-outcome';
import { isCreatorPaused, modeLabel } from '@/library/automation-filters';
import type { RunningRun } from '@/live/use-running-automations';
import { DeviceIcon } from '@/routes/library/device-icon';

/**
 * The column widths, shared by the heading and every row so they line up: Name, Last run, Last
 * runs, Mode, On and the menu. Below md only the name, the switch and the menu.
 */
export const AUTOMATION_COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_auto_32px] items-center gap-4 ' +
  'md:grid-cols-[minmax(0,1fr)_220px_112px_84px_52px_32px]';

/** A rectangle on the page, as a plain object: where the editor grows from. */
export type MorphRect = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

/** What the editor is opened with. */
export type EditorEntry = {
  /** Where it grows from. */
  readonly morphFrom: MorphRect;

  /** The run to draw on the tree. */
  readonly showRun?: string;

  /** The panel it opens with. */
  readonly overlay?: 'history';
};

/** What one row needs. */
export type AutomationRowProps = {
  /** The automation. */
  readonly automation: AutomationView;

  /** Its run going on now, if any. */
  readonly running?: RunningRun | undefined;

  /** Its icon's drawing, when it has an icon the catalogue knows. */
  readonly icon?: IconView | undefined;

  /** Whether a write for this row is in flight. */
  readonly isBusy: boolean;

  /** Whether the person may change it: turn it on or off. */
  readonly canWrite?: boolean;

  /** Whether it has just come back from the editor, or just appeared: it flashes once. */
  readonly isFlashing?: boolean;

  /** What its menu holds. */
  readonly menu: readonly MenuItem[];

  /** Opens the editor, from the row's place on the page. */
  readonly onOpen: (entry: EditorEntry) => void;

  /** Turns it on or off. */
  readonly onToggle: (isEnabled: boolean) => void;

  /** The row's element, for the list to move it when the order changes. */
  readonly rowRef?: (element: HTMLLIElement | null) => void;
};

/**
 * Where an element is on the page, as a plain object the router's state can carry.
 *
 * @param element - The element.
 * @returns Its box.
 */
export function rectOf(element: Element): MorphRect {
  const box = element.getBoundingClientRect();

  return { left: box.left, top: box.top, width: box.width, height: box.height };
}

/**
 * Renders one automation as a table row.
 *
 * @param props - See {@link AutomationRowProps}.
 * @returns The row.
 */
export function AutomationRow(props: AutomationRowProps) {
  const { t } = useTranslation();

  const {
    automation,
    running,
    icon,
    isBusy,
    canWrite = true,
    isFlashing = false,
    menu,
    onOpen,
    onToggle,
    rowRef,
  } = props;
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [row, setRow] = useState<HTMLLIElement | null>(null);
  const isLive = running !== undefined;
  const isPaused = isCreatorPaused(automation);
  const creatorLabel = automation.createdBy?.displayName ?? automation.createdBy?.username;

  /**
   * Opens the editor from this row.
   *
   * @param more - What else it opens with: a run drawn, the History.
   */
  const open = (more: Omit<EditorEntry, 'morphFrom'> = {}): void => {
    onOpen({
      morphFrom: row === null ? { left: 0, top: 0, width: 0, height: 0 } : rectOf(row),
      ...more,
    });
  };

  const strip = [
    ...automation.recentRuns.map((run) => {
      const outcome = runOutcome(run.result);

      return {
        id: run.id,
        result: run.result,
        title: `${outcome.label} · ${runDayTime(run.time)}`,
      };
    }),
    ...(running === undefined
      ? []
      : [
          {
            id: running.runId,
            result: 'running' as const,
            title: t('library.automationRow.runningSince', 'Running · since {{time}}', {
              time: clockText(running.since),
            }),
          },
        ]),
  ].filter((run, index, runs) => runs.findIndex((other) => other.id === run.id) === index);
  const missingAll = [
    ...automation.missing.entities,
    ...automation.missing.areas,
    ...automation.missing.tags,
  ];

  return (
    <li
      ref={(element) => {
        setRow(element);
        rowRef?.(element);
      }}
      // What the editor closes back onto.
      data-automation-row={automation.id}
      onContextMenu={(event) => {
        if (
          (event.target as HTMLElement).closest('button:not([data-row-cover]), [role="switch"]') ===
          null
        ) {
          event.preventDefault();
          setMenuAt({ x: event.clientX, y: event.clientY });
        }
      }}
      className={cn(
        AUTOMATION_COLUMNS,
        'relative min-h-16 border-t border-border py-2.5 pr-3 pl-5 transition-colors first:border-t-0',
        'hover:bg-surface-raised/55',
        isFlashing ? 'animate-tile-pulse' : undefined,
      )}
    >
      <button
        type="button"
        data-row-cover=""
        data-opens={`/automations/${automation.id}`}
        aria-label={t('library.automationRow.openName', 'Open {{name}}', { name: automation.name })}
        onClick={() => {
          open();
        }}
        className="absolute inset-0 z-1 cursor-pointer focus-visible:outline-offset-[-2px]"
      />

      <span className="flex min-w-0 items-center gap-3">
        <IconWell
          size={36}
          tone={
            isLive ? 'cyan' : automation.isEnabled ? 'primary' : isPaused ? 'warning' : 'neutral'
          }
          {...(automation.isEnabled || isLive ? {} : { look: 'framed' as const })}
          isBusy={isLive}
          className={
            automation.isEnabled || isLive || isPaused ? undefined : 'text-foreground-subtle'
          }
        >
          {automation.icon === null || icon === undefined ? (
            <AppIcon id="zap" size={16} />
          ) : (
            <DeviceIcon icon={icon} size={16} />
          )}
        </IconWell>
        <span className="flex min-w-0 flex-col gap-px">
          <span className="flex min-w-0 items-center gap-2">
            <b className="truncate text-ui font-medium">{automation.name}</b>
            {isPaused ? (
              <Pill size="small" tone="warning">
                {t('library.automationRow.pausedPill', 'Paused')}
              </Pill>
            ) : null}
          </span>
          {missingAll.length > 0 ? (
            <span
              className="flex min-w-0 items-center gap-1 text-[12.5px]/[1.4] text-danger"
              title={missingAll.join(', ')}
            >
              <AppIcon id="triangle-alert" size={13} className="shrink-0" />
              <span className="truncate">
                {t('library.automationRow.missingEntities', {
                  count: missingAll.length,
                  defaultValue_one: 'References 1 missing entity: cannot run',
                  defaultValue_other: 'References {{count}} missing entities: cannot run',
                })}
              </span>
            </span>
          ) : isPaused ? (
            <span className="flex min-w-0 items-center gap-1 text-[12.5px]/[1.4] text-warning">
              <AppIcon id="circle-slash" size={13} className="shrink-0" />
              <span className="truncate">
                {creatorLabel === undefined
                  ? t('library.automationRow.pausedAccountOff', 'Paused · creator turned off')
                  : t('library.automationRow.pausedByCreator', 'Paused · {{creator}} turned off', {
                      creator: creatorLabel,
                    })}
              </span>
            </span>
          ) : automation.description === '' ? null : (
            <span className="line-clamp-1 text-[12.5px]/[1.4] text-foreground-muted">
              {automation.description}
            </span>
          )}
        </span>
      </span>

      <span className="relative z-2 hidden min-w-0 md:flex">
        <LastRun automation={automation} running={running} onOpen={open} />
      </span>

      <span
        className={cn(
          'relative z-2 hidden md:flex',
          automation.isEnabled ? undefined : 'opacity-50',
        )}
      >
        <Button
          variant="bare"
          size="compact"
          className="h-6.5 px-0"
          aria-label={t('library.automationRow.lastRunsOf', 'Last runs of {{name}}, open History', {
            name: automation.name,
          })}
          onClick={() => {
            open({ overlay: 'history' });
          }}
        >
          <RunStrip
            label={t('library.automationRow.lastRunsOf', 'Last runs of {{name}}, open History', {
              name: automation.name,
            })}
            runs={strip.slice(-12)}
          />
        </Button>
      </span>

      <span className="hidden font-mono text-mono-ui text-foreground-muted md:block">
        {modeLabel(automation.mode)}
      </span>

      <span
        className="relative z-2 flex"
        title={
          automation.isEnabled
            ? t('library.automationRow.onTitle', 'Enabled: runs when triggered')
            : t('library.automationRow.offTitle', 'Disabled: triggers are ignored')
        }
      >
        <Switch
          label={t('library.automationRow.nameOn', '{{name}} enabled', { name: automation.name })}
          size="small"
          isOn={automation.isEnabled}
          isBusy={isBusy}
          disabled={!canWrite}
          onChange={onToggle}
        />
      </span>

      <span className="relative z-2">
        <OverflowMenu
          label={t('library.automationRow.moreForName', 'More for {{name}}', {
            name: automation.name,
          })}
          items={menu}
        />
      </span>

      <ContextMenu
        label={t('library.automationRow.moreForName', 'More for {{name}}', {
          name: automation.name,
        })}
        heading={automation.name}
        at={menuAt}
        items={menu}
        onClose={() => {
          setMenuAt(null);
        }}
      />
    </li>
  );
}

/** What the last run cell needs. */
type LastRunProps = {
  readonly automation: AutomationView;
  readonly running: RunningRun | undefined;
  readonly onOpen: (more?: Omit<EditorEntry, 'morphFrom'>) => void;
};

/**
 * How the last run went, which opens the editor on it; that it runs now, which opens its History;
 * or that it never ran.
 *
 * @param props - See {@link LastRunProps}.
 * @returns The cell.
 */
function LastRun(props: LastRunProps): ReactNode {
  const { t } = useTranslation();

  const { automation, running, onOpen } = props;

  if (running !== undefined) {
    return (
      <Button
        variant="bare"
        size="compact"
        className="-ml-2 px-2 text-cyan"
        title={t('library.automationRow.showItsHistory', 'Show history')}
        onClick={() => {
          onOpen({ overlay: 'history' });
        }}
      >
        <StatusDot
          isBare
          isBusy
          tone="cyan"
          title={t('library.automationRow.running', 'Running')}
        />
        {t('library.automationRow.runningSince', 'Running · since {{time}}', {
          time: clockText(running.since),
        })}
      </Button>
    );
  }

  if (automation.lastRun === null) {
    return (
      <span className="flex items-center gap-2 text-ui-sm text-foreground-subtle">
        <StatusDot isBare tone="neutral" title={t('library.automationRow.neverRan', 'Never ran')} />
        {t('library.automationRow.neverRan', 'Never ran')}
      </span>
    );
  }

  const { id, result, time } = automation.lastRun;
  const outcome = runOutcome(result);

  return (
    <Button
      variant="bare"
      size="compact"
      className={cn('-ml-2 max-w-full px-2', outcome.tone === 'danger' ? 'text-danger' : undefined)}
      title={t('library.automationRow.showThisRun', 'Show run on tree')}
      onClick={() => {
        onOpen({ showRun: id });
      }}
    >
      <StatusDot isBare tone={outcome.tone} title={outcome.label} />
      <span className="truncate tabular">
        {outcome.label} · {runDayTime(time)}
      </span>
    </Button>
  );
}
