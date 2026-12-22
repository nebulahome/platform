/**
 * One result of an install dialog's search. Full, across the dialog: the logo, the name with the
 * official mark, what it is in two lines, and a line of figures. Compact, two to a row, for what
 * the house has already: found by the search still, but out of the way. Either opens its page, and
 * lights in the item's own colour under the pointer.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, brandOf, cn, type UiIconId } from '@nebulahome/ui';

import { shortCount } from '@/lib/format-count';

/** What a row needs. */
export type CatalogueRowProps = {
  /** The logo, or a monogram: 48px, or 34 in a compact row. */
  readonly logo: ReactNode;

  readonly name: string;

  /** Its colour; null for the accent. */
  readonly tint: string | null;

  /** `compact`: two to a row, without its description. */
  readonly size?: 'full' | 'compact';

  /** What the mark beside the name says; nothing for one that has none. */
  readonly officialLabel?: string | undefined;

  /** Beside the name: that it is a file of this machine. */
  readonly badge?: ReactNode;

  /** What it is. */
  readonly description?: string | null;

  /** The line under it: stars, installs, version, author. */
  readonly facts: ReactNode;

  /** At the end, in the arrow's place: installed, an update. */
  readonly trail?: ReactNode;

  /** Called when the row is pressed: opens its page. */
  readonly onOpen: () => void;
};

/**
 * Renders one result.
 *
 * @param props - See {@link CatalogueRowProps}.
 * @returns The row.
 */
export function CatalogueRow(props: CatalogueRowProps) {
  const {
    logo,
    name,
    tint,
    size = 'full',
    officialLabel,
    badge,
    description = null,
    facts,
    trail,
    onOpen,
  } = props;
  const isFull = size === 'full';

  return (
    <li className={cn('min-w-0 list-none', isFull && 'border-t border-border first:border-t-0')}>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          'brand-hue brand-row group/row flex w-full items-center text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
          isFull
            ? 'gap-4 px-4.5 py-4 max-sm:gap-3 max-sm:px-3.5'
            : 'gap-3 rounded-inner border border-border px-3 py-2.5 hover:border-border-strong',
        )}
        {...(tint === null ? {} : { style: brandOf(tint) })}
      >
        {logo}

        <span className={cn('flex min-w-0 grow flex-col', isFull && 'gap-1')}>
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                'truncate text-foreground',
                isFull ? 'text-title font-semibold' : 'text-ui font-medium',
              )}
            >
              {name}
            </span>
            {officialLabel === undefined ? null : (
              <span
                role="img"
                aria-label={officialLabel}
                title={officialLabel}
                className="flex shrink-0 text-primary"
              >
                <AppIcon id="badge-check" size={isFull ? 16 : 14} />
              </span>
            )}
            {badge}
          </span>
          {description === null || description === '' ? null : (
            <span className="line-clamp-2 text-ui-sm text-foreground-muted">{description}</span>
          )}
          <span className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1 text-caption text-foreground-subtle">
            {facts}
          </span>
        </span>

        {trail ??
          (isFull ? (
            <AppIcon
              id="chevron-right"
              size={18}
              className="shrink-0 text-foreground-subtle transition-[color,translate] duration-220 group-hover/row:translate-x-0.75 group-hover/row:text-foreground"
            />
          ) : null)}
      </button>
    </li>
  );
}

/** What a count needs. */
export type CatalogueCountProps = {
  readonly icon: UiIconId;

  /** How many. */
  readonly count: number;

  /** What they are, with their number: "312 stars". */
  readonly title: string;

  /** Anything extra for the glyph: the star's warmth. */
  readonly iconClassName?: string;
};

/**
 * A figure of a row's line, written short, whole on hover and to a screen reader.
 *
 * @param props - See {@link CatalogueCountProps}.
 * @returns The figure.
 */
export function CatalogueCount(props: CatalogueCountProps) {
  const { icon, count, title, iconClassName } = props;

  return (
    <span className="flex items-center gap-1 tabular" title={title}>
      <AppIcon id={icon} size={13} className={iconClassName ?? ''} />
      <span aria-hidden="true" className="font-mono">
        {shortCount(count)}
      </span>
      <span className="sr-only">{title}</span>
    </span>
  );
}

/**
 * How many people starred an item, behind a star.
 *
 * @param props - The count.
 * @param props.count - How many.
 * @returns The figure.
 */
export function Stars(props: { readonly count: number }) {
  const { t } = useTranslation();
  const { count } = props;

  return (
    <CatalogueCount
      icon="star"
      iconClassName="text-lamp"
      count={count}
      title={t('catalogue.stars', {
        count,
        defaultValue_one: '{{count}} star',
        defaultValue_other: '{{count}} stars',
      })}
    />
  );
}

/**
 * How many houses installed an item, behind a download.
 *
 * @param props - The count.
 * @param props.count - How many.
 * @returns The figure.
 */
export function Installs(props: { readonly count: number }) {
  const { t } = useTranslation();
  const { count } = props;

  return (
    <CatalogueCount
      icon="download"
      count={count}
      title={t('catalogue.installs', {
        count,
        defaultValue_one: '{{count}} install',
        defaultValue_other: '{{count}} installs',
      })}
    />
  );
}
