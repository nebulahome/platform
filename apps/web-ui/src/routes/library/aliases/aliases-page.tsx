/**
 * The aliases: what needs a look first, then family by family - or by room, or all together - a
 * page at a time, each with what it says now, its device and its switch. A filter by status, type,
 * area and device; a search carrying New alias; Import and Export of a whole file.
 *
 * The editor is a child route of this page, which stays mounted under it: it grows out of a row
 * and closes back onto it.
 */
import { useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useNavigate, useOutlet } from 'react-router';

import {
  ALIAS_HEALTHS,
  ALIAS_TYPES,
  type AliasHealth,
  type AliasListItem,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  cn,
  EmptyState,
  Facet,
  NoMatches,
  OverflowMenu,
  SearchField,
  Segmented,
  SelectField,
  SortHeader,
  StatusFacet,
  TableFooter,
  type MenuItem,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { defineMessage, text, type Message } from '@/i18n/messages';
import { NO_AREA } from '@/lib/area-tree';
import { DOCS_LINKS } from '@/lib/docs-links';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';
import { useListState } from '@/lib/use-list-state';
import { usePaging } from '@/lib/use-paging';
import {
  ALIAS_GROUPINGS,
  ALIAS_LIST_CODEC,
  ALIAS_SORTS,
  aliasFacetCount,
  groupAliases,
  hasProblem,
  HEALTH_LABELS,
  matchesAliasList,
  NEED_A_LOOK,
  OPEN_ALIAS_LIST_FILTER,
  pageOfGroups,
  pageOfRow,
  sortAliasLines,
  typeLabel,
  unfoldedCount,
  type AliasDeviceKind,
  type AliasGrouping,
  type AliasLine,
} from '@/library/alias-model';
import { fetchAliases, fetchEntities, LIBRARY_QUERY_KEYS } from '@/library/api';
import { NO_READING, readingOf } from '@/library/entity-reading';
import { useLive } from '@/live/live-store';
import {
  DeleteAliasDialog,
  ImportAliasesDialog,
  RenameAliasDialog,
} from '@/routes/library/aliases/alias-dialogs';
import { NewAliasDialog } from '@/routes/library/aliases/alias-new-dialog';
import { ALIAS_COLUMNS, AliasRow } from '@/routes/library/aliases/alias-row';
import { sayCopied } from '@/routes/library/aliases/editor/flow/flow-view';
import { useAliasCommands } from '@/routes/library/aliases/use-alias-commands';
import type { EditorEntry, MorphRect } from '@/routes/library/automation-row';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { isMorphBox, useMorphHost } from '@/routes/library/editor/stage-morph';
import { facetChoices, FilterSheet } from '@/routes/library/filter-sheet';
import { LibraryPage } from '@/routes/library/library-page';
import { RoomFilter } from '@/routes/library/room-filter';
import { TablePanel } from '@/routes/library/table-panel';
import { useFlip } from '@/routes/library/use-flip';

/** How long the row the editor closed onto pulses. */
const FLASH_MS = 1100;

/** How long rows take to slide to their new places. */
const MOVE_MS = 420;

/** The dot of each status in its facet. */
const HEALTH_DOTS: Readonly<Record<AliasHealth, string>> = {
  ok: 'bg-success',
  failing: 'bg-danger',
  unavailable: 'bg-warning',
  off: 'bg-foreground-subtle',
};

/** The device facet's words. */
const DEVICE_LABELS: Readonly<Record<AliasDeviceKind, Message>> = {
  any: defineMessage('library.aliases.anyDevice', 'Any'),
  virtual: defineMessage('library.aliases.virtualDevices', 'Virtual'),
  existing: defineMessage('library.aliases.existingDevices', 'Existing'),
};

/** What the rows are gathered under, in words. */
const GROUPING_LABELS: Readonly<Record<AliasGrouping, Message>> = {
  family: defineMessage('aliasEditor.list.byKind', 'Kind'),
  room: defineMessage('aliasEditor.list.byRoom', 'Room'),
  none: defineMessage('aliasEditor.list.byNothing', 'Nothing'),
};

/** Which dialog is open, and about which alias. */
type OpenDialog =
  | { readonly at: 'none' | 'new' | 'import' }
  | { readonly at: 'rename' | 'delete'; readonly alias: AliasListItem };

/**
 * Renders the page.
 *
 * @param props - Whether it opens with New alias.
 * @param props.isCreating - Opened at `/aliases/new`.
 * @returns The page.
 */
export function AliasesPage(props: { readonly isCreating?: boolean }) {
  const { isCreating = false } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const isEditing = useOutlet() !== null;
  const readings = useLive((state) => state.readings);
  const canWrite = useSession((state) => state.can('alias:write'));
  const [filter, setFilter] = useListState(ALIAS_LIST_CODEC);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<OpenDialog>({ at: isCreating ? 'new' : 'none' });
  const [flashId, setFlashId] = useState<string | null>(null);
  const [handledReturn, setHandledReturn] = useState<string | undefined>(undefined);
  const commands = useAliasCommands();
  const list = useRef<HTMLUListElement>(null);

  const aliases = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.aliases,
    queryFn: signalled(fetchAliases),
  });
  const entities = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.entities,
    queryFn: signalled(fetchEntities),
  });
  const items = aliases.data ?? [];
  const icons = useCatalogueIcons(items.map((item) => item.icon));
  const entityById = new Map(
    (entities.data ?? []).map((entity) => [entity.entityId as string, entity]),
  );
  const lines = items.map((item): AliasLine => {
    const entity = entityById.get(item.entityId);
    const reading =
      entity === undefined ? NO_READING : readingOf(entity, readings[item.entityId]).text;

    return { item, value: item.health === 'ok' ? reading : text(HEALTH_LABELS[item.health]) };
  });
  const shown = lines.filter((line) => matchesAliasList(line.item, filter));
  const sorting = usePaging('aliases', ALIAS_SORTS, shown.length);
  const groups = groupAliases(
    sortAliasLines(shown, sorting.sort, sorting.direction),
    filter.grouping,
  );
  // The pages are cut from what is unfolded: a folded group takes no room on them.
  const paging = usePaging('aliases', ALIAS_SORTS, unfoldedCount(groups, folded));
  const paged = pageOfGroups(groups, folded, paging.page, paging.size);
  const needing = items.filter(hasProblem);
  const types = ALIAS_TYPES.filter((type) => items.some((item) => item.behavesAs === type.id));
  const areaCounts = items.reduce((counts, item) => {
    const key = item.area?.key ?? NO_AREA;

    return counts.set(key, (counts.get(key) ?? 0) + 1);
  }, new Map<string, number>());

  useFlip(list, MOVE_MS);

  // The editor grows out of a row of the list and closes back onto it: the list owns that, and
  // hands it to the editor through its outlet.
  const [listElement, setListElement] = useState<HTMLDivElement | null>(null);
  const morph = useMorphHost(listElement);

  // Back from the editor: the page that holds its row, its group unfolded, and a flash.
  const returnedFrom = (location.state as { readonly returnedFrom?: string } | null)?.returnedFrom;

  // Adjusted while rendering, so the row is there and flashes from its first frame on the list.
  if (returnedFrom !== undefined && aliases.data !== undefined && handledReturn !== returnedFrom) {
    setHandledReturn(returnedFrom);
    setFlashId(returnedFrom);
  }

  useEffect(() => {
    if (handledReturn === undefined) {
      return;
    }

    const place = pageOfRow(groups, folded, paging.size, (line) => line.item.id === handledReturn);

    // Once per return: the state is cleared, so a reload does not flash it again. Going to another
    // page clears it as well, and a second move would put the first page back.
    if (place !== null && place.page !== paging.page) {
      paging.setPage(place.page);
    } else {
      void navigate(location.pathname + location.search, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per return
  }, [handledReturn]);

  useEffect(() => {
    if (flashId === null) {
      return undefined;
    }

    listElement
      ?.querySelector(`[data-editor-row="${CSS.escape(flashId)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    const timer = setTimeout(() => {
      setFlashId(null);
    }, FLASH_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [flashId, listElement]);

  /**
   * Opens an alias, its editor growing out of its row.
   *
   * @param item - The alias.
   * @param morphFrom - The row's box.
   */
  const open = (item: AliasListItem, morphFrom: MorphRect): void => {
    // Its row is on its page and unfolded before the way back looks for it.
    const place = pageOfRow(groups, folded, paging.size, (line) => line.item.id === item.id);

    if (place !== null && folded.has(place.group)) {
      setFolded(new Set([...folded].filter((key) => key !== place.group)));
    }

    // Shown under the editor from this frame on: nothing blinks while it loads.
    if (isMorphBox(morphFrom)) {
      morph.setPhase('opening');
    }

    void navigate(
      { pathname: `/aliases/${item.id}`, search: location.search },
      { state: { morphFrom } satisfies EditorEntry },
    );
  };

  /** Puts any dialog away, leaving `/aliases/new` for the list. */
  const close = (): void => {
    setDialog({ at: 'none' });

    if (isCreating) {
      void navigate('/aliases', { replace: true });
    }
  };

  /** Opens New alias. */
  const openNew = (): void => {
    setDialog({ at: 'new' });
  };

  /**
   * A row's menu, and what its right button opens.
   *
   * @param item - The alias.
   * @returns The choices.
   */
  const menuOf = (item: AliasListItem): MenuItem[] => [
    {
      label: t('automationTree.menu.open', 'Open'),
      icon: 'panel-right',
      shortcut: '↵',
      /** Opens it. */
      onSelect: () => {
        const row = listElement?.querySelector(`[data-editor-row="${CSS.escape(item.id)}"]`);
        const box = row?.getBoundingClientRect();

        open(item, box ?? { left: 0, top: 0, width: 0, height: 0 });
      },
    },
    ...(canWrite
      ? [
          {
            label: t('library.aliases.rename', 'Rename'),
            icon: 'pencil' as const,
            /** Asks for its new name. */
            onSelect: () => {
              setDialog({ at: 'rename', alias: item });
            },
          },
          {
            label: item.isEnabled
              ? t('automationTree.panel.disable', 'Disable')
              : t('automationTree.panel.enable', 'Enable'),
            icon: item.isEnabled ? ('circle-slash' as const) : ('circle-check' as const),
            /** Disables it, or enables it again. */
            onSelect: () => {
              commands.setEnabled(item.id, !item.isEnabled);
            },
          },
        ]
      : []),
    {
      label: t('aliasEditor.menu.copyId', 'Copy ID'),
      icon: 'copy',
      /** Copies its address. */
      onSelect: () => {
        sayCopied(item.entityId, t);
      },
    },
    ...(canWrite
      ? [
          {
            label: t('automationTree.menu.duplicate', 'Duplicate'),
            icon: 'copy-plus' as const,
            /** Copies it. */
            onSelect: () => {
              commands.duplicate(item);
            },
          },
        ]
      : []),
    {
      label: t('automationTree.menu.export', 'Export'),
      icon: 'download',
      /** Saves it in a file. */
      onSelect: () => {
        commands.exportFile([item]);
      },
    },
    ...(canWrite
      ? [
          {
            label: t('common.delete', 'Delete'),
            icon: 'trash-2' as const,
            tone: 'danger' as const,
            /** Asks before deleting it. */
            onSelect: () => {
              setDialog({ at: 'delete', alias: item });
            },
          },
        ]
      : []),
  ];

  /**
   * Ticks or unticks one status.
   *
   * @param health - The status.
   * @param isChecked - Whether it is now ticked.
   */
  const toggleHealth = (health: AliasHealth, isChecked: boolean): void => {
    setFilter({
      ...filter,
      statuses: isChecked
        ? ALIAS_HEALTHS.filter((each) => each === health || filter.statuses.includes(each))
        : filter.statuses.filter((each) => each !== health),
    });
  };
  const newButton = canWrite ? (
    <Button size="compact" className="shrink-0" onClick={openNew}>
      <AppIcon id="plus" size={14} />
      {/* A phone keeps the room for the search it sits in: the plus alone, named to a reader. */}
      <span className="max-sm:sr-only">{t('library.aliases.newAlias', 'New alias')}</span>
    </Button>
  ) : undefined;
  const importing: MenuItem = {
    label: t('library.aliases.importFileMenu', 'Import a file…'),
    icon: 'upload',
    /** Opens Import. */
    onSelect: () => {
      setDialog({ at: 'import' });
    },
  };

  return (
    <>
      {/* Hidden, so out of the focus order, while the editor is open over it and still. */}
      <div
        ref={setListElement}
        className={cn(
          'flex min-w-0 grow',
          isEditing && morph.phase === 'idle' ? 'invisible' : undefined,
        )}
      >
        <LibraryPage
          title={t('library.aliases.aliases', 'Aliases')}
          counted={(count) =>
            t('library.aliases.count', {
              count,
              defaultValue_one: '{{count}} alias',
              defaultValue_other: '{{count}} aliases',
            })
          }
          count={aliases.isPending ? undefined : items.length}
          shownCount={shown.length}
          summary={
            needing.length === 0
              ? []
              : [
                  t('aliasEditor.list.needCount', {
                    count: needing.length,
                    defaultValue_one: '{{count}} needs a look',
                    defaultValue_other: '{{count}} need a look',
                  }),
                ]
          }
          tools={
            items.length === 0 ? undefined : (
              <>
                <FilterSheet
                  label={t('library.aliases.narrow', 'Narrow the aliases')}
                  count={aliasFacetCount(filter)}
                  onClear={() => {
                    setFilter({
                      ...OPEN_ALIAS_LIST_FILTER,
                      search: filter.search,
                      grouping: filter.grouping,
                    });
                  }}
                >
                  <Facet title={t('aliasEditor.list.groupBy', 'Group by')}>
                    <Segmented
                      label={t('aliasEditor.list.groupBy', 'Group by')}
                      size="compact"
                      isFilled
                      options={ALIAS_GROUPINGS.map((value) => ({
                        value,
                        label: text(GROUPING_LABELS[value]),
                      }))}
                      value={filter.grouping}
                      onChange={(grouping) => {
                        setFolded(new Set());
                        setFilter({ ...filter, grouping });
                      }}
                    />
                  </Facet>
                  <StatusFacet
                    choices={ALIAS_HEALTHS.map((health) => ({
                      value: health,
                      label: text(HEALTH_LABELS[health]),
                      dot: HEALTH_DOTS[health],
                      count: items.filter((item) => item.health === health).length,
                    }))}
                    chosen={filter.statuses}
                    onToggle={toggleHealth}
                  />
                  {types.length < 2 ? null : (
                    <Facet title={t('library.aliases.type', 'Type')}>
                      <SelectField
                        label={t('library.aliases.type', 'Type')}
                        isLabelHidden
                        size="compact"
                        options={facetChoices(
                          types.map((type) => ({ value: type.id, label: typeLabel(type) })),
                          filter.type,
                          t('library.aliases.anyType', 'Any type'),
                          true,
                        )}
                        value={filter.type}
                        onChange={(type) => {
                          setFilter({ ...filter, type });
                        }}
                      />
                    </Facet>
                  )}
                  {/* Two areas in use, none counting as one, make it a choice. */}
                  {areaCounts.size < 2 && filter.areas.length === 0 ? null : (
                    <Facet title={t('library.aliases.area', 'Area')}>
                      <RoomFilter
                        label={t('library.aliases.area', 'Area')}
                        values={filter.areas}
                        onChange={(areas) => {
                          setFilter({ ...filter, areas });
                        }}
                        counts={areaCounts}
                        countWord={(count) =>
                          t('library.aliases.aliasCount', {
                            count,
                            defaultValue_one: '{{count}} alias',
                            defaultValue_other: '{{count}} aliases',
                          })
                        }
                        canPickHouse
                        canPickFloors
                      />
                    </Facet>
                  )}
                  <Facet title={t('library.aliases.device', 'Device')}>
                    <Segmented
                      label={t('library.aliases.device', 'Device')}
                      size="compact"
                      isFilled
                      options={(['any', 'virtual', 'existing'] as const).map((value) => ({
                        value,
                        label: text(DEVICE_LABELS[value]),
                      }))}
                      value={filter.device}
                      onChange={(device) => {
                        setFilter({ ...filter, device });
                      }}
                    />
                  </Facet>
                </FilterSheet>
                <SearchField
                  placeholder={t('library.aliases.search', 'Search')}
                  value={filter.search}
                  // On a phone the pill takes what the page's margins, the Filter and the menu leave.
                  className={
                    newButton === undefined ? '' : 'w-[min(24rem,calc(100vw-14rem))] lg:w-96'
                  }
                  action={newButton}
                  onChange={(search) => {
                    setFilter({ ...filter, search });
                  }}
                />
              </>
            )
          }
          action={
            <span className="flex items-center gap-2">
              {/* With no list there is no search to carry New alias: it stands alone. */}
              {items.length === 0 ? newButton : null}
              <OverflowMenu
                label={t('library.aliases.importExport', 'Import and export')}
                items={[
                  ...(canWrite ? [importing] : []),
                  {
                    label: t('library.aliases.exportAll', 'Export all as one file'),
                    icon: 'download',
                    disabled: items.length === 0,
                    /** Saves them all. */
                    onSelect: () => {
                      commands.exportFile([]);
                    },
                  },
                ]}
              />
            </span>
          }
          // A row says what its alias is now: without the entities it would say it has no value.
          isPending={aliases.isPending || isWaiting(entities)}
          error={aliases.error}
          isEmpty={items.length === 0}
          empty={
            <EmptyState
              icon={<AppIcon id="sigma" size={32} />}
              title={t('aliasEditor.list.empty', 'No aliases yet')}
              description={t(
                'aliasEditor.list.emptyNote',
                'An alias is an entity you make yourself: five lamps as one light, the average of some sensors, a value you want to remember.',
              )}
              action={
                canWrite ? (
                  <span className="flex items-center gap-2">
                    <Button onClick={openNew}>
                      <AppIcon id="plus" size={15} />
                      {t('library.aliases.newAlias', 'New alias')}
                    </Button>
                    <Button variant="ghost" onClick={importing.onSelect}>
                      <AppIcon id="upload" size={15} />
                      {t('library.aliases.importFile', 'Import a file')}
                    </Button>
                  </span>
                ) : undefined
              }
              learnMoreHref={DOCS_LINKS.aliases}
            />
          }
        >
          <TablePanel
            columns={ALIAS_COLUMNS}
            head={
              <>
                <SortHeader
                  paging={paging}
                  column="name"
                  label={t('library.aliases.name', 'Name')}
                />
                <SortHeader
                  paging={paging}
                  column="now"
                  label={t('library.aliases.now', 'Now')}
                  className="hidden md:flex"
                />
                <SortHeader
                  paging={paging}
                  column="device"
                  label={t('library.aliases.device', 'Device')}
                  className="hidden md:flex"
                />
                <SortHeader
                  paging={paging}
                  column="enabled"
                  label={t('library.aliases.enabled', 'Enabled')}
                />
                <span />
              </>
            }
            noMatches={
              shown.length === 0 ? (
                <NoMatches
                  query={filter.search}
                  onClear={() => {
                    setFilter({ ...OPEN_ALIAS_LIST_FILTER, grouping: filter.grouping });
                  }}
                />
              ) : undefined
            }
            footer={
              <TableFooter
                page={paging.page}
                size={paging.size}
                total={paging.total}
                onPage={paging.setPage}
                onSize={paging.setSize}
              />
            }
          >
            <ul ref={list}>
              {paged.map((group) => (
                <li key={group.key}>
                  {group.key === '' ? null : (
                    <button
                      type="button"
                      aria-expanded={!folded.has(group.key)}
                      data-flip={`group:${group.key}`}
                      className="flex h-10 w-full items-center gap-2.5 border-t border-border bg-canvas/40 px-5 text-left transition-colors hover:bg-surface-raised/55 focus-visible:shadow-focus focus-visible:outline-none"
                      onClick={() => {
                        const next = new Set(folded);

                        if (!next.delete(group.key)) {
                          next.add(group.key);
                        }

                        setFolded(next);
                      }}
                    >
                      <AppIcon
                        id={group.icon}
                        size={15}
                        className={
                          group.key === NEED_A_LOOK ? 'text-warning' : 'text-foreground-subtle'
                        }
                      />
                      <span className="text-ui-sm font-medium text-foreground">{group.label}</span>
                      <span className="text-caption text-foreground-subtle">
                        {group.isContinued
                          ? t('aliasEditor.list.continued', '{{count}} · continued', {
                              count: group.lines.length,
                            })
                          : group.lines.length}
                      </span>
                      <AppIcon
                        id="chevron-down"
                        size={15}
                        className={cn(
                          'ml-auto text-foreground-subtle transition-transform duration-200',
                          folded.has(group.key) && '-rotate-90',
                        )}
                      />
                    </button>
                  )}
                  <ul>
                    {group.shown.map((line) => (
                      <AliasRow
                        key={line.item.id}
                        line={line}
                        icon={line.item.icon === null ? undefined : icons.get(line.item.icon)}
                        canWrite={canWrite}
                        isBusy={commands.busyId === line.item.id}
                        isFlashing={flashId === line.item.id}
                        menu={menuOf(line.item)}
                        onOpen={(from) => {
                          open(line.item, from);
                        }}
                        onToggle={(isEnabled) => {
                          commands.setEnabled(line.item.id, isEnabled);
                        }}
                      />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </TablePanel>
        </LibraryPage>
      </div>
      <NewAliasDialog
        isOpen={dialog.at === 'new'}
        onClose={close}
        onImport={() => {
          setDialog({ at: 'import' });
        }}
      />
      <ImportAliasesDialog isOpen={dialog.at === 'import'} onClose={close} />
      <RenameAliasDialog
        key={dialog.at === 'rename' ? dialog.alias.id : 'rename'}
        alias={dialog.at === 'rename' ? dialog.alias : null}
        onClose={close}
      />
      <DeleteAliasDialog alias={dialog.at === 'delete' ? dialog.alias : null} onClose={close} />
      <Suspense fallback={null}>
        <Outlet context={morph} />
      </Suspense>
    </>
  );
}
