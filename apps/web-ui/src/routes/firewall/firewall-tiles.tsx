/**
 * The four tiles at the top of the firewall page (board FW-Page, round 7): the four kinds of traffic - your
 * network, let in from the internet, going out, stopped - which are also the page's colours. Each with its
 * number, one line comparing it with the period before, and the period's chart sunk into its foot, read bucket by
 * bucket under the pointer. A click on a tile shows only that kind, everywhere on the page.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallKind, FirewallSummary } from '@nebulahome/contracts';
import { AppIcon, Sparkline, StatTile, type UiIconId } from '@nebulahome/ui';

import { numberFormat } from '@/i18n/formatters';
import { shortCount } from '@/lib/format-count';
import { useEntrance } from '@/lib/use-entrance';

import { TRAFFIC_TONE } from './firewall-ui';
import { bucketSpan, tileLine, type TileLine } from './tile-lines';

/**
 * A number in a tile: short, its unit apart (`48.2` `k`).
 *
 * @param count - The number.
 * @returns The number and its unit.
 */
function splitCount(count: number): { value: string; unit?: string } {
  const text = shortCount(count);
  const match = /^([\d.,]+)\s*([^\d.,\s]+)$/u.exec(text);

  return match?.[1] !== undefined && match[2] !== undefined
    ? { value: match[1], unit: match[2] }
    : { value: text };
}

/**
 * Renders the tiles.
 *
 * @param props - What the period saw.
 * @param props.summary - The summary.
 * @param props.selected - The kinds the page shows; none is every kind.
 * @param props.onSelect - Shows only one kind, or every kind again.
 * @returns The tiles.
 */
export function FirewallTiles(props: {
  readonly summary: FirewallSummary;
  readonly selected: readonly FirewallKind[];
  readonly onSelect: (kinds: FirewallKind[]) => void;
}) {
  const { t } = useTranslation();
  const { totals, series, period, bucketSeconds } = props.summary;
  // The numbers count up from zero as the page arrives (board FW-Motion).
  const progress = useEntrance();
  const whole = numberFormat();
  const keys = series.map((bar) => bar.at.getTime());
  const now = t('firewall.tiles.now', 'now');

  /**
   * A bucket's time, as the period writes it.
   *
   * @param index - The bucket.
   * @returns Its span.
   */
  const span = (index: number): string => {
    const bar = series[index];

    return bar === undefined
      ? ''
      : bucketSpan(bar.at, bucketSeconds, period, index === series.length - 1, now);
  };

  /**
   * What the chart is, for a screen reader.
   *
   * @param what - The tile's name.
   * @returns "Connections every 30 minutes, last 24 hours".
   */
  const chartLabel = (what: string): string =>
    period === '1h'
      ? t('firewall.tiles.chart1h', '{{what}} every 2 minutes, last hour', { what })
      : period === '24h'
        ? t('firewall.tiles.chart24h', '{{what}} every 30 minutes, last 24 hours', { what })
        : period === '7d'
          ? t('firewall.tiles.chart7d', '{{what}} every 6 hours, last 7 days', { what })
          : t('firewall.tiles.chart30d', '{{what}} every day, last 30 days', { what });

  /**
   * The line under a tile's number.
   *
   * @param kind - The tile.
   * @param line - What it says.
   * @returns The line, the change in the tile's colour.
   */
  const lineOf = (kind: FirewallKind, line: TileLine): ReactNode => {
    switch (line.kind) {
      case 'change': {
        const n = line.percent;
        const change = line.isMore
          ? t('firewall.tiles.more', '{{n}}% more', { n })
          : t('firewall.tiles.fewer', '{{n}}% fewer', { n });

        return (
          <>
            <span className="text-(--tile)">{change}</span>{' '}
            {t('firewall.tiles.thanBefore', 'than the period before')}
          </>
        );
      }
      case 'same':
        return t('firewall.tiles.same', 'Same as the period before');
      case 'notMeasured':
        return t('firewall.tiles.notMeasured', 'Not measured on this computer');
      case 'zero':
        return kind === 'lan'
          ? t('firewall.tiles.zeroLan', 'Nothing in your network yet')
          : kind === 'in'
            ? t('firewall.tiles.nobodyTried', 'Nobody outside has connected')
            : kind === 'out'
              ? t('firewall.tiles.zeroOut', 'Nebula opened nothing outside')
              : t('firewall.tiles.rulesReady', 'Rules are ready for when it happens');
      case 'noBefore':
        return kind === 'lan'
          ? t('firewall.tiles.noBeforeLan', 'Nothing in your network the period before')
          : kind === 'in'
            ? t('firewall.tiles.noBeforeLetIn', 'Nobody outside connected the period before')
            : kind === 'out'
              ? t('firewall.tiles.noBeforeOut', 'Nothing went out the period before')
              : t('firewall.tiles.noBeforeStopped', 'Nothing was stopped the period before');
    }
  };

  /**
   * One tile.
   *
   * @param tile - What it shows.
   * @param tile.kind - Which.
   * @param tile.label - Its name.
   * @param tile.icon - Its glyph.
   * @param tile.tone - Its colour.
   * @param tile.value - The number, written.
   * @param tile.unit - Its unit.
   * @param tile.line - The line under it.
   * @param tile.values - The chart, one value per bucket.
   * @param tile.formatValue - A bucket's value and its unit.
   * @returns The tile.
   */
  const tile = (tile: {
    readonly kind: FirewallKind;
    readonly label: string;
    readonly icon: UiIconId;
    readonly tone: string;
    readonly value: string;
    readonly unit?: string | undefined;
    readonly line: TileLine;
    readonly values: readonly number[];
    readonly formatValue: (value: number) => readonly [value: string, unit: string];
  }) => (
    <StatTile
      key={tile.kind}
      isSelected={props.selected.length === 1 && props.selected[0] === tile.kind}
      isDimmed={props.selected.length > 0 && !props.selected.includes(tile.kind)}
      onSelect={() => {
        // A click shows only this kind; on the kind shown alone, every kind again.
        props.onSelect(
          props.selected.length === 1 && props.selected[0] === tile.kind ? [] : [tile.kind],
        );
      }}
      icon={<AppIcon id={tile.icon} size={15} />}
      tone={tile.tone}
      label={tile.label}
      value={tile.value}
      unit={tile.unit}
      line={lineOf(tile.kind, tile.line)}
      chart={
        <Sparkline
          values={tile.values}
          keys={keys}
          tone={tile.tone}
          label={chartLabel(tile.label)}
          formatSpan={span}
          formatValue={tile.formatValue}
        />
      }
    />
  );

  /**
   * A bucket's connections, and the word for them.
   *
   * @param value - How many.
   * @returns The number and its word.
   */
  const connectionsOf = (value: number): readonly [string, string] => [
    whole.format(value),
    t('firewall.tiles.unitConnections', {
      count: value,
      defaultValue_one: 'connection',
      defaultValue_other: 'connections',
    }),
  ];

  /**
   * A bucket's let in, and the words for them.
   *
   * @param value - How many.
   * @returns The number and its words.
   */
  const letInOf = (value: number): readonly [string, string] => [
    whole.format(value),
    t('firewall.tiles.unitLetIn', {
      count: value,
      defaultValue_one: 'let in',
      defaultValue_other: 'let in',
    }),
  ];

  /**
   * A bucket's stopped, and the word for them.
   *
   * @param value - How many.
   * @returns The number and its word.
   */
  const stoppedOf = (value: number): readonly [string, string] => [
    whole.format(value),
    t('firewall.tiles.unitStopped', {
      count: value,
      defaultValue_one: 'stopped',
      defaultValue_other: 'stopped',
    }),
  ];

  const lan = splitCount(Math.round(totals.lan * progress));

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(250px,100%),1fr))] gap-3.5">
      {tile({
        kind: 'lan',
        label: t('firewall.tiles.lan', 'Your network'),
        icon: 'house',
        tone: TRAFFIC_TONE.lan,
        value: lan.value,
        unit: lan.unit,
        line: tileLine(totals.lan, totals.previousLan),
        values: series.map((bar) => bar.lan),
        formatValue: connectionsOf,
      })}
      {tile({
        kind: 'in',
        label: t('firewall.tiles.letIn', 'Let in from the internet'),
        icon: 'shield-check',
        tone: TRAFFIC_TONE.in,
        value: whole.format(Math.round(totals.letIn * progress)),
        line: tileLine(totals.letIn, totals.previousLetIn),
        values: series.map((bar) => bar.letIn),
        formatValue: letInOf,
      })}
      {tile({
        kind: 'out',
        label: t('firewall.tiles.out', 'Going out'),
        icon: 'arrow-up-right',
        tone: TRAFFIC_TONE.out,
        value: whole.format(Math.round(totals.out * progress)),
        line: tileLine(totals.out, totals.previousOut),
        values: series.map((bar) => bar.out),
        formatValue: connectionsOf,
      })}
      {tile({
        kind: 'stopped',
        label: t('firewall.tiles.stopped', 'Stopped'),
        icon: 'shield-x',
        tone: TRAFFIC_TONE.stop,
        value: whole.format(Math.round(totals.stopped * progress)),
        line: tileLine(totals.stopped, totals.previousStopped),
        values: series.map((bar) => bar.stopped),
        formatValue: stoppedOf,
      })}
    </div>
  );
}
