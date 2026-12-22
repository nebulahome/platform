/**
 * The saved states of the house.
 *
 * A scene is a button: it sets a set of entities to a set of states. This page lists them as
 * cards, lets anyone who may apply press Apply, and lets anyone who may write make, edit or
 * remove one — including the states themselves, not just the names.
 *
 * Apply is the one control a card carries in words, because it is what the card is for. Editing
 * and deleting sit behind the row's menu, the way they do on an automation: a card with
 * Edit and Remove spelled out above its name gave the two rarest actions the most prominent
 * place on it, and three buttons on a card that is itself a button is a card nobody can read.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import type { AreaView, EntityView, SceneRun, SceneView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  ConfirmDialog,
  EmptyState,
  Facet,
  NoMatches,
  OverflowMenu,
  SearchField,
  ShowOnly,
  SortHeader,
  TableFooter,
  toast,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { NO_AREA } from '@/lib/area-tree';
import { DOCS_LINKS } from '@/lib/docs-links';
import { toMessage, whyFailed } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';
import { useListState } from '@/lib/use-list-state';
import { usePaging } from '@/lib/use-paging';
import {
  applyScene,
  createScene,
  deleteScene,
  fetchEntities,
  fetchScenes,
  LIBRARY_QUERY_KEYS,
} from '@/library/api';
import {
  matchesSceneFilter,
  OPEN_SCENE_FILTER,
  SCENE_FILTER_CODEC,
  sceneNarrowingCount,
} from '@/library/list-filters';
import { toastSceneApplied, toastSceneFailed } from '@/library/scene-apply-toast';
import { sceneEntityCount, sceneMissingCount } from '@/library/scene-counts';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { FilterSheet } from '@/routes/library/filter-sheet';
import { LibraryImportFlow, type ImportResult } from '@/routes/library/library-import-flow';
import { LibraryPage } from '@/routes/library/library-page';
import { RoomFilter } from '@/routes/library/room-filter';
import { TablePanel } from '@/routes/library/table-panel';
import { targetShort, type TargetNames } from '@/routes/library/targets/target-words';
import { useAreas } from '@/routes/library/use-areas';
import { useTags } from '@/routes/library/use-tags';

/**
 * The areas a scene sets something in: those it names, and those its entities are in.
 *
 * @param scene - The scene.
 * @param entities - Every entity, by address.
 * @param areas - Every area, by key.
 * @returns Distinct area names, in first-seen order.
 */
function areaNamesFor(
  scene: SceneView,
  entities: ReadonlyMap<string, EntityView>,
  areas: ReadonlyMap<string, AreaView>,
): string[] {
  const names = scene.members.map(({ target }) =>
    target.kind === 'entity'
      ? entities.get(target.entityId)?.areaName
      : target.kind === 'area'
        ? areas.get(target.areaKey)?.name
        : undefined,
  );

  return [...new Set(names.filter((name) => name !== undefined && name !== null))];
}

/** The columns the table sorts by; the first is the order it opens in. */
const SORTS = ['name', 'members'] as const;

/** One column the table sorts by. */
type SceneSort = (typeof SORTS)[number];

/**
 * The column widths, shared by the header and every row so they line up: the name takes the
 * room, the member count, Apply and the menu stay fixed. Fixed rather than `auto`, because the
 * header has nothing over Apply and an `auto` column there would push Members off the counts.
 */
const SCENE_COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 ' +
  'md:grid-cols-[minmax(0,1fr)_96px_112px_40px]';

/**
 * Renders the scenes page.
 *
 * @returns The page.
 */
export function ScenesPage() {
  const { t } = useTranslation();

  const can = useSession((state) => state.can);
  const canWrite = can('scene:write');
  const canApply = can('scene:apply');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useListState(SCENE_FILTER_CODEC);
  const { areas } = useAreas();
  const { tags } = useTags();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SceneView | null>(null);

  const scenes = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.scenes,
    queryFn: signalled(fetchScenes),
  });

  const entities = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.entities,
    queryFn: signalled(fetchEntities),
  });

  const items = scenes.data ?? [];
  const memberCount = items.reduce((sum, scene) => sum + sceneEntityCount(scene), 0);
  const entityById = new Map<string, EntityView>(
    (entities.data ?? []).map((entity) => [entity.entityId, entity]),
  );
  const icons = useCatalogueIcons(items.map((scene) => scene.icon));
  const areaByKey = new Map(areas.map((area) => [area.key, area]));
  const names: TargetNames = {
    /**
     * Names an entity.
     *
     * @param entityId - Its address.
     * @returns Its name.
     */
    entity: (entityId) => entityById.get(entityId)?.name,

    /**
     * Names an area.
     *
     * @param areaKey - Its key.
     * @returns Its name.
     */
    area: (areaKey) => areaByKey.get(areaKey)?.name,

    /**
     * Names a tag.
     *
     * @param tagKey - Its key.
     * @returns Its name.
     */
    tag: (tagKey) => tags.find((tag) => tag.key === tagKey)?.name,
  };
  const shown = items.filter((scene) =>
    matchesSceneFilter(scene, filter, {
      areaName: scene.areaKey === null ? undefined : areaByKey.get(scene.areaKey)?.name,
      memberNames: scene.members.flatMap(({ target }) => {
        const entity = target.kind === 'entity' ? entityById.get(target.entityId) : undefined;

        return entity === undefined
          ? [targetShort(target, names)]
          : [entity.name, entity.areaName ?? ''];
      }),
    }),
  );
  const paging = usePaging('scenes', SORTS, shown.length);
  const rows = paging.rows(
    [...shown].sort((left, right) => {
      const byName = left.name.localeCompare(right.name);
      const order =
        paging.sort === 'members'
          ? sceneEntityCount(left) - sceneEntityCount(right) || byName
          : byName;

      return paging.direction === 'asc' ? order : -order;
    }),
  );

  /**
   * A heading that sorts the table, in its header cell.
   *
   * @param column - The column it sorts by.
   * @param label - The heading.
   * @param className - The cell's classes: when it shows.
   * @returns The cell.
   */
  const sortCell = (column: SceneSort, label: string, className?: string): ReactNode => {
    return <SortHeader paging={paging} column={column} label={label} className={className} />;
  };

  // How many scenes stand on each area, by key; NO_AREA: on none.
  const areaCounts = new Map<string, number>();

  for (const scene of items) {
    const key = scene.areaKey ?? NO_AREA;

    areaCounts.set(key, (areaCounts.get(key) ?? 0) + 1);
  }

  const apply = useMutation({
    /**
     * Applies one scene.
     *
     * @param sceneId - Which one.
     * @returns What the server reported.
     */
    mutationFn: async (sceneId: string): Promise<SceneRun> => applyScene(sceneId),

    /**
     * Clears the card's spinner and says how it went.
     *
     * @param result - What came back.
     * @param sceneId - The scene.
     */
    onSuccess: (result, sceneId) => {
      setBusyId(null);
      toastSceneApplied(result, items.find((each) => each.id === sceneId)?.name ?? sceneId, {
        /**
         * Names an entity.
         *
         * @param entityId - Its address.
         * @returns Its name.
         */
        nameOf: (entityId) => entityById.get(entityId)?.name ?? entityId,

        /** Applies it again. */
        onRetry: () => {
          setBusyId(sceneId);
          apply.mutate(sceneId);
        },
      });
    },

    /**
     * Says why nothing was applied.
     *
     * @param error - What went wrong.
     * @param sceneId - The scene.
     */
    onError: (error: unknown, sceneId) => {
      setBusyId(null);
      toastSceneFailed(error, items.find((each) => each.id === sceneId)?.name ?? sceneId);
    },
  });

  const remove = useMutation({
    /**
     * Deletes one scene.
     *
     * @param scene - Which one.
     */
    mutationFn: async (scene: SceneView): Promise<void> => {
      await deleteScene(scene.id);
    },

    /**
     * Says it is gone.
     *
     * @param result - Nothing.
     * @param scene - The scene.
     */
    onSuccess: (result, scene) => {
      toast.success({
        title: t('library.sceneDialog.removed', '{{name}} removed', { name: scene.name }),
      });
    },

    /**
     * Says why it is still there.
     *
     * @param error - What went wrong.
     */
    onError: (error: unknown) => {
      toast.error({
        title: t('library.sceneDialog.notRemoved', 'The scene was not removed'),
        ...whyFailed(error),
      });
    },

    /** Closes the question and reads the list back, whether it worked or not. */
    onSettled: async () => {
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.scenes });
    },
  });

  /** Unsets every facet, keeping the search. */
  const clearFacets = (): void => {
    setFilter({ ...OPEN_SCENE_FILTER, search: filter.search });
  };

  /**
   * Creates every scene a file brought in, one after another, and says how it went.
   *
   * @param result - What the import produced.
   */
  const importAll = async (result: ImportResult): Promise<void> => {
    if (result.kind !== 'scenes') {
      return;
    }

    const failed: string[] = [];

    for (const item of result.items) {
      try {
        // eslint-disable-next-line no-await-in-loop -- one at a time, so a big file does not flood the API and the order holds
        await createScene({
          key: item.key,
          name: item.name,
          icon: item.icon,
          areaId: item.areaKey === null ? null : (areaByKey.get(item.areaKey)?.id ?? null),
          onFailure: item.onFailure,
          members: [...item.members],
        });
      } catch (error: unknown) {
        failed.push(`${item.name}: ${toMessage(error)}`);
      }
    }

    await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.scenes });

    const imported = result.items.length - failed.length;

    if (failed.length === 0) {
      toast.success({
        title: t('library.scenes.imported', {
          count: imported,
          defaultValue_one: '1 scene imported',
          defaultValue_other: '{{count}} scenes imported',
        }),
      });
    } else {
      toast.warning({
        title: t('library.scenes.importedSome', '{{imported}} of {{total}} imported', {
          imported: String(imported),
          total: String(result.items.length),
        }),
        message: failed.slice(0, 3).join(' · '),
      });
    }
  };

  return (
    <LibraryPage
      title={t('library.scenes.scenes', 'Scenes')}
      counted={(count) =>
        t('library.scenes.count', {
          count,
          defaultValue_one: '{{count}} scene',
          defaultValue_other: '{{count}} scenes',
        })
      }
      count={scenes.isPending ? undefined : items.length}
      shownCount={shown.length}
      summary={[
        t('library.scenes.entitiesSet', {
          count: memberCount,
          defaultValue_one: '{{count}} entity set',
          defaultValue_other: '{{count}} entities set',
        }),
      ]}
      tools={
        <>
          <FilterSheet
            label={t('library.scenes.narrowTheScenes', 'Narrow the scenes')}
            count={sceneNarrowingCount(filter)}
            onClear={clearFacets}
          >
            {/* Fewer than two areas in use, none counting as one, is no choice at all. */}
            {areaCounts.size < 2 && filter.areaKeys.length === 0 ? null : (
              <Facet title={t('library.scenes.area', 'Area')}>
                <RoomFilter
                  label={t('library.scenes.area', 'Area')}
                  values={filter.areaKeys}
                  onChange={(areaKeys) => {
                    setFilter({ ...filter, areaKeys });
                  }}
                  counts={areaCounts}
                  countWord={(count) =>
                    t('library.scenes.sceneCount', {
                      count,
                      defaultValue_one: '{{count}} scene',
                      defaultValue_other: '{{count}} scenes',
                    })
                  }
                  canPickHouse
                  canPickFloors
                />
              </Facet>
            )}
            <Facet title={t('library.scenes.showOnly', 'Show only')}>
              <ShowOnly
                icon="triangle-alert"
                label={t('library.scenes.membersWaiting', 'Members waiting for an entity')}
                isOn={filter.isWaiting}
                onChange={(isWaiting) => {
                  setFilter({ ...filter, isWaiting });
                }}
              />
            </Facet>
          </FilterSheet>
          <SearchField
            placeholder={t('library.scenes.searchScenesMembers', 'Search scenes, members…')}
            value={filter.search}
            // On a phone the pill takes what the page's margins, the Filter and the menu leave.
            className={canWrite ? 'w-[min(24rem,calc(100vw-12rem))] lg:w-96' : ''}
            action={
              canWrite ? (
                <Button
                  size="compact"
                  className="shrink-0"
                  data-opens="/scenes/new"
                  onClick={() => {
                    void navigate('/scenes/new');
                  }}
                >
                  <AppIcon id="plus" size={14} />
                  {/* A phone keeps the room for the search: the plus alone, named to a reader. */}
                  <span className="max-sm:sr-only">
                    {t('library.scenes.newScene', 'New scene')}
                  </span>
                </Button>
              ) : undefined
            }
            onChange={(search) => {
              setFilter({ ...filter, search });
            }}
          />
        </>
      }
      action={
        canWrite ? (
          <LibraryImportFlow
            kind="scenes"
            takenKeys={items.map((scene) => scene.key)}
            onImport={importAll}
          >
            {(choose) => (
              <OverflowMenu
                label={t('library.scenes.moreScenes', 'More for the scenes')}
                items={[
                  {
                    label: t('library.scenes.import', 'Import'),
                    icon: 'download',
                    /** Opens the file chooser. */
                    onSelect: choose,
                  },
                ]}
              />
            )}
          </LibraryImportFlow>
        ) : undefined
      }
      isPending={scenes.isPending || isWaiting(entities)}
      error={scenes.error ?? undefined}
      isEmpty={items.length === 0}
      empty={
        <EmptyState
          icon={<AppIcon id="layers" size={32} />}
          title={t('library.scenes.createYourFirstScene', 'Create your first scene')}
          description={t(
            'library.scenes.sceneRemembersHowA',
            'A scene remembers how a group of devices should be set: lamps dimmed, blinds half closed, music low. One press brings it all back, and an automation can run it too.',
          )}
          action={
            canWrite ? (
              <Button
                data-opens="/scenes/new"
                onClick={() => {
                  void navigate('/scenes/new');
                }}
              >
                <AppIcon id="plus" size={15} />
                {t('library.scenes.newScene', 'New scene')}
              </Button>
            ) : undefined
          }
          learnMoreHref={DOCS_LINKS.scenes}
        />
      }
    >
      {shown.length === 0 ? (
        <NoMatches
          query={filter.search}
          onClear={() => {
            setFilter(OPEN_SCENE_FILTER);
          }}
        />
      ) : null}
      {shown.length === 0 ? null : (
        <TablePanel
          columns={SCENE_COLUMNS}
          head={
            <>
              {sortCell('name', t('library.scenes.scene', 'Scene'))}
              {sortCell('members', t('library.scenes.members', 'Members'), 'hidden md:block')}
              <span />
              <span className="hidden md:block" />
            </>
          }
          footer={
            <TableFooter
              page={paging.page}
              size={paging.size}
              total={shown.length}
              onPage={paging.setPage}
              onSize={paging.setSize}
            />
          }
        >
          <ul>
            {rows.map((scene) => {
              const memberAreas = areaNamesFor(scene, entityById, areaByKey);
              const isBusy = busyId === scene.id;
              const place =
                scene.areaKey === null
                  ? memberAreas.join(', ')
                  : (areaByKey.get(scene.areaKey)?.name ?? scene.areaKey.replaceAll('_', ' '));

              return (
                <li
                  key={scene.id}
                  className={`${SCENE_COLUMNS} border-t border-border px-5 py-3 first:border-t-0`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-field bg-surface-raised text-violet"
                    >
                      {scene.icon === null ? (
                        <AppIcon id="layers" size={17} />
                      ) : (
                        <DeviceIcon icon={icons.get(scene.icon)} size={17} />
                      )}
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <Link
                        to={`/scenes/${scene.id}`}
                        className="truncate text-ui font-medium text-foreground transition-colors hover:text-primary"
                      >
                        {scene.name}
                      </Link>
                      {sceneMissingCount(scene) > 0 ? (
                        <span className="flex items-center gap-1 truncate text-ui-sm text-danger">
                          <AppIcon id="triangle-alert" size={12} />
                          {t('library.scenes.waiting', {
                            count: sceneMissingCount(scene),
                            defaultValue_one: '1 member waits for an entity',
                            defaultValue_other: '{{count}} members wait for an entity',
                          })}
                        </span>
                      ) : (
                        <span className="truncate text-ui-sm text-foreground-subtle">
                          {place === '' ? scene.key : place}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="hidden font-mono text-mono-ui text-foreground-muted tabular md:block">
                    {sceneEntityCount(scene)}
                  </span>
                  <span className="flex justify-end">
                    {canApply ? (
                      <Button
                        variant="ghost"
                        size="compact"
                        isBusy={isBusy}
                        disabled={(busyId !== null && !isBusy) || sceneMissingCount(scene) > 0}
                        onClick={() => {
                          setBusyId(scene.id);
                          apply.mutate(scene.id);
                        }}
                      >
                        <AppIcon id="play" size={13} />
                        {t('library.scenes.apply', 'Apply')}
                      </Button>
                    ) : null}
                  </span>
                  <span className="hidden md:block">
                    {canWrite ? (
                      <OverflowMenu
                        label={t('library.scenes.moreForName', 'More for {{name}}', {
                          name: scene.name,
                        })}
                        items={[
                          {
                            label: t('common.edit', 'Edit'),
                            icon: 'pencil',
                            /** Opens the scene's page. */
                            onSelect: () => {
                              void navigate(`/scenes/${scene.id}`);
                            },
                          },
                          {
                            label: t('common.delete', 'Delete'),
                            icon: 'trash-2',
                            tone: 'danger',
                            disabled: remove.isPending,
                            /** Asks before deleting it. */
                            onSelect: () => {
                              setDeleting(scene);
                            },
                          },
                        ]}
                      />
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </TablePanel>
      )}

      <ConfirmDialog
        isOpen={deleting !== null}
        onClose={() => {
          setDeleting(null);
        }}
        title={
          deleting === null
            ? t('library.scenes.deleteThisScene', 'Delete this scene?')
            : t('library.scenes.deleteName', 'Delete {{name}}?', { name: deleting.name })
        }
        description={t('library.scenes.deleteNote', 'Applying it will no longer be possible.')}
        confirmLabel={t('common.delete', 'Delete')}
        onConfirm={() => {
          if (deleting !== null) {
            remove.mutate(deleting);
          }
        }}
        isBusy={remove.isPending}
      />
    </LibraryPage>
  );
}
