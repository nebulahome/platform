/**
 * Pieces the newer brokers' pages share: the bars a signal in dBm fills, the pulse strip an
 * infrared code is drawn as, the mono table head, a section's View all, a broker's small empty
 * state, a tab over several lists, a dialog's failed requests, and the line an empty list says.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, cn, FormMessage, GroupLabel, Loading, Note } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { isWaiting, type Waitable } from '@/lib/is-waiting';

/**
 * How many of four bars a signal fills: -60 dBm or better is all four.
 *
 * @param rssi - The signal, in dBm; null when not heard.
 * @returns The bars lit, 0 to 4.
 */
export function rssiBars(rssi: number | null): number {
  if (rssi === null) {
    return 0;
  }

  return rssi >= -60 ? 4 : rssi >= -70 ? 3 : rssi >= -80 ? 2 : rssi >= -90 ? 1 : 0;
}

/**
 * An infrared code drawn as it is sent: a bar for each mark, a gap for each space, as long as it
 * lasts.
 *
 * @param props - The timings.
 * @param props.pulses - Mark, space, mark… in microseconds.
 * @param props.className - The caller's classes.
 * @returns The strip, decorative: the protocol line says what it is.
 */
export function PulseStrip(props: {
  readonly pulses: readonly number[];
  readonly className?: string;
}) {
  const total = props.pulses.reduce((sum, pulse) => sum + pulse, 0) || 1;
  const marks: { readonly x: number; readonly width: number }[] = [];
  let at = 0;

  // Even entries are marks, drawn up; odd ones spaces, left as the baseline.
  for (const [index, pulse] of props.pulses.entries()) {
    if (index % 2 === 0) {
      marks.push({ x: (at / total) * 1000, width: Math.max((pulse / total) * 1000, 0.8) });
    }

    at += pulse;
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1000 24"
      preserveAspectRatio="none"
      className={cn('h-9 w-full rounded-field bg-rail px-2 text-infrared', props.className)}
    >
      <line x1="0" y1="20" x2="1000" y2="20" stroke="var(--color-border-strong)" strokeWidth="1" />
      {marks.map((mark) => (
        <rect key={mark.x} x={mark.x} y="4" width={mark.width} height="16" fill="currentColor" />
      ))}
    </svg>
  );
}

/** A table's head cell: mono, upper case, subtle, as Modbus › Devices draws them. */
export const HEAD_CELL =
  'py-3.5 pr-4 font-mono text-label font-normal text-foreground-subtle uppercase';

/** A table: one card, its rows split by lines, scrolled sideways when narrow. */
export const TABLE_FRAME = 'overflow-x-auto rounded-card border border-border bg-surface';

/**
 * A section's way to the tab that lists all of it.
 *
 * @param props - Where it goes.
 * @param props.onSelect - Opens the tab.
 * @returns The button.
 */
export function ViewAll(props: { readonly onSelect: () => void }) {
  const { t } = useTranslation();

  return (
    <Button variant="bare" size="compact" onClick={props.onSelect}>
      {t('brokers.parts.viewAll', 'View all')}
      <AppIcon id="chevron-right" size={14} />
    </Button>
  );
}

/**
 * A broker's own empty state, small and in place: a dashed card with its mark, what is missing,
 * how to give it, and the way there. The house's large empty state is for a whole page.
 *
 * @param props - What it says.
 * @param props.mark - The broker's mark, or a glyph.
 * @param props.title - What is missing.
 * @param props.children - How to give it.
 * @param props.action - The way there.
 * @returns The card.
 */
export function BrokerEmpty(props: {
  readonly mark: ReactNode;
  readonly title: string;
  readonly children: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-border-strong px-6 py-11 text-center">
      <span className="mb-1 flex size-16 items-center justify-center rounded-inner border border-border-strong bg-surface-raised">
        {props.mark}
      </span>
      <span className="text-title font-medium text-foreground">{props.title}</span>
      <span className="max-w-120 text-ui leading-normal text-foreground-muted">
        {props.children}
      </span>
      {props.action === undefined ? null : <span className="mt-1">{props.action}</span>}
    </div>
  );
}

/**
 * Why some of what a view reads could not be read, each reason once: several reads refused for the
 * same permission say the same.
 *
 * @param queries - What it reads.
 * @returns The reasons; none for a read that has an answer, however its last one went.
 */
export function failuresOf(...queries: readonly Waitable[]): string[] {
  return [
    ...new Set(
      queries.flatMap((query) =>
        query.data === undefined && query.error !== null ? [toMessage(query.error)] : [],
      ),
    ),
  ];
}

/**
 * A tab drawn from several lists: one mark until each has answered, then the tab, under why for
 * those that could not be read. What the tab says of these is its own to leave out.
 *
 * @param props - What it reads, and what it draws.
 * @param props.queries - The lists; not those that are slow, or read only elsewhere.
 * @param props.children - The tab's content.
 * @returns The wait, or the tab.
 */
export function TabReads(props: {
  readonly queries: readonly Waitable[];
  readonly children: ReactNode;
}) {
  const { queries, children } = props;

  return isWaiting(...queries) ? (
    <Loading />
  ) : (
    <div className="flex flex-col gap-5">
      {failuresOf(...queries).map((failure) => (
        <FormMessage key={failure}>{failure}</FormMessage>
      ))}
      {children}
    </div>
  );
}

/**
 * What a dialog's requests said when they failed: one danger note each, nothing for those that
 * did not fail.
 *
 * @param props - The errors.
 * @param props.errors - Each request's error, null while it has none.
 * @returns The notes.
 */
export function MutationErrors(props: { readonly errors: readonly unknown[] }) {
  return props.errors.map((error) =>
    error === null ? null : (
      <Note key={toMessage(error)} tone="danger">
        {toMessage(error)}
      </Note>
    ),
  );
}

/**
 * The line a list says instead of its rows when it has none yet.
 *
 * @param props - What it says.
 * @param props.children - It.
 * @returns The line.
 */
export function EmptyLine(props: { readonly children: ReactNode }) {
  return <p className="text-ui text-foreground-subtle">{props.children}</p>;
}

/**
 * A group of a broker's settings: its mono label, then its rows, a line between each two.
 *
 * @param props - The label and the rows.
 * @param props.label - What the group is.
 * @param props.className - Room above it, when it follows another group.
 * @param props.children - Its {@link SettingRow}s.
 * @returns The group.
 */
export function SettingGroup(props: {
  readonly label: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col', props.className)}>
      <GroupLabel>{props.label}</GroupLabel>
      <div className="flex flex-col divide-y divide-border">{props.children}</div>
    </div>
  );
}

/**
 * One of a broker's settings: what it is, a line on what it does, and its control on the right,
 * dropping under them when the dialog is narrow.
 *
 * @param props - What it shows.
 * @param props.title - What the setting is.
 * @param props.line - What it does, or what it costs.
 * @param props.children - Its control.
 * @returns The row.
 */
export function SettingRow(props: {
  readonly title: string;
  readonly line?: string;
  readonly children: ReactNode;
}) {
  const title = <span className="text-ui font-medium text-foreground">{props.title}</span>;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      {props.line === undefined ? (
        title
      ) : (
        <span className="flex flex-col gap-0.5">
          {title}
          <span className="text-ui-sm text-foreground-muted">{props.line}</span>
        </span>
      )}
      {props.children}
    </div>
  );
}
