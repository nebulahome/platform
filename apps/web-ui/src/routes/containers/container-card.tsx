/**
 * The tiles of the containers grid: one container, one compose project, one install still going.
 *
 * The same tile as an integration's, so the grids read as one design. A container carries the logo
 * of what runs it, or its glyph on a tint of its own. The line under the name says how it stands
 * and its version, the strip what it takes of the machine - or, for one that is stopped, the button
 * that starts it, where it may be started from here.
 */
import { useTranslation } from 'react-i18next';

import type { ContainerInstall, ContainerSummary } from '@nebulahome/contracts';
import { AppIcon, ProgressBar, TileAction, TileChip, TileFact } from '@nebulahome/ui';

import { BrandTile, type TileStanding } from '@/components/brand-tile';
import { groupUsage, type ComposeGroup } from '@/containers/container-groups';
import { CONTAINER_STATES, containerStanding } from '@/containers/container-health';
import type { ContainerOwner } from '@/containers/use-container-owners';
import { defineMessage, text, translate } from '@/i18n/messages';
import { formatBytes, formatPercent } from '@/lib/format-bytes';
import { ContainerMark, containerTintOf, tintOf } from '@/routes/containers/container-parts';

/** What each phase of a compose operation is called on a card. */
const COMPOSE_PHASE_LABELS = {
  pulling: defineMessage('containers.containerCard.pulling', 'Pulling'),
  starting: defineMessage('containers.containerCard.starting', 'Starting'),
  stopping: defineMessage('containers.containerCard.stopping', 'Stopping'),
  removing: defineMessage('containers.containerCard.removing', 'Removing'),
  done: defineMessage('common.done', 'Done'),
  failed: defineMessage('containers.containerCard.failed', 'Failed'),
} as const;

/** What each phase of an install is called on a card. */
const INSTALL_PHASE_LABELS = {
  pulling: defineMessage('containers.containerCard.downloading', 'Downloading'),
  creating: defineMessage('containers.containerCard.creating', 'Creating'),
  starting: defineMessage('containers.containerCard.starting', 'Starting'),
  failed: defineMessage('containers.containerCard.failed', 'Failed'),
} as const;

/**
 * The path of a container's page.
 *
 * @param name - The container.
 * @returns `/containers/<name>`.
 */
export function containerPath(name: string): string {
  return `/containers/${encodeURIComponent(name)}`;
}

/**
 * The path of a compose project's page.
 *
 * @param project - The project.
 * @returns `/containers/compose/<project>`.
 */
export function composePath(project: string): string {
  return `/containers/compose/${encodeURIComponent(project)}`;
}

/** What the figures need. */
type UsageProps = {
  readonly cpuPercent: number | null;
  readonly memoryUsedBytes: number | null;
};

/**
 * What something takes of the machine, as two chips; a dash for what is not measured yet.
 *
 * @param props - See {@link UsageProps}.
 * @returns The chips.
 */
function Usage(props: UsageProps) {
  const { t } = useTranslation();

  const { cpuPercent, memoryUsedBytes } = props;

  return (
    <>
      <TileChip
        icon={<AppIcon id="cpu" size={15} />}
        title={t('containers.containerCard.processor', 'Processor')}
      >
        {cpuPercent === null ? '—' : formatPercent(cpuPercent)}
      </TileChip>
      <TileChip
        icon={<AppIcon id="memory-stick" size={15} />}
        title={t('containers.containerCard.memory', 'Memory')}
      >
        {memoryUsedBytes === null ? '—' : formatBytes(memoryUsedBytes)}
      </TileChip>
    </>
  );
}

/** What the Start button needs. */
type StartProps = {
  readonly isStarting: boolean;
  readonly onStart: () => void;
};

/**
 * Starts what is stopped, from its tile.
 *
 * @param props - See {@link StartProps}.
 * @returns The button.
 */
function Start(props: StartProps) {
  const { t } = useTranslation();

  return (
    <TileAction
      isLabelShown
      icon="play"
      label={t('containers.container.start', 'Start')}
      isBusy={props.isStarting}
      onPress={props.onStart}
    />
  );
}

/**
 * That something is the platform's own.
 *
 * @returns The fact.
 */
function PlatformFact() {
  const { t } = useTranslation();

  return (
    <TileFact
      icon="lock"
      title={t('containers.containerCard.partOfThePlatform', 'Part of the platform')}
    />
  );
}

/** What a container's tile needs. */
export type ContainerCardProps = {
  readonly container: ContainerSummary;

  /** What runs it, when an integration or a package does. */
  readonly owner: ContainerOwner | null;

  /** Starts it; absent for one that cannot be started from here, or for whoever may not. */
  readonly onStart?: (() => void) | undefined;

  /** Whether it is being started. */
  readonly isStarting?: boolean;

  /** Rings once: it was just started from here. */
  readonly isHighlighted?: boolean;
};

/**
 * One container started on its own. The whole tile leads to its page.
 *
 * @param props - See {@link ContainerCardProps}.
 * @returns The tile.
 */
export function ContainerCard(props: ContainerCardProps) {
  const { t } = useTranslation();

  const { container, owner, onStart, isStarting = false, isHighlighted = false } = props;
  const isRunning = container.state === 'running';

  return (
    <BrandTile
      name={container.displayName}
      to={containerPath(container.name)}
      hint={container.image}
      mark={
        <ContainerMark
          name={container.name}
          icon="container"
          size={40}
          owner={owner}
          isSelf={container.isSelf}
        />
      }
      tint={containerTintOf(container, owner)}
      standing={{
        ...containerStanding(container),
        ...(container.version === null ? {} : { detail: container.version }),
      }}
      phoneKeeps="label"
      facts={
        <>
          {container.isSystem ? <PlatformFact /> : null}
          {container.update.isAvailable && !container.update.isInstalling ? (
            <TileFact
              icon="circle-arrow-up"
              tone="primary"
              title={t('containers.containerCard.updateReady', 'Update {{version}} ready', {
                version: container.update.latestVersion ?? '',
              })}
            />
          ) : null}
        </>
      }
      strip={
        isRunning ? (
          <Usage cpuPercent={container.cpuPercent} memoryUsedBytes={container.memoryUsedBytes} />
        ) : onStart === undefined ? null : (
          <Start isStarting={isStarting} onStart={onStart} />
        )
      }
      isStripKept={!isRunning && onStart !== undefined}
      isIdle={!isRunning}
      isHighlighted={isHighlighted}
    />
  );
}

/**
 * How a project stands: its operation, when one is going, or how many of its containers run.
 *
 * @param group - The project.
 * @returns The line of its tile.
 */
function projectStanding(group: ComposeGroup): TileStanding {
  const phase = group.operation?.phase;

  if (phase !== undefined && phase !== 'done' && phase !== 'failed') {
    return { tone: 'accent', label: text(COMPOSE_PHASE_LABELS[phase]), isBusy: true };
  }

  const { running } = groupUsage(group);
  const total = group.containers.length;

  if (total === 0) {
    return phase === 'failed'
      ? { tone: 'danger', label: translate('containers.containerCard.failed', 'Failed') }
      : {
          tone: 'neutral',
          label: translate('containers.containerCard.noContainerYet', 'No container yet'),
        };
  }

  const detail = translate('containers.count', {
    count: total,
    defaultValue_one: '{{count}} container',
    defaultValue_other: '{{count}} containers',
  });

  if (group.containers.some((container) => container.health === 'unhealthy')) {
    return {
      tone: 'warning',
      label: translate('containers.containerHealth.unhealthy', 'Unhealthy'),
      detail,
    };
  }

  if (running > 0 && running < total) {
    return {
      tone: 'warning',
      label: translate(
        'containers.containerCard.runningOfTotalRunning',
        '{{running}} of {{total}} running',
        { running: String(running), total: String(total) },
      ),
    };
  }

  const { tone, label } = CONTAINER_STATES[running === total ? 'running' : 'exited'];

  return { tone, label: text(label), detail };
}

/** What a project's tile needs. */
export type ComposeCardProps = {
  readonly group: ComposeGroup;

  /** Starts all of it; absent for one that is not run from here, or for whoever may not. */
  readonly onStart?: (() => void) | undefined;

  /** Whether it has been asked to start. */
  readonly isStarting?: boolean;
};

/**
 * One compose project: its containers together. The whole tile leads to the project's page.
 *
 * @param props - See {@link ComposeCardProps}.
 * @returns The tile.
 */
export function ComposeCard(props: ComposeCardProps) {
  const { group, onStart, isStarting = false } = props;
  const usage = groupUsage(group);
  const standing = projectStanding(group);
  const canStart = onStart !== undefined && usage.running === 0 && standing.isBusy !== true;

  return (
    <BrandTile
      name={group.title}
      to={composePath(group.project)}
      hint={group.containers.map((container) => container.compose?.service).join(', ')}
      mark={<ContainerMark name={group.project} icon="layers" size={40} />}
      tint={tintOf(group.project)}
      standing={standing}
      phoneKeeps="label"
      facts={group.isSystem ? <PlatformFact /> : undefined}
      strip={
        usage.running > 0 ? (
          <Usage cpuPercent={usage.cpuPercent} memoryUsedBytes={usage.memoryUsedBytes} />
        ) : canStart ? (
          <Start isStarting={isStarting} onStart={onStart} />
        ) : null
      }
      isStripKept={canStart}
      isIdle={usage.running === 0}
    />
  );
}

/** What an install's tile needs. */
type InstallCardProps = {
  readonly install: ContainerInstall;

  /** Forgets a failed install; absent for somebody who may not. */
  readonly onDismiss?: (name: string) => void;
};

/**
 * One container being installed: the image being pulled, made and started. It opens nothing - there
 * is no container yet - and, once failed, says why, with the way to put it away.
 *
 * @param props - See {@link InstallCardProps}.
 * @returns The tile.
 */
export function InstallCard(props: InstallCardProps) {
  const { t } = useTranslation();

  const { install, onDismiss } = props;
  const isFailed = install.phase === 'failed';
  const isPulling = install.phase === 'pulling';
  const error =
    install.error ?? t('containers.containerCard.itDidNotInstall', 'It did not install');

  return (
    <BrandTile
      name={install.name}
      to={null}
      hint={isFailed ? error : install.image}
      mark={<ContainerMark name={install.name} icon="download" size={40} />}
      tint={tintOf(install.name)}
      standing={
        isFailed
          ? { tone: 'danger', label: error }
          : {
              tone: 'accent',
              label: text(INSTALL_PHASE_LABELS[install.phase]),
              isBusy: true,
              ...(isPulling && install.progress !== null
                ? { detail: `${String(Math.round(install.progress))}%` }
                : {}),
            }
      }
      strip={
        !isFailed ? (
          <ProgressBar
            percent={isPulling ? install.progress : null}
            label={t('containers.containerCard.installingName', 'Installing {{name}}', {
              name: install.name,
            })}
          />
        ) : onDismiss === undefined ? null : (
          <TileAction
            isLabelShown
            icon="x"
            label={t('containers.containerCard.dismiss', 'Dismiss')}
            onPress={() => {
              onDismiss(install.name);
            }}
          />
        )
      }
      isStripKept
      isIdle
    />
  );
}
