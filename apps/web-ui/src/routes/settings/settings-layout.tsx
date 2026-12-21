/**
 * The settings frame: the tree on the left, the page on the right.
 *
 * The left column (232px) is the title, the settings search and the tree from `settings-tree.ts`:
 * Personal pages as links, Server groups that open in place - the group of the current page open,
 * the others shut until pressed. The right column (at most 860px) is the page, which draws its
 * own breadcrumb and header through `SettingsPage`. The tree stays on the left; the page is
 * centred in the room beside it rather than stretched, so a row's control stays near its label.
 * On a narrow window the two columns wrap, the tree above the page.
 *
 * The scrolling container keeps the scrollbar's gutter whether or not a page scrolls: the page is
 * centred, and a scrollbar coming and going between a short page and a long one moved it sideways.
 *
 * The scrolling container is `relative`, and that is load-bearing rather than decorative. A
 * visually hidden label - Tailwind's `sr-only` - is `position: absolute`, and an absolutely
 * positioned element is only clipped by an ancestor's `overflow` when that ancestor is also its
 * containing block. Without a positioned one, its containing block is the whole document: it
 * escapes this column, lands wherever its static position would have been, and stretches the
 * page with a second scrollbar nothing appears to own.
 */
import { QueryClientContext } from '@tanstack/react-query';
import { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet, useLocation } from 'react-router';

import { AppIcon, cn, Collapse, CountTag, GroupLabel } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { text } from '@/i18n/messages';
import { SettingsSearch } from '@/routes/settings/settings-search';
import { reachableTree, settingsPageAt, type SettingsGroup } from '@/routes/settings/settings-tree';
import { usePendingCount } from '@/settings/use-pending-count';

/** Badge displayed beside a settings navigation link. */
export type SettingsNavBadge = {
  /** Positive count shown inside a {@link CountTag}. */
  readonly count?: number;

  /** Colour tone for the count or indicator dot. */
  readonly tone?: 'accent' | 'warning' | 'danger';

  /** Draws a compact attention indicator dot (with `!` when `tone` is `danger`). */
  readonly isDot?: boolean;
};

/** Props accepted by {@link SettingsLayout}. */
export type SettingsLayoutProps = {
  /** Optional per-path badges keyed by settings route path. */
  readonly badges?: Readonly<Record<string, SettingsNavBadge>>;
};

/** Dot colour classes for {@link SettingsNavBadge.isDot}. */
const DOT_CLASSES: Readonly<Record<'accent' | 'warning' | 'danger', string>> = {
  accent: 'bg-primary text-primary-foreground',
  warning: 'bg-warning text-canvas',
  danger: 'bg-danger text-canvas',
};

/**
 * Renders an optional count tag or indicator dot on a settings link.
 *
 * @param props - The badge descriptor.
 * @param props.badge - Count or dot configuration.
 * @returns The badge node, or null when nothing needs displaying.
 */
function NavBadge(props: { readonly badge: SettingsNavBadge | undefined }) {
  const { t } = useTranslation();
  const { badge } = props;

  if (badge === undefined) {
    return null;
  }

  const tone = badge.tone ?? 'accent';

  if (badge.count !== undefined && badge.count > 0) {
    return <CountTag tone={tone}>{badge.count}</CountTag>;
  }

  if (badge.isDot === true) {
    return (
      <span
        className={cn(
          'flex shrink-0 items-center justify-center rounded-pill font-mono font-semibold',
          tone === 'danger' ? 'size-4 text-micro leading-none' : 'size-2',
          DOT_CLASSES[tone],
        )}
      >
        {tone === 'danger' ? <span aria-hidden="true">!</span> : null}
        <span className="sr-only">{t('settings.nav.attention', 'Needs attention')}</span>
      </span>
    );
  }

  return null;
}

/** What one scope of the tree needs. */
type ScopeProps = {
  /** The heading: Personal, Server. */
  readonly title: string;

  /** Its entries. */
  readonly groups: readonly SettingsGroup[];

  /** The group the current page is in. */
  readonly activeId: string | undefined;

  /** The group opened or shut by hand on this page, overriding the default. */
  readonly toggled: { readonly id: string; readonly isOpen: boolean } | undefined;

  /** Optional per-path badges keyed by settings route path. */
  readonly badges: Readonly<Record<string, SettingsNavBadge>> | undefined;

  /** Called when a group's button is pressed. */
  readonly onToggle: (id: string, isOpen: boolean) => void;
};

/**
 * One scope of the tree: its heading with a hairline, then its entries.
 *
 * @param props - See {@link ScopeProps}.
 * @returns The scope, or nothing when every entry in it is out of reach.
 */
function Scope(props: ScopeProps) {
  const { title, groups, activeId, toggled, badges, onToggle } = props;

  if (groups.length === 0) {
    return null;
  }

  return (
    <>
      <div className="flex items-center gap-2.5 px-2.5 pb-2 [&:not(:first-child)]:pt-4.5">
        <GroupLabel className="whitespace-nowrap">{title}</GroupLabel>
        <span aria-hidden="true" className="h-px grow bg-border" />
      </div>

      {groups.map((group) => {
        if (group.isLeaf) {
          const page = group.pages[0];

          return page === undefined ? null : (
            <NavLink
              key={group.id}
              to={page.path}
              className={({ isActive }) =>
                cn(
                  'group flex h-10 items-center gap-2.5 rounded-field px-2.5 text-ui transition-colors duration-150',
                  isActive
                    ? 'bg-surface-raised font-medium text-foreground'
                    : 'text-foreground-muted hover:bg-surface-raised/60 hover:text-foreground',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <AppIcon
                    id={group.icon}
                    size={18}
                    className={cn(
                      'transition-colors',
                      isActive
                        ? 'text-primary'
                        : 'text-foreground-subtle group-hover:text-foreground-muted',
                    )}
                  />
                  <span className="grow truncate">{text(group.label)}</span>
                  <NavBadge badge={badges?.[page.path]} />
                </>
              )}
            </NavLink>
          );
        }

        const isActive = group.id === activeId;
        const isOpen = toggled?.id === group.id ? toggled.isOpen : isActive;

        return (
          <div key={group.id} className="flex flex-col">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => {
                onToggle(group.id, !isOpen);
              }}
              className={cn(
                'group flex h-10 w-full items-center gap-2.5 rounded-field px-2.5 text-left text-ui transition-colors duration-150',
                isActive
                  ? 'font-medium text-foreground'
                  : 'text-foreground-muted hover:bg-surface-raised/60 hover:text-foreground',
              )}
            >
              <AppIcon
                id={group.icon}
                size={18}
                className={cn(
                  'transition-colors',
                  isActive
                    ? 'text-primary'
                    : 'text-foreground-subtle group-hover:text-foreground-muted',
                )}
              />
              <span className="grow">{text(group.label)}</span>
              <AppIcon
                id="chevron-right"
                size={14}
                className={cn(
                  'text-foreground-subtle transition-transform duration-200',
                  isOpen && 'rotate-90',
                )}
              />
            </button>

            {/* Drawn while shut too, as it always was: a few links, and the tree's tests read them. */}
            <Collapse
              isOpen={isOpen}
              isAlwaysRendered
              className="mt-0.5 mb-1.5 ml-4.5 flex flex-col gap-0.5 border-l border-border-strong pl-3"
            >
              {group.pages.map((page) => (
                <NavLink
                  key={page.path}
                  to={page.path}
                  className={({ isActive: isHere }) =>
                    cn(
                      'flex h-8.5 items-center gap-2 rounded-chip px-2.5 text-ui transition-colors duration-150',
                      isHere
                        ? 'bg-surface-raised font-medium text-foreground'
                        : 'text-foreground-muted hover:bg-surface-raised/60 hover:text-foreground',
                    )
                  }
                >
                  <span className="grow truncate">{text(page.navLabel ?? page.label)}</span>
                  <NavBadge badge={badges?.[page.path]} />
                </NavLink>
              ))}
            </Collapse>
          </div>
        );
      })}
    </>
  );
}

/**
 * Renders the settings frame shell using resolved navigation badges.
 *
 * @param props - Badge map to show alongside navigation links.
 * @param props.badges - Optional badges keyed by route path.
 * @returns The settings layout frame.
 */
function SettingsLayoutFrame(props: {
  readonly badges: Readonly<Record<string, SettingsNavBadge>> | undefined;
}) {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const isOwner = useSession((state) => state.user?.role === 'owner');
  const { pathname } = useLocation();
  const tree = reachableTree(can, { isOwner });
  const activeId = settingsPageAt(pathname)?.group.id;

  // A group opened or shut by hand holds only on the page it was pressed on; moving to another
  // page goes back to "the current page's group open".
  const [toggled, setToggled] = useState<{ id: string; isOpen: boolean; at: string } | undefined>(
    undefined,
  );
  const override = toggled?.at === pathname ? toggled : undefined;

  /**
   * Opens or shuts a group by hand.
   *
   * @param id - Which group.
   * @param isOpen - Whether it should be open.
   */
  const onToggle = (id: string, isOpen: boolean): void => {
    setToggled({ id, isOpen, at: pathname });
  };

  return (
    <div className="relative page-scroll min-w-0 grow pt-7 pb-12">
      <div className="flex flex-wrap items-start gap-x-12 gap-y-8">
        <aside className="flex min-w-0 flex-[0_0_232px] flex-col gap-4 max-sm:flex-auto">
          <h1 className="px-2.5 text-display-sm font-medium">{t('settings.title', 'Settings')}</h1>

          <SettingsSearch tree={tree} />

          <nav aria-label={t('settings.title', 'Settings')} className="flex flex-col gap-0.5">
            <Scope
              title={t('settings.groups.personal', 'Personal')}
              groups={tree.filter((group) => group.scope === 'personal')}
              activeId={activeId}
              toggled={override}
              badges={props.badges}
              onToggle={onToggle}
            />
            <Scope
              title={t('settings.groups.server', 'Server')}
              groups={tree.filter((group) => group.scope === 'server')}
              activeId={activeId}
              toggled={override}
              badges={props.badges}
              onToggle={onToggle}
            />
          </nav>
        </aside>

        <div className="flex min-w-0 flex-[1_1_420px] justify-center">
          <div className="flex w-full max-w-215 min-w-0 flex-col">
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Wraps {@link SettingsLayoutFrame} with live owner SSO badges from {@link usePendingCount}.
 *
 * @returns The settings layout frame fed by the live query cache.
 */
function LiveSettingsLayout() {
  const { badges } = usePendingCount();

  return <SettingsLayoutFrame badges={badges} />;
}

/**
 * Renders the settings frame. Automatically subscribes to live owner SSO badges when mounted
 * inside a QueryClientProvider and `props.badges` is not explicitly supplied.
 *
 * @param props - See {@link SettingsLayoutProps}.
 * @returns The page.
 */
export function SettingsLayout(props: SettingsLayoutProps = {}) {
  const queryClient = useContext(QueryClientContext);

  if (props.badges !== undefined || queryClient === undefined) {
    return <SettingsLayoutFrame badges={props.badges} />;
  }

  return <LiveSettingsLayout />;
}
