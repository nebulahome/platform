/**
 * Configuration › Dashboards: every dashboard in the house, who each is shown to, and the way
 * into laying each out.
 *
 * Only for whoever holds `dashboard:manage` - the route and the rail both check. A row is a
 * dashboard: its name and icon, how many cards it holds, the people it is shown to, and when it
 * last changed. **Edit layout** opens the editor, where the cards are placed; the spanner opens
 * the dialog for everything else - the name, the icon, who sees it, the file, and removing it.
 * What is saved here is what every person it is assigned to finds on their Dashboards page.
 */
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { DashboardAssignee, DashboardView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  EmptyState,
  IconButton,
  NoMatches,
  SearchField,
  SortHeader,
} from '@nebulahome/ui';

import { Avatar } from '@/components/avatar';
import { DASHBOARD_QUERY_KEYS, fetchAssignees, fetchManagedDashboards } from '@/dashboard/api';
import { allCards } from '@/dashboard/dashboard-layout';
import { collator } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import { DOCS_LINKS } from '@/lib/docs-links';
import { relativeTime } from '@/lib/format-time';
import { isWaiting } from '@/lib/is-waiting';
import { matchesQuery } from '@/lib/search-text';
import { signalled } from '@/lib/signalled';
import { nonDefault, useListState, type ListCodec } from '@/lib/use-list-state';
import { usePaging, type SortDirection } from '@/lib/use-paging';
import { DashboardDialog, type DashboardDialogTarget } from '@/routes/dashboard/dashboard-dialog';
import { DASHBOARDS_CONFIGURATION_PATH } from '@/routes/dashboard/dashboard-page';
import { useDashboardData } from '@/routes/dashboard/use-dashboard-data';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { LibraryPage } from '@/routes/library/library-page';

/** The column widths, shared by the header and every row so they line up. */
const COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 ' +
  'md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_104px_auto]';

/** The columns the table sorts by; the first is the order it opens in. */
const SORTS = ['name', 'people', 'changed'] as const;

/** One column the table sorts by. */
type DashboardSort = (typeof SORTS)[number];

/**
 * Puts dashboards in the order of a column; ties go by name.
 *
 * Ascending is what the first click gives: Shown to the fewest people first, by how many the row
 * counts, with the ones shown to nobody last whichever way it sorts; Changed the most recent first.
 *
 * @param dashboards - The dashboards.
 * @param sort - The column.
 * @param direction - Which way.
 * @param people - Everybody a dashboard can be shown to, by id: the row counts only them.
 * @returns A sorted copy.
 */
export function sortDashboards(
  dashboards: readonly DashboardView[],
  sort: DashboardSort,
  direction: SortDirection,
  people: ReadonlyMap<string, DashboardAssignee>,
): DashboardView[] {
  const names = collator();
  const sign = direction === 'asc' ? 1 : -1;

  /**
   * How many people the row shows a dashboard to.
   *
   * @param dashboard - The dashboard.
   * @returns The count.
   */
  const shownTo = (dashboard: DashboardView): number =>
    dashboard.userIds.filter((id) => people.has(id)).length;

  return [...dashboards].sort((left, right) => {
    const byName = names.compare(left.name, right.name);

    switch (sort) {
      case 'name':
        return sign * byName;
      case 'people':
        return (
          Number(shownTo(left) === 0) - Number(shownTo(right) === 0) ||
          sign * (shownTo(left) - shownTo(right)) ||
          byName
        );
      case 'changed':
        return sign * (right.updatedAt.getTime() - left.updatedAt.getTime()) || byName;
    }
  });
}

/** How many faces a row shows before it counts the rest. */
const FACES_SHOWN = 4;

/** How the page's search lives in the address. */
const SEARCH_CODEC: ListCodec<string> = {
  keys: ['q'],

  /**
   * Reads the search.
   *
   * @param params - The query.
   * @returns What was typed.
   */
  read: (params) => params.get('q') ?? '',

  /**
   * Writes the search, when there is one.
   *
   * @param search - What was typed.
   * @returns The query entries.
   */
  write: (search) => nonDefault({ q: [search, ''] }),
};

/**
 * The editor's address for a dashboard.
 *
 * @param dashboardId - Which one.
 * @returns The path.
 */
export function dashboardEditorPath(dashboardId: string): string {
  return `${DASHBOARDS_CONFIGURATION_PATH}/${dashboardId}/edit`;
}

/** What the faces in a row need. */
type AssigneeFacesProps = {
  readonly userIds: readonly string[];
  readonly people: ReadonlyMap<string, DashboardAssignee>;
};

/**
 * The people a dashboard is shown to, as a row of faces with their names on hover.
 *
 * @param props - See {@link AssigneeFacesProps}.
 * @returns The faces, or a word for nobody.
 */
function AssigneeFaces(props: AssigneeFacesProps) {
  const { t } = useTranslation();

  const { userIds, people } = props;
  const named = userIds.flatMap((id) => {
    const person = people.get(id);

    return person === undefined ? [] : [person];
  });

  if (named.length === 0) {
    return (
      <span className="text-caption text-foreground-subtle">
        {t('dashboard.dashboardsManage.nobody', 'Nobody')}
      </span>
    );
  }

  const shown = named.slice(0, FACES_SHOWN);

  return (
    <span
      className="flex items-center gap-2"
      title={named.map((person) => person.displayName).join(', ')}
    >
      <span className="flex -space-x-2">
        {shown.map((person) => (
          <Avatar
            key={person.id}
            displayName={person.displayName}
            avatarUrl={person.avatarUrl}
            className="ring-2 ring-surface"
          />
        ))}
      </span>
      <span className="truncate text-caption text-foreground-muted">
        {named.length === 1
          ? (named[0]?.displayName ?? '')
          : t('dashboard.dashboardsManage.countPeople', '{{count}} people', {
              count: named.length,
            })}
      </span>
    </span>
  );
}

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function DashboardsManagePage() {
  const { t } = useTranslation();

  const navigate = useNavigate();
  const [search, setSearch] = useListState(SEARCH_CODEC);
  const [dialog, setDialog] = useState<DashboardDialogTarget | null>(null);

  const dashboards = useQuery({
    queryKey: DASHBOARD_QUERY_KEYS.managed,
    queryFn: signalled(fetchManagedDashboards),
  });

  const assignees = useQuery({
    queryKey: DASHBOARD_QUERY_KEYS.assignees,
    queryFn: signalled(fetchAssignees),
  });

  // What this house has, for the preview of a file about to be imported.
  const house = useDashboardData(undefined);
  const all = dashboards.data ?? [];
  const people = new Map((assignees.data ?? []).map((person) => [person.id, person]));
  const icons = useCatalogueIcons(all.map((dashboard) => dashboard.icon));
  const shown = all.filter((dashboard) =>
    matchesQuery(
      [dashboard.name, ...dashboard.userIds.map((id) => people.get(id)?.displayName ?? null)],
      search,
    ),
  );
  // Sorted, not paged: a house has a handful of dashboards, and the table has no foot.
  const paging = usePaging('dashboards', SORTS, shown.length);
  const rows = sortDashboards(shown, paging.sort, paging.direction, people);

  /**
   * A heading that sorts the table, in its header cell.
   *
   * @param column - The column it sorts by.
   * @param label - The heading.
   * @param className - The cell's classes: when it shows.
   * @returns The cell.
   */
  const sortCell = (column: DashboardSort, label: string, className?: string): ReactNode => {
    return <SortHeader paging={paging} column={column} label={label} className={className} />;
  };

  /**
   * Opens a dashboard's dialog.
   *
   * @param dashboard - Which one.
   */
  const configure = (dashboard: DashboardView): void => {
    setDialog({ mode: 'edit', dashboard });
  };

  const newButton = (
    <Button
      onClick={() => {
        setDialog({ mode: 'create' });
      }}
    >
      <AppIcon id="plus" size={15} />
      {t('dashboard.dashboardsManage.newDashboard', 'New dashboard')}
    </Button>
  );

  return (
    <>
      <LibraryPage
        title={t('dashboard.dashboardsManage.dashboards', 'Dashboards')}
        counted={(count) =>
          translate('dashboard.count', {
            count,
            defaultValue_one: '{{count}} dashboard',
            defaultValue_other: '{{count}} dashboards',
          })
        }
        count={dashboards.isPending ? undefined : all.length}
        shownCount={shown.length}
        tools={
          all.length === 0 ? undefined : (
            <SearchField
              placeholder={t(
                'dashboard.dashboardsManage.searchDashboardsPeople',
                'Search dashboards, people…',
              )}
              value={search}
              // On a phone the pill takes what the page's margins leave.
              className="w-[min(24rem,calc(100vw-12rem))] lg:w-96"
              action={
                <Button
                  size="compact"
                  className="shrink-0"
                  onClick={() => {
                    setDialog({ mode: 'create' });
                  }}
                >
                  <AppIcon id="plus" size={14} />
                  {/* A phone keeps the room for the search it sits in: the plus alone, named to a reader. */}
                  <span className="max-sm:sr-only">
                    {t('dashboard.dashboardsManage.newDashboard', 'New dashboard')}
                  </span>
                </Button>
              }
              onChange={setSearch}
            />
          )
        }
        // With nothing to search, New dashboard stands alone.
        action={all.length === 0 ? newButton : undefined}
        isPending={dashboards.isPending || isWaiting(assignees)}
        error={dashboards.error}
        isEmpty={all.length === 0}
        empty={
          <EmptyState
            icon={<AppIcon id="layout-grid" size={32} />}
            title={t(
              'dashboard.dashboardsManage.createYourFirstDashboard',
              'Create your first dashboard',
            )}
            description={t(
              'dashboard.dashboardsManage.noDashboardYetMake',
              'A dashboard is a page of cards for what you want close at hand. Make one, lay out its cards and choose who sees it on their Dashboards page.',
            )}
            action={newButton}
            learnMoreHref={DOCS_LINKS.dashboards}
          />
        }
      >
        <Card radius="panel" className="overflow-hidden">
          <div
            role="row"
            className={`${COLUMNS} border-b border-border px-4 py-2.5 font-mono text-label text-foreground-subtle uppercase`}
          >
            {sortCell('name', t('dashboard.dashboardsManage.dashboard', 'Dashboard'))}
            {sortCell(
              'people',
              t('dashboard.dashboardsManage.shownTo', 'Shown to'),
              'hidden md:block',
            )}
            {sortCell(
              'changed',
              t('dashboard.dashboardsManage.changed', 'Changed'),
              'hidden md:block',
            )}
            <span />
          </div>

          {shown.length === 0 ? (
            <div className="p-4">
              <NoMatches
                query={search}
                onClear={() => {
                  setSearch('');
                }}
              />
            </div>
          ) : (
            <ul>
              {rows.map((dashboard) => {
                const cards = allCards(dashboard.layout).length;

                return (
                  <li
                    key={dashboard.id}
                    className={`${COLUMNS} border-b border-border px-4 py-3 last:border-b-0`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <DeviceIcon
                        icon={icons.get(dashboard.icon ?? '')}
                        className="text-foreground-muted"
                      />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate text-title font-medium text-foreground">
                          {dashboard.name}
                        </span>
                        <span className="text-caption text-foreground-subtle tabular">
                          {t('dashboard.cards.count', {
                            count: cards,
                            defaultValue_one: '{{count}} card',
                            defaultValue_other: '{{count}} cards',
                          })}
                        </span>
                      </span>
                    </span>

                    <span className="hidden min-w-0 md:block">
                      <AssigneeFaces userIds={dashboard.userIds} people={people} />
                    </span>

                    <span className="hidden text-ui text-foreground-subtle tabular md:block">
                      {relativeTime(dashboard.updatedAt)}
                    </span>

                    <span className="flex items-center justify-end gap-1.5">
                      <Button
                        variant="ghost"
                        size="compact"
                        aria-label={t(
                          'dashboard.dashboardsManage.editTheLayoutOf',
                          'Edit the layout of {{name}}',
                          { name: dashboard.name },
                        )}
                        data-opens={dashboardEditorPath(dashboard.id)}
                        onClick={() => {
                          void navigate(dashboardEditorPath(dashboard.id));
                        }}
                      >
                        <AppIcon id="pencil" size={14} />
                        <span className="hidden sm:inline">
                          {t('dashboard.dashboardsManage.editLayout', 'Edit layout')}
                        </span>
                      </Button>
                      <IconButton
                        variant="bare"
                        size="small"
                        label={t('dashboard.dashboardsManage.configureName', 'Configure {{name}}', {
                          name: dashboard.name,
                        })}
                        onClick={() => {
                          configure(dashboard);
                        }}
                      >
                        <AppIcon id="wrench" size={16} />
                      </IconButton>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </LibraryPage>

      <DashboardDialog
        key={dialog === null ? 'shut' : dialog.mode === 'edit' ? dialog.dashboard.id : 'new'}
        target={dialog}
        onClose={() => {
          setDialog(null);
        }}
        hasEntity={(entityId) => house.entityById.has(entityId)}
        hasScene={(sceneId) => house.sceneById.has(sceneId)}
        hasArea={(areaKey) => house.house.areas.has(areaKey)}
        hasTag={(tagKey) => house.house.tagKeys.has(tagKey)}
        onSaved={(saved) => {
          const isNew = dialog?.mode === 'create';

          setDialog(null);

          // A dashboard just made is laid out next; one just renamed stays on the list.
          if (isNew && saved.layout.cards.length === 0) {
            void navigate(dashboardEditorPath(saved.id));
          }
        }}
        onDeleted={() => {
          setDialog(null);
        }}
      />
    </>
  );
}
