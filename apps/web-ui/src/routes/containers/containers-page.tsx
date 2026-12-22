/**
 * The containers the machine runs, as a grid of cards like the integrations'.
 *
 * One card per compose project - the platform's own first, called NebulaHome - opening a page of
 * the project's containers, and one per container started on its own, opening the container's
 * page. What each card says is whether it runs and what it takes of the machine; everything else
 * is a click away.
 *
 * The owner adds from here: **Install container** looks an image up on Docker Hub and runs it,
 * **New compose** takes a compose file, written or uploaded. Both answer at once and the work goes
 * on in a card of its own - an image being pulled, a project being brought up - until it is a
 * container. Newer images are looked for every few hours on their own, so there is no button for
 * it.
 *
 * When Docker cannot be seen - its socket was not given to the platform, the supervisor is not
 * running - the page says so and why, in a card of its own rather than an empty grid, because an
 * empty grid would say the machine runs nothing.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ContainerSummary } from '@nebulahome/contracts';
import {
  AddTile,
  AppIcon,
  Button,
  Facet,
  GROUP_TILE_GRID,
  Menu,
  NoMatches,
  SelectField,
  type MenuItem,
  type UiIconId,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { CONTAINER_QUERY_KEYS, dismissInstall, fetchContainers } from '@/containers/api';
import {
  CONTAINER_FILTER_CODEC,
  CONTAINER_RUN_STATES,
  OPEN_CONTAINER_FILTER,
  runStateOf,
  type ContainerOwnerChoice,
  type ContainerRunState,
} from '@/containers/container-filters';
import { containerTiles, type ComposeGroup } from '@/containers/container-groups';
import { useComposeControl, useContainerControl } from '@/containers/use-container-control';
import { useContainerOwners } from '@/containers/use-container-owners';
import { defineMessage, type Message, text, translate, withLabels } from '@/i18n/messages';
import { signalled } from '@/lib/signalled';
import { useListState } from '@/lib/use-list-state';
import { usePulse } from '@/lib/use-pulse';
import { ComposeEditorDialog } from '@/routes/containers/compose-editor-dialog';
import { ComposeCard, ContainerCard, InstallCard } from '@/routes/containers/container-card';
import { DockerUnavailable } from '@/routes/containers/container-parts';
import { InstallContainerDialog } from '@/routes/containers/install-container-dialog';
import { FilterSheet } from '@/routes/library/filter-sheet';
import { LibraryPage } from '@/routes/library/library-page';
import { SearchWithInstall, StateFacet } from '@/routes/packages/catalogue-tools';

/** What each run state is called, and its dot in the tone the card gives it. */
const RUN_STATES: Readonly<
  Record<ContainerRunState, { readonly label: Message; readonly dot: string }>
> = {
  running: {
    label: defineMessage('containers.containers.running', 'Running'),
    dot: 'bg-success',
  },
  stopped: {
    label: defineMessage('containers.containers.stopped', 'Stopped'),
    dot: 'bg-foreground-subtle',
  },
};

/** The owner choices, for the facet. */
const OWNER_OPTIONS: readonly { readonly value: ContainerOwnerChoice; readonly label: Message }[] =
  [
    { value: 'any', label: defineMessage('containers.containers.anyone', 'Anyone') },
    { value: 'system', label: defineMessage('containers.containers.platform', 'The platform') },
    {
      value: 'integration',
      label: defineMessage(
        'containers.containers.integrationOrPackage',
        'An integration or a package',
      ),
    },
    { value: 'other', label: defineMessage('containers.containers.you', 'You') },
  ];

/** What there is to add, drawn in the last tile's empty slots. */
const ADD_GLYPHS: readonly UiIconId[] = ['container', 'layers', 'database', 'server', 'terminal'];

/**
 * Renders the containers page.
 *
 * @returns The page.
 */
export function ContainersPage() {
  const { t } = useTranslation();

  const queryClient = useQueryClient();
  const can = useSession((state) => state.can);
  const canInstall = can('container:install');
  const canControl = can('container:control');
  const [isInstalling, setInstalling] = useState(false);
  const [isComposing, setComposing] = useState(false);
  const containers = useQuery({
    queryKey: CONTAINER_QUERY_KEYS.list,
    queryFn: signalled(fetchContainers),

    // The readings move every ten seconds; the page follows them while it is looked at.
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
  });
  const dismiss = useMutation({
    mutationFn: dismissInstall,

    /** Reads the list again without the install. */
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONTAINER_QUERY_KEYS.list });
    },
  });

  const [pulsed, pulse] = usePulse();
  const ownerOfContainer = useContainerOwners();
  const control = useContainerControl((done) => {
    pulse(done.container.name);
  });
  const composeControl = useComposeControl();

  const [filter, setFilter] = useListState(CONTAINER_FILTER_CODEC);
  const docker = containers.data?.docker;
  const items = containers.data?.items ?? [];
  const tiles = containerTiles(
    items,
    containers.data?.composeOperations ?? [],
    containers.data?.installs ?? [],
    filter,
  );
  // Containers, as the total is: a project's tile stands for all of its own.
  const shownCount = tiles.reduce(
    (sum, tile) =>
      sum + (tile.kind === 'compose' ? tile.containers.length : Number(tile.kind === 'container')),
    0,
  );
  const narrowed = Number(filter.runs.length > 0) + Number(filter.owner !== 'any');
  const isDockerUp = docker?.isAvailable === true;
  const hasCompose = docker?.composeVersion !== null && docker?.composeVersion !== undefined;
  const isEmpty =
    isDockerUp &&
    items.length === 0 &&
    (containers.data?.installs.length ?? 0) === 0 &&
    (containers.data?.composeOperations.length ?? 0) === 0;
  const canAdd = canInstall && isDockerUp;
  const runCounts = new Map<ContainerRunState, number>();

  for (const item of items) {
    runCounts.set(runStateOf(item), (runCounts.get(runStateOf(item)) ?? 0) + 1);
  }

  /**
   * Ticks or unticks one run state.
   *
   * @param state - The state.
   * @param isChecked - Whether it is now ticked.
   */
  const toggleRun = (state: ContainerRunState, isChecked: boolean): void => {
    setFilter({
      ...filter,
      runs: isChecked
        ? CONTAINER_RUN_STATES.filter((each) => each === state || filter.runs.includes(each))
        : filter.runs.filter((each) => each !== state),
    });
  };

  /**
   * What starts a stopped container, where it may be: not one an integration or a package runs,
   * which starts it itself.
   *
   * @param container - The container.
   * @returns What starts it, or undefined.
   */
  const startOf = (container: ContainerSummary): (() => void) | undefined =>
    canControl &&
    container.refusal === null &&
    (container.state === 'exited' || container.state === 'created')
      ? () => {
          control.mutate({ container, action: 'start' });
        }
      : undefined;

  /**
   * What starts a compose project, where it may be: one deployed from here.
   *
   * @param group - The project.
   * @returns What starts it, or undefined.
   */
  const startOfProject = (group: ComposeGroup): (() => void) | undefined =>
    canControl && group.isEditable && !group.isSystem
      ? () => {
          composeControl.mutate({ project: group.project, action: 'start' });
        }
      : undefined;

  // The two ways to add one, from the header and from the last tile.
  const ways: MenuItem[] = [
    {
      label: t('containers.containers.image', 'Image'),
      description: t(
        'containers.containers.oneContainerFromA',
        'One container from a registry image',
      ),
      icon: 'container',
      /** Opens the install of one image. */
      onSelect: () => {
        setInstalling(true);
      },
    },
    {
      label: t('containers.containers.compose', 'Compose'),
      description: hasCompose
        ? t(
            'containers.containers.severalContainersFromA',
            'Several containers from a compose file',
          )
        : t(
            'containers.containers.dockerComposeIsNot',
            'docker compose is not installed where NebulaHome runs',
          ),
      icon: 'layers',
      disabled: !hasCompose,
      /** Opens a new compose project. */
      onSelect: () => {
        setComposing(true);
      },
    },
  ];

  return (
    <>
      <LibraryPage
        title={t('containers.containers.containers', 'Containers')}
        counted={(count) =>
          translate('containers.count', {
            count,
            defaultValue_one: '{{count}} container',
            defaultValue_other: '{{count}} containers',
          })
        }
        count={containers.isPending ? undefined : items.length}
        shownCount={shownCount}
        summary={
          isDockerUp
            ? [
                `Docker ${docker.version ?? ''}`.trim(),
                docker.composeVersion === null
                  ? null
                  : t('containers.containers.composeComposeversion', 'Compose {{composeVersion}}', {
                      composeVersion: docker.composeVersion,
                    }),
                docker.platformNetwork === 'host'
                  ? t('containers.containers.hostNetwork', 'host network')
                  : null,
              ]
            : undefined
        }
        tools={
          <>
            <FilterSheet
              label={t('containers.containers.narrowTheContainers', 'Narrow the containers')}
              count={narrowed}
              onClear={() => {
                setFilter({ ...OPEN_CONTAINER_FILTER, search: filter.search });
              }}
            >
              <StateFacet
                title={t('containers.containers.status', 'Status')}
                states={CONTAINER_RUN_STATES}
                chosen={filter.runs}
                counts={containers.data === undefined ? undefined : runCounts}
                label={(state) => text(RUN_STATES[state].label)}
                dot={(state) => RUN_STATES[state].dot}
                onToggle={toggleRun}
              />
              <Facet title={t('containers.containers.belongsTo', 'Belongs to')}>
                <SelectField
                  label={t('containers.containers.belongsTo', 'Belongs to')}
                  isLabelHidden
                  size="compact"
                  options={withLabels(OWNER_OPTIONS)}
                  value={filter.owner}
                  onChange={(owner) => {
                    setFilter({
                      ...filter,
                      owner: OWNER_OPTIONS.find((option) => option.value === owner)?.value ?? 'any',
                    });
                  }}
                />
              </Facet>
            </FilterSheet>
            <SearchWithInstall
              placeholder={t('containers.containers.searchContainers', 'Search containers…')}
              value={filter.search}
              install={
                canAdd ? (
                  <Menu
                    width="wide"
                    className="shrink-0"
                    items={ways}
                    trigger={({ isOpen, toggle, buttonRef }) => (
                      <Button
                        ref={buttonRef}
                        size="compact"
                        aria-haspopup="menu"
                        aria-expanded={isOpen}
                        onClick={toggle}
                      >
                        <AppIcon id="plus" size={14} />
                        {/* A phone keeps the room for the search it sits in: the plus alone, named to a reader. */}
                        <span className="max-sm:sr-only">
                          {t('containers.containers.install', 'Install')}
                        </span>
                        <AppIcon id="chevron-down" size={13} />
                      </Button>
                    )}
                  />
                ) : undefined
              }
              onChange={(search) => {
                setFilter({ ...filter, search });
              }}
            />
          </>
        }
        isPending={containers.isPending}
        error={containers.error}
        isEmpty={isEmpty}
        emptyMessage={t(
          'containers.containers.dockerRunsNoContainer',
          'Docker runs no container on this machine.',
        )}
      >
        {docker !== undefined && !docker.isAvailable ? <DockerUnavailable docker={docker} /> : null}

        {isDockerUp && !isEmpty && tiles.length === 0 ? (
          <NoMatches
            query={filter.search}
            onClear={() => {
              setFilter(OPEN_CONTAINER_FILTER);
            }}
          />
        ) : null}

        {tiles.length === 0 ? null : (
          <ul className={GROUP_TILE_GRID}>
            {tiles.map((tile) =>
              tile.kind === 'compose' ? (
                <ComposeCard
                  key={`compose:${tile.project}`}
                  group={tile}
                  onStart={startOfProject(tile)}
                  isStarting={
                    composeControl.isPending && composeControl.variables.project === tile.project
                  }
                />
              ) : tile.kind === 'container' ? (
                <ContainerCard
                  key={tile.container.id}
                  container={tile.container}
                  owner={ownerOfContainer(tile.container)}
                  onStart={startOf(tile.container)}
                  isStarting={
                    control.isPending && control.variables.container.name === tile.container.name
                  }
                  isHighlighted={pulsed === tile.container.name}
                />
              ) : (
                <InstallCard
                  key={`install:${tile.install.name}`}
                  install={tile.install}
                  {...(canInstall
                    ? {
                        /**
                         * Forgets the failed install.
                         *
                         * @param name - The container's name.
                         */
                        onDismiss: (name: string) => {
                          dismiss.mutate(name);
                        },
                      }
                    : {})}
                />
              ),
            )}
            {canAdd ? (
              <li className="grid min-w-0 list-none">
                <Menu
                  width="wide"
                  align="start"
                  className="grid min-w-0"
                  items={ways}
                  trigger={({ isOpen, toggle, buttonRef }) => (
                    <AddTile
                      ref={buttonRef}
                      aria-haspopup="menu"
                      aria-expanded={isOpen}
                      label={t('containers.containers.add', 'Add a container')}
                      note={t('containers.containers.addNote', 'An image or a compose file')}
                      slots={ADD_GLYPHS.map((glyph) => (
                        <AppIcon key={glyph} id={glyph} size={15} />
                      ))}
                      onPress={toggle}
                    />
                  )}
                />
              </li>
            ) : null}
          </ul>
        )}
      </LibraryPage>

      <InstallContainerDialog
        isOpen={isInstalling}
        taken={items.map((item) => item.name)}
        onClose={() => {
          setInstalling(false);
        }}
      />
      <ComposeEditorDialog
        target={isComposing ? { kind: 'new' } : null}
        onClose={() => {
          setComposing(false);
        }}
      />
    </>
  );
}
