/**
 * The four tiles at the top of the firewall page (board FW-Page): connections, data, let in from the internet,
 * stopped. Each with its number and a sparkline of the period.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallSummary } from '@nebulahome/contracts';
import { AppIcon, cn, type UiIconId } from '@nebulahome/ui';

import { formatBytes } from '@/lib/format-bytes';
import { shortCount } from '@/lib/format-count';
import { useEntrance } from '@/lib/use-entrance';

import { Sparkline, sparkOf, TONE_CLASS, TRAFFIC_TONE, type TrafficTone } from './firewall-ui';

/**
 * One tile.
 *
 * @param props - The tile.
 * @param props.label - What it counts.
 * @param props.icon - Its icon.
 * @param props.tone - Its colour.
 * @param props.value - The number, written.
 * @param props.unit - The unit after it.
 * @param props.values - The sparkline.
 * @param props.sub - The line under the number.
 * @returns The tile.
 */
function Tile(props: {
  readonly label: string;
  readonly icon: UiIconId;
  readonly tone: TrafficTone;
  readonly value: string;
  readonly unit?: string | undefined;
  readonly values: readonly number[];
  readonly sub: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3.5 rounded-card border border-border bg-surface px-4.5 pt-4.5 pb-4 shadow-edge">
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-chip',
            TONE_CLASS[props.tone].soft,
            TONE_CLASS[props.tone].text,
          )}
        >
          <AppIcon id={props.icon} className="size-3.75" />
        </span>
        <span className="text-ui-sm text-foreground-muted">{props.label}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <span className="inline-flex min-w-0 items-baseline gap-1.5">
          <span className="font-mono text-[32px] leading-none tracking-[-0.04em] text-foreground tabular-nums">
            {props.value}
          </span>
          {props.unit === undefined ? null : (
            <span className="font-mono text-ui text-foreground-subtle">{props.unit}</span>
          )}
        </span>
        <Sparkline values={props.values} tone={TRAFFIC_TONE[props.tone]} />
      </div>
      <span className="text-caption text-foreground-subtle">{props.sub}</span>
    </div>
  );
}

/**
 * A number in a tile: short, its unit apart (`48.2` `k`).
 *
 * @param count - The number.
 * @returns The number and its unit.
 */
function splitCount(count: number): { value: string; unit?: string } {
  const text = shortCount(count);
  const match = /^([\d.,]+)\s*([^\d.,\s]+)$/.exec(text);
  return match?.[1] !== undefined && match[2] !== undefined
    ? { value: match[1], unit: match[2] }
    : { value: text };
}

/**
 * Renders the tiles.
 *
 * @param props - What the period saw.
 * @param props.summary - The summary.
 * @param props.hasBytes - Whether the computer measures bytes.
 * @returns The tiles.
 */
export function FirewallTiles(props: {
  readonly summary: FirewallSummary;
  readonly hasBytes: boolean;
}) {
  const { t } = useTranslation();
  const { totals, series } = props.summary;
  const connections = totals.lan + totals.letIn + totals.stopped + totals.out;
  // The numbers count up from zero as the page arrives (board FW-Motion).
  const progress = useEntrance();
  const change =
    totals.previousConnections > 0
      ? Math.round(((connections - totals.previousConnections) / totals.previousConnections) * 100)
      : null;
  const bytes = formatBytes(totals.bytesIn).split(' ');
  const total = splitCount(Math.round(connections * progress));

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(250px,100%),1fr))] gap-3.5">
      <Tile
        label={t('firewall.tiles.connections', 'Connections')}
        icon="activity"
        tone="lan"
        value={total.value}
        unit={total.unit}
        values={sparkOf(series.map((bar) => bar.lan + bar.letIn + bar.stopped + bar.out))}
        sub={
          <>
            {change === null ? null : (
              <>
                <span className={change >= 0 ? 'text-success' : 'text-foreground-muted'}>
                  {change >= 0
                    ? t('firewall.tiles.more', '{{n}}% more', { n: change })
                    : t('firewall.tiles.fewer', '{{n}}% fewer', { n: -change })}
                </span>{' '}
                {t('firewall.tiles.thanBefore', 'than the period before')} ·{' '}
              </>
            )}
            {t('firewall.tiles.inside', '{{n}} inside your network', { n: shortCount(totals.lan) })}
          </>
        }
      />
      <Tile
        label={t('firewall.tiles.data', 'Data')}
        icon="arrow-up-down"
        tone="in"
        value={props.hasBytes ? (bytes[0] ?? '0') : '–'}
        unit={props.hasBytes ? bytes[1] : undefined}
        values={props.hasBytes ? sparkOf(series.map((bar) => bar.bytesIn)) : [0, 0]}
        sub={
          props.hasBytes ? (
            <>
              {t('firewall.tiles.received', 'Received')} ·{' '}
              <span className="text-foreground-muted">{formatBytes(totals.bytesOut)}</span>{' '}
              {t('firewall.tiles.sent', 'sent')}
            </>
          ) : (
            t('firewall.tiles.notMeasured', 'Not measured on this computer')
          )
        }
      />
      <Tile
        label={t('firewall.tiles.letIn', 'Let in from the internet')}
        icon="shield-check"
        tone="in"
        value={Math.round(totals.letIn * progress).toLocaleString()}
        values={sparkOf(series.map((bar) => bar.letIn))}
        sub={
          totals.letIn === 0
            ? t('firewall.tiles.nobodyTried', 'Nobody outside has connected')
            : t(
                'firewall.tiles.letInFrom',
                'From {{addresses}} addresses in {{countries}} countries',
                {
                  addresses: totals.addressesIn,
                  countries: totals.countriesIn,
                },
              )
        }
      />
      <Tile
        label={t('firewall.tiles.stopped', 'Stopped')}
        icon="shield-x"
        tone="stop"
        value={Math.round(totals.stopped * progress).toLocaleString()}
        values={sparkOf(series.map((bar) => bar.stopped))}
        sub={
          totals.stopped === 0
            ? t('firewall.tiles.rulesReady', 'Rules are ready for when it happens')
            : t(
                'firewall.tiles.stoppedFrom',
                'From {{addresses}} addresses in {{countries}} countries',
                {
                  addresses: totals.addressesStopped,
                  countries: totals.countriesStopped,
                },
              )
        }
      />
    </div>
  );
}
