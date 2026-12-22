/**
 * The dashboards: the pages of cards assigned to the person signed in, one open at a time.
 *
 * `/dashboards` opens the one last looked at in this browser, or the first; `/dashboards/:id`
 * shows that one. The page only shows: dashboards are made, laid out and assigned under
 * Configuration › Dashboards by whoever manages them, and a layout saved there is what everyone
 * it is assigned to sees the next time this page reads. Someone who manages dashboards finds a
 * button here that leads there.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router';

import type { DashboardView } from '@nebulahome/contracts';
import { AppIcon, Button, EmptyState } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { DASHBOARD_QUERY_KEYS, fetchDashboards } from '@/dashboard/api';
import { DOCS_LINKS } from '@/lib/docs-links';
import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { DashboardDialog } from '@/routes/dashboard/dashboard-dialog';
import { useDashboardDraft } from '@/routes/dashboard/dashboard-draft';
import { DashboardGrid } from '@/routes/dashboard/dashboard-grid';
import { DashboardTabs } from '@/routes/dashboard/dashboard-tabs';
import { useDashboardData, type DashboardData } from '@/routes/dashboard/use-dashboard-data';

/** Where this browser remembers the dashboard last looked at. */
const LAST_DASHBOARD_KEY = 'nebula.dashboard';

/** Where dashboards are made and laid out. */
export const DASHBOARDS_CONFIGURATION_PATH = '/configuration/dashboards';

/**
 * Reads the dashboard last looked at in this browser.
 *
 * @returns Its id, or null.
 */
function lastDashboard(): string | null {
  try {
    return localStorage.getItem(LAST_DASHBOARD_KEY);
  } catch {
    return null;
  }
}

/**
 * Remembers the dashboard looked at, for the next visit to `/dashboards`.
 *
 * @param dashboardId - Its id.
 */
function rememberDashboard(dashboardId: string): void {
  try {
    localStorage.setItem(LAST_DASHBOARD_KEY, dashboardId);
  } catch {
    // A browser that keeps nothing opens the first dashboard next time, which is fine.
  }
}

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function DashboardPage() {
  const { t } = useTranslation();

  const { dashboardId } = useParams();
  const navigate = useNavigate();
  const canManage = useSession((state) => state.can('dashboard:manage'));

  const dashboards = useQuery({
    queryKey: DASHBOARD_QUERY_KEYS.dashboards,
    queryFn: signalled(fetchDashboards),
  });

  const list = dashboards.data ?? [];
  const current = list.find((dashboard) => dashboard.id === dashboardId);
  // Read beside the dashboards rather than once one is open: the cards' entities, devices, rooms,
  // tags and scenes do not wait for the list of dashboards to come back first.
  const read = useDashboardData(current?.layout);
  const data = useMemo(
    (): DashboardData =>
      canManage && current !== undefined
        ? {
            ...read,

            /**
             * Opens the editor with one card's settings open: an edit already under way on this
             * dashboard is kept, anything else begun afresh.
             *
             * @param cardId - The card.
             */
            editCard: (cardId) => {
              const draft = useDashboardDraft.getState();

              if (draft.dashboardId !== current.id || draft.layout === null) {
                draft.begin(current.id, current.layout);
              }

              draft.select(cardId);
              void navigate(`${DASHBOARDS_CONFIGURATION_PATH}/${current.id}/edit`);
            },
          }
        : read,
    [read, canManage, current, navigate],
  );
  const managePath =
    current === undefined
      ? DASHBOARDS_CONFIGURATION_PATH
      : `${DASHBOARDS_CONFIGURATION_PATH}/${current.id}/edit`;
  const manageLink = canManage ? (
    <Button
      variant="ghost"
      data-opens={managePath}
      onClick={() => {
        void navigate(managePath);
      }}
    >
      <AppIcon id="pencil" size={14} />
      {current === undefined
        ? t('dashboard.dashboard.manageDashboards', 'Manage dashboards')
        : t('dashboard.dashboard.editLayout', 'Edit layout')}
    </Button>
  ) : undefined;

  if (dashboards.isPending || dashboards.error !== null) {
    return (
      <Frame>
        <PageMessage>
          {dashboards.error === null
            ? t('dashboard.dashboard.reading', 'Reading…')
            : toMessage(dashboards.error)}
        </PageMessage>
      </Frame>
    );
  }

  if (dashboardId === undefined || current === undefined) {
    const remembered = lastDashboard();
    const next = list.find((dashboard) => dashboard.id === remembered) ?? list[0];

    if (next !== undefined) {
      return <Navigate to={`/dashboards/${next.id}`} replace />;
    }

    return (
      <Frame>
        <EmptyState
          icon={<AppIcon id="layout-grid" size={32} />}
          title={t(
            'dashboard.dashboard.noDashboardAssignedYet',
            'No dashboard is assigned to you yet',
          )}
          description={
            canManage
              ? t(
                  'dashboard.dashboard.noDashboardIsAssigned',
                  'A dashboard is a page of cards for what you want close at hand. Make one in Configuration and assign it to yourself.',
                )
              : t(
                  'dashboard.dashboard.noDashboardIsAssigned2',
                  'A dashboard is a page of cards for what you want close at hand. Whoever manages the dashboards of this house can assign you one.',
                )
          }
          action={canManage ? <AddDashboardButton house={data} /> : undefined}
          learnMoreHref={DOCS_LINKS.dashboards}
        />
      </Frame>
    );
  }

  return (
    <OpenDashboard
      key={current.id}
      dashboard={current}
      dashboards={list}
      data={data}
      tools={manageLink}
    />
  );
}

/**
 * The empty page's Add dashboard: the same dialog Dashboard setup opens for a new dashboard - a
 * name, an icon, who sees it, or a file to start from - and then, for a dashboard with nothing on
 * it yet, its editor; one started from a file opens as it is.
 *
 * @param props - What this house has, for the preview of a file about to be imported.
 * @param props.house - See {@link DashboardData}.
 * @returns The button, and the dialog it opens.
 */
function AddDashboardButton(props: { readonly house: DashboardData }) {
  const { t } = useTranslation();

  const { house } = props;
  const navigate = useNavigate();
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        <AppIcon id="plus" size={15} />
        {t('dashboard.dashboard.addDashboard', 'Add dashboard')}
      </Button>
      <DashboardDialog
        key={isOpen ? 'new' : 'shut'}
        target={isOpen ? { mode: 'create' } : null}
        onClose={() => {
          setOpen(false);
        }}
        hasEntity={(entityId) => house.entityById.has(entityId)}
        hasScene={(sceneId) => house.sceneById.has(sceneId)}
        hasArea={(areaKey) => house.house.areas.has(areaKey)}
        hasTag={(tagKey) => house.house.tagKeys.has(tagKey)}
        onSaved={(saved) => {
          setOpen(false);
          void navigate(
            saved.layout.cards.length === 0
              ? `${DASHBOARDS_CONFIGURATION_PATH}/${saved.id}/edit`
              : `/dashboards/${saved.id}`,
          );
        }}
        onDeleted={() => {
          setOpen(false);
        }}
      />
    </>
  );
}

/** What an open dashboard needs. */
type OpenDashboardProps = {
  readonly dashboard: DashboardView;
  readonly dashboards: readonly DashboardView[];

  /** What its cards read. */
  readonly data: DashboardData;

  /** What sits on the right of the top bar. */
  readonly tools: ReactNode;
};

/**
 * Renders one dashboard.
 *
 * @param props - See {@link OpenDashboardProps}.
 * @returns The page.
 */
function OpenDashboard(props: OpenDashboardProps) {
  const { t } = useTranslation();

  const { dashboard, dashboards, data, tools } = props;

  useEffect(() => {
    rememberDashboard(dashboard.id);
  }, [dashboard.id]);

  return (
    <Frame
      heading={
        <>
          <h1 className="sr-only">{dashboard.name}</h1>
          <DashboardTabs dashboards={dashboards} currentId={dashboard.id} />
        </>
      }
      tools={tools}
    >
      {dashboard.layout.cards.length === 0 ? (
        <PageMessage>
          {t('dashboard.dashboard.nothingOnNameYet', 'Nothing on {{name}} yet.', {
            name: dashboard.name,
          })}
        </PageMessage>
      ) : (
        <DashboardGrid layout={dashboard.layout} data={data} editor={null} />
      )}
    </Frame>
  );
}

/** What the frame needs. */
type FrameProps = {
  /** What sits on the left of the top bar. */
  readonly heading?: ReactNode;

  /** What sits on its right. */
  readonly tools?: ReactNode;

  readonly children: ReactNode;
};

/**
 * Renders the page's top bar and its scrolling body.
 *
 * @param props - See {@link FrameProps}.
 * @returns The frame.
 */
export function Frame(props: FrameProps) {
  const { t } = useTranslation();

  const { heading, tools, children } = props;

  return (
    <div className="flex min-h-0 min-w-0 grow flex-col">
      {/* The same gutter as the body below, so the right edges of both still line up. */}
      <header className="shrink-0 overflow-hidden px-8 pt-7">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-center gap-3">
            {heading ?? (
              <h1 className="text-display font-medium">
                {t('dashboard.dashboard.dashboards', 'Dashboards')}
              </h1>
            )}
          </div>
          {tools === undefined ? null : (
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">{tools}</div>
          )}
        </div>
      </header>
      {/* The scrollbar's room kept whether or not it is drawn: the grid is measured from this
          width, and a scrollbar appearing would narrow it and slide every card. */}
      <div className="page-scroll flex min-h-0 grow flex-col pt-5 pb-7">{children}</div>
    </div>
  );
}

/** What a message in place of the grid needs. */
type PageMessageProps = {
  readonly children: ReactNode;

  /** What the person can do about it. */
  readonly action?: ReactNode;
};

/**
 * Renders what the page says where the grid would be: still reading, nothing yet, or a failure.
 *
 * @param props - See {@link PageMessageProps}.
 * @returns The message.
 */
export function PageMessage(props: PageMessageProps) {
  const { children, action } = props;

  return (
    <div
      role="status"
      className="flex flex-col items-center gap-4 rounded-panel border border-dashed border-border-strong px-6 py-10 text-center"
    >
      <p className="mx-auto max-w-md text-ui text-foreground-muted">{children}</p>
      {action}
    </div>
  );
}
