/**
 * The pieces every settings page is built from, drawn as the settings boards draw them.
 *
 * - **SettingsPage**: the breadcrumb (Settings › Group › Page), the page's icon chip, title and
 *   one line, then its blocks 28px apart.
 * - **HeroCard**: the state of the page at the top - the profile, the last backup, the host -
 *   on a `border-strong` card lit faintly in `primary`.
 * - **SettingsSection**: a mono label (with an action beside it) over a card of rows.
 * - **SettingsRow**: a title, one line under it, the control on the right; the control wraps under
 *   the text when the column is narrow. A row with a `searchId` is where the settings search can
 *   send somebody: opened with `?highlight=<id>`, it scrolls into view, outlined in `primary` with
 *   a "From search" pill, until a few seconds pass or the page is clicked.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { AppIcon, Card, cn, GroupLabel, IconWell, Pill, type UiIconId } from '@nebulahome/ui';

import { Loaded, type LoadedProps } from '@/components/loaded';
import { text } from '@/i18n/messages';
import { settingsPageAt } from '@/routes/settings/settings-tree';

/** How long a row found by the search stays lit. */
const HIGHLIGHT_MS = 4000;

/** What a settings page needs. */
export type SettingsPageProps = {
  /** Its entry in the tree, which gives the breadcrumb, the icon, the title and the line. */
  readonly path: string;

  /** For a page under the entry, such as Recent calls under Webhooks: its own title, line and icon. */
  readonly sub?: { readonly title: string; readonly description: string; readonly icon?: UiIconId };

  /** When true, renders the breadcrumb trail only and skips the icon, title and subtitle row. */
  readonly isHeaderHidden?: boolean;

  /** Beside the title: a state the whole page is in, such as Developer mode. */
  readonly badge?: ReactNode;

  /** In place of the entry's line: what the page knows now, such as how long it has run. */
  readonly line?: ReactNode;

  /** Controls aligned to the right of the header row (wrapping below on narrow screens). */
  readonly actions?: ReactNode;

  /** The blocks. */
  readonly children: ReactNode;
};

/**
 * Renders a settings page's header and its blocks.
 *
 * @param props - See {@link SettingsPageProps}.
 * @returns The page.
 */
export function SettingsPage(props: SettingsPageProps) {
  const { t } = useTranslation();
  const { path, sub, isHeaderHidden = false, badge, line, actions, children } = props;
  const found = settingsPageAt(path);

  if (found === undefined) {
    return children;
  }

  const { group, page } = found;
  const navLabel = text(page.navLabel ?? page.label);
  const crumbs: { label: string; to?: string }[] = [
    { label: t('settings.title', 'Settings'), to: '/settings' },
    ...(group.isLeaf ? [] : [{ label: text(group.label), to: group.pages[0]?.path ?? path }]),
    sub === undefined ? { label: navLabel } : { label: navLabel, to: page.path },
    ...(sub === undefined ? [] : [{ label: sub.title }]),
  ];

  return (
    <div className="flex flex-col gap-7 pt-1">
      <div className={isHeaderHidden ? 'flex flex-col' : 'flex flex-col gap-3 pb-1'}>
        <nav
          aria-label={t('settings.breadcrumb', 'Breadcrumb')}
          className="flex flex-wrap items-center gap-1.5 text-caption text-foreground-subtle"
        >
          {crumbs.map((crumb, index) => (
            <span key={crumb.label} className="flex items-center gap-1.5">
              {index === 0 ? null : <AppIcon id="chevron-right" size={12} />}
              {crumb.to === undefined ? (
                <span aria-current="page" className="text-foreground">
                  {crumb.label}
                </span>
              ) : (
                <Link
                  to={crumb.to}
                  className="text-foreground-muted transition-colors hover:text-foreground"
                >
                  {crumb.label}
                </Link>
              )}
            </span>
          ))}
        </nav>

        {isHeaderHidden ? null : (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-1 items-center gap-3.5">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-inner border border-primary/22 bg-primary/14 text-primary">
                <AppIcon id={sub?.icon ?? page.icon} size={22} />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-3">
                  <h2 className="text-headline-lg font-medium text-foreground">
                    {sub?.title ?? text(page.label)}
                  </h2>
                  {badge}
                </span>
                <span className="text-ui text-foreground-subtle">
                  {line ?? sub?.description ?? text(page.description)}
                </span>
              </div>
            </div>
            {actions === undefined ? null : (
              <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
            )}
          </div>
        )}
      </div>

      {children}
    </div>
  );
}

/** Glow tone for {@link HeroCard}. */
export type HeroCardTone = 'primary' | 'warning' | 'danger' | 'success';

/** Surface glow class per {@link HeroCardTone}. */
const HERO_GLOWS: Readonly<Record<HeroCardTone, string>> = {
  primary: 'hero-glow',
  warning: 'warning-glow',
  danger: 'danger-glow',
  success: 'success-glow',
};

/** What a hero card needs. */
export type HeroCardProps = {
  /** On the left: an avatar, or an icon chip from {@link HeroIcon}. */
  readonly leading: ReactNode;

  /** The state, in a few words. */
  readonly title: ReactNode;

  /** A line under it. */
  readonly subtitle?: ReactNode;

  /** The buttons on the right. */
  readonly actions?: ReactNode;

  /** The subtle corner light; defaults to `primary`. */
  readonly tone?: HeroCardTone;

  /** Under it all, the whole width: a breakdown of the state. */
  readonly children?: ReactNode;
};

/**
 * Renders the card at the top of a page that has a state to show.
 *
 * @param props - See {@link HeroCardProps}.
 * @returns The card.
 */
export function HeroCard(props: HeroCardProps) {
  const { leading, title, subtitle, actions, tone = 'primary', children } = props;

  return (
    <div
      className={cn(
        HERO_GLOWS[tone],
        'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card border border-border-strong px-5 py-4.5 shadow-edge',
      )}
    >
      {leading}
      <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2.5 text-title font-medium text-foreground">
          {title}
        </span>
        {subtitle === undefined ? null : (
          <span className="text-caption text-foreground-subtle">{subtitle}</span>
        )}
      </div>
      {actions === undefined ? null : (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
      {children === undefined || children === null ? null : (
        <div className="w-full">{children}</div>
      )}
    </div>
  );
}

/**
 * The icon chip a hero card leads with.
 *
 * @param props - The icon.
 * @param props.icon - Which.
 * @returns The chip.
 */
export function HeroIcon(props: { readonly icon: Parameters<typeof AppIcon>[0]['id'] }) {
  return (
    <IconWell size={40} tone="primary">
      <AppIcon id={props.icon} size={20} />
    </IconWell>
  );
}

/** What a section needs. */
export type SettingsSectionProps = {
  /** The mono label above the card. */
  readonly label: ReactNode;

  /** A button beside the label, such as Sign out everywhere. */
  readonly action?: ReactNode;

  /** The rows, or anything else that sits in the card. */
  readonly children: ReactNode;

  /** Leaves the card out, for content that draws its own (a grid of tiles, a hero). */
  readonly isBare?: boolean;

  /** Extra classes for the card. */
  readonly className?: string;
};

/**
 * Renders a labelled card of rows.
 *
 * @param props - See {@link SettingsSectionProps}.
 * @returns The section.
 */
export function SettingsSection(props: SettingsSectionProps) {
  const { label, action, children, isBare = false, className } = props;

  return (
    <section className="flex flex-col gap-3">
      <div
        className={cn(
          'flex items-center justify-between gap-4 px-1',
          action === undefined ? 'min-h-4.5' : 'min-h-9',
        )}
      >
        <GroupLabel as="h3" className="whitespace-nowrap">
          {label}
        </GroupLabel>
        {action}
      </div>
      {isBare ? children : <SettingsCard className={className}>{children}</SettingsCard>}
    </section>
  );
}

/**
 * A section whose content is not here: why it could not be read, or the wait for it.
 *
 * @param props - The section.
 * @param props.label - Its label, as when it is here.
 * @param props.query - What it draws.
 * @returns The section, without its card.
 */
export function UnreadSection(props: {
  readonly label: ReactNode;
  readonly query: LoadedProps<unknown>['query'];
}) {
  return (
    <SettingsSection label={props.label} isBare>
      <Loaded query={props.query}>{() => null}</Loaded>
    </SettingsSection>
  );
}

/**
 * The card rows sit in: `surface`, `border`, 16px round, the lit top edge.
 *
 * @param props - The rows.
 * @param props.children - What is in it.
 * @param props.className - Extra classes.
 * @returns The card.
 */
export function SettingsCard(props: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <Card edge="lit" padding="row" className={props.className}>
      {props.children}
    </Card>
  );
}

/** What a row needs. */
export type SettingsRowProps = {
  /** What the setting is. */
  readonly title: ReactNode;

  /** One line under it: what it does, or what it costs. */
  readonly note?: ReactNode;

  /** Before the text: an icon chip, an avatar. */
  readonly leading?: ReactNode;

  /** The control, on the right. */
  readonly control?: ReactNode;

  /** Content under the row, the whole width: a form, a list of codes. */
  readonly children?: ReactNode;

  /** The id the settings search sends somebody to, for a row worth finding. */
  readonly searchId?: string;
};

/**
 * Renders one row of a settings card.
 *
 * @param props - See {@link SettingsRowProps}.
 * @returns The row.
 */
export function SettingsRow(props: SettingsRowProps) {
  const { t } = useTranslation();
  const { title, note, leading, control, children, searchId } = props;
  const [params] = useSearchParams();
  const row = useRef<HTMLDivElement>(null);
  const isTarget = searchId !== undefined && params.get('highlight') === searchId;

  // Each visit from the search carries its own `at`, so finding the same row twice lights it twice.
  const visit = `${params.get('highlight') ?? ''}@${params.get('at') ?? ''}`;
  const [dimmed, setDimmed] = useState<string | null>(null);
  const isLit = isTarget && dimmed !== visit;

  useEffect(() => {
    if (!isTarget) {
      return undefined;
    }

    row.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });

    /** Puts the light out. */
    const dim = (): void => {
      setDimmed(visit);
    };
    const timer = globalThis.setTimeout(dim, HIGHLIGHT_MS);

    globalThis.document.addEventListener('pointerdown', dim, { once: true });

    return () => {
      globalThis.clearTimeout(timer);
      globalThis.document.removeEventListener('pointerdown', dim);
    };
  }, [isTarget, visit]);

  return (
    <div
      ref={row}
      id={searchId}
      className={cn(
        'scroll-mt-24 border-t border-border py-3.5 transition-all duration-700 first:border-t-0',
        isLit &&
          '-mx-3 rounded-tile border-transparent bg-primary/8 px-3 ring-1 ring-primary ring-inset',
        isLit && '[&+*]:border-t-transparent',
      )}
    >
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
        <div className="flex min-w-0 flex-[1_1_220px] items-center gap-3">
          {leading}
          <div className="flex min-w-0 flex-col gap-0.75">
            <span className="flex flex-wrap items-center gap-2 text-title text-foreground">
              {title}
              {isLit ? (
                <Pill tone="accent" className="h-5 px-2 text-label">
                  {t('settings.search.fromSearch', 'From search')}
                </Pill>
              ) : null}
            </span>
            {note === undefined ? null : (
              <span className="text-ui-sm leading-snug text-foreground-subtle">{note}</span>
            )}
          </div>
        </div>
        {control === undefined ? null : (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{control}</div>
        )}
      </div>
      {children}
    </div>
  );
}

/** The well a secret is shown in, once: a key, a token, recovery codes. */
const SECRET_WELL = 'rounded-field border border-border bg-surface-high';

/**
 * A secret shown once to be copied: a two-factor key, an API token.
 *
 * @param props - The secret.
 * @param props.children - The secret.
 * @param props.className - Layout only.
 * @returns The secret, in mono.
 */
export function SecretCode(props: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <code
      className={cn(
        SECRET_WELL,
        'px-3 py-2.5 font-mono text-ui break-all text-foreground',
        props.className,
      )}
    >
      {props.children}
    </code>
  );
}

/**
 * Recovery codes shown once, two to a line, in the same well as {@link SecretCode}.
 *
 * @param props - The codes.
 * @param props.codes - The codes.
 * @returns The list.
 */
export function SecretCodeList(props: { readonly codes: readonly string[] }) {
  return (
    <ul className={cn(SECRET_WELL, 'grid grid-cols-2 gap-1.5 p-3')}>
      {props.codes.map((code) => (
        <li key={code} className="font-mono text-ui text-foreground">
          {code}
        </li>
      ))}
    </ul>
  );
}

/** Props accepted by {@link SettingsNote}. */
export type SettingsNoteProps = {
  /** What it says. */
  readonly children: ReactNode;

  /** `danger` or `warning` for a problem rather than an explanation. */
  readonly tone?: 'danger' | 'warning';

  /** Optional glyph vertically centred beside the text. */
  readonly icon?: ReactNode;

  /** When true, stretches edge-to-edge as a tinted footer band inside a `SettingsCard`. */
  readonly isBleed?: boolean;

  /** A compact button at the end of the line: what fixes what it says. */
  readonly action?: ReactNode;
};

/**
 * A line at the foot of a card, under its rows: what the rows cannot say on their own.
 *
 * @param props - See {@link SettingsNoteProps}.
 * @returns The note.
 */
export function SettingsNote(props: SettingsNoteProps) {
  const { children, tone, icon, isBleed = false, action } = props;
  const toneClass = isBleed
    ? tone === 'danger'
      ? 'border-danger-line bg-danger-soft text-foreground'
      : tone === 'warning'
        ? 'border-warning-line bg-warning-soft text-foreground'
        : 'border-border bg-canvas/25 text-foreground-subtle'
    : tone === 'danger'
      ? 'border-border text-danger'
      : tone === 'warning'
        ? 'border-border text-warning'
        : 'border-border text-foreground-subtle';
  const iconToneClass = isBleed
    ? tone === 'danger'
      ? 'text-danger'
      : tone === 'warning'
        ? 'text-warning'
        : undefined
    : undefined;

  return (
    <p
      role={tone === undefined ? undefined : 'alert'}
      className={cn(
        'border-t py-3 text-caption first:border-t-0',
        isBleed && '-mx-4 rounded-b-card px-4',
        icon !== undefined && 'flex items-center gap-2',
        action !== undefined && 'flex flex-wrap items-center justify-between gap-3',
        toneClass,
      )}
    >
      {icon === undefined ? null : (
        <span aria-hidden="true" className={cn('flex shrink-0 items-center', iconToneClass)}>
          {icon}
        </span>
      )}
      {icon === undefined && action === undefined ? children : <span>{children}</span>}
      {action}
    </p>
  );
}

/**
 * The icon chip a row leads with: a session's device, a location's folder.
 *
 * @param props - The icon.
 * @param props.children - The glyph.
 * @returns The chip.
 */
export function RowIcon(props: { readonly children: ReactNode }) {
  return <IconWell look="framed">{props.children}</IconWell>;
}
