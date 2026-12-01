/**
 * The frame a page about one thing sits in: a device, an entity.
 *
 * The header names where the thing is the way the navigation does - Devices, then the device,
 * then the entity - each step a link back, the last one the thing itself; its controls sit on the
 * right, the settings button among them. Under it the page scrolls, and while the thing is being
 * read, or cannot be, a dashed outline says so where the content would be.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { AppIcon, cn, DetailPlaceholder, HERO_BACK, PageHeader } from '@nebulahome/ui';

import { BACK_STATE } from '@/lib/back-trail';
import { toMessage } from '@/lib/error-message';

/** One step of the way back. */
export type Crumb = {
  readonly to: string;
  readonly label: string;
};

/** What the header needs. */
export type DetailHeaderProps = {
  /** The pages above this one, outermost first. */
  readonly crumbs: readonly Crumb[];

  /** What this page is about. */
  readonly title: string;

  /** Controls on the right. */
  readonly actions?: ReactNode;
};

/**
 * The page's header: where the thing is, and what can be done to it.
 *
 * @param props - See {@link DetailHeaderProps}.
 * @returns The header.
 */
export function DetailHeader(props: DetailHeaderProps) {
  const { t } = useTranslation();

  const { crumbs, title, actions } = props;

  return (
    <div className="shrink-0 px-8 pt-7">
      <PageHeader
        title={title}
        crumb={
          crumbs.length === 0 ? undefined : (
            <nav
              aria-label={t('library.detail.breadcrumb', 'Breadcrumb')}
              className="flex min-w-0 items-center gap-1.5"
            >
              <AppIcon id="chevron-left" size={14} className="shrink-0" />
              {crumbs.map((crumb, index) => (
                <span key={crumb.to} className="flex min-w-0 items-center gap-1.5">
                  {index === 0 ? null : (
                    <span aria-hidden="true" className="text-foreground-subtle">
                      /
                    </span>
                  )}
                  <Link
                    to={crumb.to}
                    className="max-w-48 truncate rounded-chip font-sans text-ui-sm tracking-normal normal-case transition-colors hover:text-foreground"
                  >
                    {crumb.label}
                  </Link>
                </span>
              ))}
            </nav>
          )
        }
        actions={actions}
      />
    </div>
  );
}

// DetailPlaceholder moved to the kit; the pages outside the library still import it from here.
export { DetailPlaceholder } from '@nebulahome/ui';

/** What the way back needs. */
export type BackLinkProps = {
  /** Where it goes. */
  readonly to: string;

  /** What it is called: the page above. */
  readonly children: ReactNode;
};

/**
 * The way back at the top of a detail page: "‹ Integrations". It says so in the router's state,
 * so the trail of pages (`lib/back-trail.ts`) steps back rather than forward.
 *
 * @param props - See {@link BackLinkProps}.
 * @returns The link.
 */
export function BackLink(props: BackLinkProps) {
  const { to, children } = props;

  return (
    <Link to={to} state={BACK_STATE} className={HERO_BACK}>
      <AppIcon id="chevron-left" size={14} />
      {children}
    </Link>
  );
}

/** What the frame needs. */
export type DetailFrameProps = {
  /** The top of the page: a DetailHero, with its tabs. */
  readonly hero: ReactNode;

  /** Whether the thing is still being read. */
  readonly isPending?: boolean;

  /** Why it could not be read. */
  readonly error?: unknown;

  /** What to say instead of the error, when the page knows better: "There is no such device". */
  readonly problem?: string | undefined;

  /** The open tab's panel. */
  readonly children: ReactNode;

  /**
   * Whether the panel takes the rest of the window's height - a log, which is a page of its
   * own - rather than its own. The page still scrolls when the window is too short for it.
   */
  readonly isFilled?: boolean;
};

/**
 * The frame a detail page sits in: the hero, then the open tab's panel - or, while the thing is
 * read or when it cannot be, a line saying so where the panel would be. One column, 32px gutters,
 * as wide as the window, the page scrolling under the rail.
 *
 * @param props - See {@link DetailFrameProps}.
 * @returns The page.
 */
export function DetailFrame(props: DetailFrameProps) {
  const { t } = useTranslation();

  const { hero, isPending = false, error, problem, children, isFilled = false } = props;

  return (
    <div
      className={cn(
        'page-scroll min-h-0 min-w-0 grow pt-6',
        isFilled ? 'flex flex-col pb-7' : 'pb-10',
      )}
    >
      <div className={cn('flex flex-col gap-5', isFilled ? 'min-h-0 grow' : undefined)}>
        {hero}
        {isPending ? (
          <DetailPlaceholder>{t('library.detail.reading', 'Reading…')}</DetailPlaceholder>
        ) : problem !== undefined ? (
          <DetailPlaceholder isProblem>{problem}</DetailPlaceholder>
        ) : error === undefined || error === null ? (
          children
        ) : (
          <DetailPlaceholder isProblem>{toMessage(error)}</DetailPlaceholder>
        )}
      </div>
    </div>
  );
}
