/**
 * The firewall page's small parts (boards FW-Page, FW-States): its cards, the legend chips that are also filters,
 * the sparklines of its tiles, a country's code. The colours of the traffic are the theme's: let in is the
 * primary, stopped orange (the firewall working, not an error), going out cyan, your network teal.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { AppIcon, Card, CardHead, cn, ToggleChip, type ToggleChipProps } from '@nebulahome/ui';

import { regionName } from '@/lib/region-names';

/** The colour of each kind of traffic, as a CSS value of the theme. */
export const TRAFFIC_TONE = {
  in: 'var(--color-primary)',
  stop: 'var(--color-tag-orange)',
  out: 'var(--color-tag-cyan)',
  lan: 'var(--color-tag-teal)',
} as const;

/** One of {@link TRAFFIC_TONE}. */
export type TrafficTone = keyof typeof TRAFFIC_TONE;

/** The same colours as classes: a fill, a text colour, a soft background, a border. */
export const TONE_CLASS = {
  in: { bg: 'bg-primary', text: 'text-primary', soft: 'bg-primary/12', border: 'border-primary' },
  stop: {
    bg: 'bg-tag-orange',
    text: 'text-tag-orange',
    soft: 'bg-tag-orange/12',
    border: 'border-tag-orange',
  },
  out: {
    bg: 'bg-tag-cyan',
    text: 'text-tag-cyan',
    soft: 'bg-tag-cyan/12',
    border: 'border-tag-cyan',
  },
  lan: {
    bg: 'bg-tag-teal',
    text: 'text-tag-teal',
    soft: 'bg-tag-teal/12',
    border: 'border-tag-teal',
  },
} as const satisfies Record<
  TrafficTone,
  { bg: string; text: string; soft: string; border: string }
>;

/** The dot of each kind of traffic, in the legend's chips. */
const DOT = {
  in: 'primary',
  stop: 'tag-orange',
  out: 'tag-cyan',
  lan: 'tag-teal',
} as const satisfies Record<TrafficTone, ToggleChipProps['dot']>;

/**
 * The way back over a page's title, the same link the library's pages show.
 *
 * @param props - The link.
 * @param props.to - Where it goes.
 * @param props.label - The page it goes to.
 * @returns The link.
 */
export function Crumb(props: { readonly to: string; readonly label: string }) {
  return (
    <Link
      to={props.to}
      className="flex items-center gap-1 rounded-chip normal-case transition-colors hover:text-foreground"
    >
      <AppIcon id="chevron-left" size={14} />
      <span className="font-sans text-ui-sm tracking-normal">{props.label}</span>
    </Link>
  );
}

/**
 * The frame of a firewall page: the column it scrolls in, its header and, under the title, the
 * sentence that says what the page is for (`PageHeader` has no place for one).
 *
 * @param props - The page.
 * @param props.header - Its `PageHeader`.
 * @param props.lead - The sentence under the title.
 * @param props.gap - The room between its parts: 5 on the overview, 4 on the lists.
 * @param props.children - The page under its header.
 * @returns The page.
 */
export function FirewallFrame(props: {
  readonly header?: ReactNode;
  readonly lead?: ReactNode;
  readonly gap: 4 | 5;
  readonly children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'page-scroll flex min-h-0 min-w-0 grow flex-col pt-6 pb-10 *:shrink-0',
        props.gap === 5 ? 'gap-5' : 'gap-4',
      )}
    >
      {props.header}
      {props.lead === undefined ? null : (
        <p className="-mt-3 text-ui text-foreground-muted">{props.lead}</p>
      )}
      {props.children}
    </div>
  );
}

/**
 * A card of the page, with its title, its line and what sits on its right.
 *
 * @param props - The card.
 * @param props.title - Its title.
 * @param props.sub - The line under it.
 * @param props.right - Controls on the right of the title.
 * @param props.children - The content, under the head.
 * @param props.className - Extra classes.
 * @returns The card.
 */
export function FirewallCard(props: {
  readonly title: ReactNode;
  readonly sub?: ReactNode;
  readonly right?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <Card as="section" edge="lit" className={cn('overflow-hidden', props.className)}>
      <CardHead title={props.title} sub={props.sub} action={props.right} />
      {props.children}
    </Card>
  );
}

/**
 * A chip with a coloured dot and a count: a legend that is also a filter.
 *
 * @param props - The chip.
 * @param props.label - What it names.
 * @param props.count - Its count, already written.
 * @param props.tone - Its colour.
 * @param props.isOn - Whether its kind is shown.
 * @param props.onToggle - Shows or hides its kind; absent for a legend that is only a legend.
 * @returns The chip.
 */
export function LegendChip(props: {
  readonly label: string;
  readonly count: string;
  readonly tone: TrafficTone;
  readonly isOn: boolean;
  readonly onToggle?: (() => void) | undefined;
}) {
  const { label, count, tone, isOn, onToggle } = props;

  return <ToggleChip label={label} count={count} dot={DOT[tone]} isOn={isOn} onToggle={onToggle} />;
}

/** Where the flags are, from this file. */
const FLAG_DIR = '../../../node_modules/flag-icons/flags/4x3/';

/**
 * Every flag, by its file: each its own file in the build (never inlined), fetched only where one is shown. Windows
 * draws no flag emoji, hence pictures.
 */
const FLAGS = import.meta.glob<string>('../../../node_modules/flag-icons/flags/4x3/*.svg', {
  query: '?no-inline',
  import: 'default',
  eager: true,
});

/**
 * A country's flag, or its code as a small mono chip when there is no flag for it.
 *
 * @param props - The code.
 * @param props.code - ISO 3166-1 alpha-2.
 * @param props.isSmall - The smaller size, for rows.
 * @returns The flag.
 */
export function CountryCode(props: { readonly code: string; readonly isSmall?: boolean }) {
  const flag = FLAGS[`${FLAG_DIR}${props.code.toLowerCase()}.svg`];

  if (flag !== undefined) {
    return (
      <img
        src={flag}
        alt={props.code}
        title={regionName(props.code)}
        loading="lazy"
        className="h-4.5 w-6 shrink-0 rounded-check border border-border-strong object-cover"
      />
    );
  }

  return (
    <span
      className={cn(
        'inline-flex h-4.5 min-w-6 shrink-0 items-center justify-center rounded-check border border-border-strong bg-surface-raised px-1 font-mono tracking-[0.04em] text-foreground-muted',
        props.isSmall === true ? 'text-micro' : 'text-micro',
      )}
    >
      {props.code}
    </span>
  );
}

/**
 * A dot of a traffic colour.
 *
 * @param props - The dot.
 * @param props.tone - Its colour.
 * @param props.size - 6 for the smaller dot, 7 otherwise.
 * @returns The dot.
 */
export function ToneDot(props: { readonly tone: TrafficTone; readonly size?: 6 | 7 }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block shrink-0 rounded-full',
        props.size === 6 ? 'size-1.5' : 'size-1.75',
        TONE_CLASS[props.tone].bg,
      )}
    />
  );
}
