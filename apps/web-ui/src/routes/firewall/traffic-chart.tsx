/**
 * Traffic (board FW-Page): a bar per stretch of the period. Above the line what got through - let in, going out,
 * and your network when asked - below it what was stopped. In Data, what came in above and what went out below.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallSummary } from '@nebulahome/contracts';
import { cn, Segmented } from '@nebulahome/ui';

import { dateTimeFormat } from '@/i18n/formatters';
import { formatBytes } from '@/lib/format-bytes';
import { shortCount } from '@/lib/format-count';

import {
  FirewallCard,
  LegendChip,
  TONE_CLASS,
  ToneDot,
  TRAFFIC_TONE,
  type TrafficTone,
} from './firewall-ui';

/** The chart's size, in its own units: the bars above the line and below. */
const W = 1000;
const UP = 150;
const DOWN = 62;
const H = UP + DOWN;

/** How many labels the time axis carries. */
const LABELS = 6;

/**
 * Renders the chart.
 *
 * @param props - The period.
 * @param props.summary - Its bars.
 * @param props.hasBytes - Whether the computer measures bytes; without, Data says so.
 * @returns The card.
 */
export function TrafficChart(props: {
  readonly summary: FirewallSummary;
  readonly hasBytes: boolean;
}) {
  const { t } = useTranslation();
  const { summary } = props;
  const [mode, setMode] = useState<'connections' | 'data'>('connections');
  const [isLanShown, setLanShown] = useState(false);
  const [hoverAt, setHoverAt] = useState<number | null>(null);
  const bars = summary.series;
  const count = Math.max(1, bars.length);
  const step = W / count;
  const isDaily = summary.bucketSeconds >= 86_400;
  const format = dateTimeFormat(
    isDaily
      ? { day: 'numeric', month: 'short' }
      : summary.bucketSeconds >= 6 * 3600
        ? { weekday: 'short', hour: '2-digit' }
        : { hour: '2-digit', minute: '2-digit' },
  );
  /**
   * How long one bar is, in words.
   *
   * @param minutes - Its width.
   * @returns "Every 30 minutes", "Every 6 hours", "Every day".
   */
  const stretch = (minutes: number): string =>
    minutes >= 1440
      ? t('firewall.traffic.everyDay', 'Every day')
      : minutes >= 60
        ? t('firewall.traffic.everyHours', 'Every {{n}} hours', { n: minutes / 60 })
        : t('firewall.traffic.everyMinutes', 'Every {{n}} minutes', { n: minutes });
  const every = stretch(summary.bucketSeconds / 60);

  /**
   * What a bar stacks above the line.
   *
   * @param index - The bar.
   * @returns Each value and its colour, bottom first.
   */
  const upOf = (index: number): [number, TrafficTone][] => {
    const bar = bars[index];
    if (!bar) return [];
    return mode === 'connections'
      ? [
          ...(isLanShown ? [[bar.lan, 'lan'] as [number, TrafficTone]] : []),
          [bar.letIn, 'in'],
          [bar.out, 'out'],
        ]
      : [[bar.bytesIn, 'in']];
  };
  /**
   * What a bar shows below the line.
   *
   * @param index - The bar.
   * @returns The value.
   */
  const downOf = (index: number): number => {
    const bar = bars[index];
    if (!bar) return 0;
    return mode === 'connections' ? bar.stopped : bar.bytesOut;
  };
  const indexes = [...bars.keys()];
  const maxUp = Math.max(
    1,
    ...indexes.map((index) => upOf(index).reduce((sum, [value]) => sum + value, 0)),
  );
  const maxDown = Math.max(1, ...indexes.map((index) => downOf(index)));
  const isEmpty = mode === 'data' && !props.hasBytes;

  const hovered = hoverAt === null ? undefined : bars[hoverAt];
  const hoverX = hoverAt === null ? 0 : hoverAt * step + step / 2;

  return (
    <FirewallCard
      title={t('firewall.traffic.title', 'Traffic')}
      sub={
        mode === 'connections'
          ? t(
              'firewall.traffic.subConnections',
              '{{every}}. Above the line what got through, below what was stopped.',
              { every },
            )
          : t(
              'firewall.traffic.subData',
              '{{every}}, Nebula’s traffic only. Above the line received, below sent.',
              { every },
            )
      }
      right={
        <Segmented
          label={t('firewall.traffic.show', 'Show')}
          size="compact"
          value={mode}
          options={[
            { value: 'connections', label: t('firewall.traffic.connections', 'Connections') },
            { value: 'data', label: t('firewall.traffic.data', 'Data') },
          ]}
          onChange={setMode}
        />
      }
    >
      <div className="flex flex-wrap gap-1 px-3.5 pt-3">
        {mode === 'connections' ? (
          <>
            <LegendChip
              label={t('firewall.legend.lan', 'Your network')}
              count={shortCount(summary.totals.lan)}
              tone="lan"
              isOn={isLanShown}
              onToggle={() => {
                setLanShown(!isLanShown);
              }}
            />
            <LegendChip
              label={t('firewall.legend.letIn', 'Let in')}
              count={summary.totals.letIn.toLocaleString()}
              tone="in"
              isOn
            />
            <LegendChip
              label={t('firewall.legend.out', 'Going out')}
              count={summary.totals.out.toLocaleString()}
              tone="out"
              isOn
            />
            <LegendChip
              label={t('firewall.legend.stopped', 'Stopped')}
              count={summary.totals.stopped.toLocaleString()}
              tone="stop"
              isOn
            />
          </>
        ) : (
          <>
            <LegendChip
              label={t('firewall.traffic.received', 'Received')}
              count={formatBytes(summary.totals.bytesIn)}
              tone="in"
              isOn
            />
            <LegendChip
              label={t('firewall.traffic.sent', 'Sent')}
              count={formatBytes(summary.totals.bytesOut)}
              tone="out"
              isOn
            />
          </>
        )}
      </div>
      <div className="relative mx-5 mt-3.5 mb-3 pb-1">
        {isEmpty ? (
          <div className="flex h-53 items-center justify-center text-ui-sm text-foreground-subtle">
            {t('firewall.traffic.notMeasured', 'Data is not measured on this computer')}
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${String(W)} ${String(H)}`}
            width="100%"
            height={H}
            preserveAspectRatio="none"
            role="img"
            aria-label={t('firewall.traffic.label', 'Traffic over the period')}
            className="block"
            onMouseLeave={() => {
              setHoverAt(null);
            }}
            onMouseMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const index = Math.floor(((event.clientX - rect.left) / rect.width) * count);
              setHoverAt(Math.max(0, Math.min(count - 1, index)));
            }}
          >
            {[0.33, 0.66].map((f) => (
              <line
                key={f}
                x1={0}
                x2={W}
                y1={UP - f * (UP - 8)}
                y2={UP - f * (UP - 8)}
                stroke="var(--color-border)"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <line
              x1={0}
              x2={W}
              y1={UP + 1}
              y2={UP + 1}
              stroke="var(--color-border-strong)"
              vectorEffect="non-scaling-stroke"
            />
            {bars.map((bar, index) => {
              const x = index * step + Math.min(2, step * 0.15);
              const width = Math.max(1, step - Math.min(4, step * 0.3));
              let y = UP;
              const isOn = hoverAt === null || hoverAt === index;
              return (
                <g key={bar.at.getTime()} opacity={isOn ? 1 : 0.82}>
                  {upOf(index).map(([value, tone]) => {
                    const height = (value / maxUp) * (UP - 8);
                    y -= height;
                    return height <= 0 ? null : (
                      <rect
                        key={tone}
                        x={x}
                        y={y}
                        width={width}
                        height={height}
                        rx={1.5}
                        fill={TRAFFIC_TONE[tone]}
                      />
                    );
                  })}
                  {downOf(index) <= 0 ? null : (
                    <rect
                      x={x}
                      y={UP + 2}
                      width={width}
                      height={(downOf(index) / maxDown) * (DOWN - 6)}
                      rx={1.5}
                      fill={mode === 'connections' ? TRAFFIC_TONE.stop : TRAFFIC_TONE.out}
                    />
                  )}
                </g>
              );
            })}
            {hoverAt === null ? null : (
              <line
                x1={hoverX}
                x2={hoverX}
                y1={0}
                y2={H}
                stroke="var(--color-foreground)"
                strokeOpacity={0.35}
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
        )}
        {isEmpty ? null : (
          <>
            <span className="pointer-events-none absolute top-0 left-0 bg-surface pr-1.5 font-mono text-micro text-foreground-subtle">
              {mode === 'connections'
                ? t('firewall.traffic.perBar', '{{n}} per bar', { n: shortCount(maxUp) })
                : formatBytes(maxUp)}
            </span>
            <span
              className={cn(
                'pointer-events-none absolute top-39.5 left-0 bg-surface pr-1.5 font-mono text-micro',
                mode === 'connections' ? TONE_CLASS.stop.text : TONE_CLASS.out.text,
              )}
            >
              {mode === 'connections'
                ? t('firewall.traffic.stoppedBelow', 'stopped ↓')
                : t('firewall.traffic.sentBelow', 'sent ↓')}
            </span>
          </>
        )}
        <div className="relative mt-1.5 h-4.5">
          {bars.map((bar, index) =>
            index % Math.max(1, Math.round(count / LABELS)) ===
            Math.floor(Math.max(1, Math.round(count / LABELS)) / 2) ? (
              <span
                key={bar.at.getTime()}
                className="absolute -translate-x-1/2 font-mono text-micro whitespace-nowrap text-foreground-subtle"
                /* eslint-disable-next-line react/forbid-dom-props -- the label sits under its bar. */
                style={{ left: `${(((index * step + step / 2) / W) * 100).toFixed(2)}%` }}
              >
                {format.format(bar.at)}
              </span>
            ) : null,
          )}
        </div>
        {hovered === undefined || isEmpty ? null : (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-1.5 z-2 flex w-50 flex-col gap-1.75 rounded-tile border border-border-strong bg-surface-raised px-3.25 py-2.75 shadow-popover"
            /* eslint-disable-next-line react/forbid-dom-props -- the tooltip follows the bar under the pointer. */
            style={
              hoverX / W > 0.7
                ? { right: `${((1 - hoverX / W) * 100).toFixed(2)}%`, marginRight: 12 }
                : { left: `${((hoverX / W) * 100).toFixed(2)}%`, marginLeft: 12 }
            }
          >
            <span className="font-mono text-caption text-foreground-subtle">
              {format.format(hovered.at)} –{' '}
              {format.format(new Date(hovered.at.getTime() + summary.bucketSeconds * 1000))}
            </span>
            {mode === 'connections' ? (
              <>
                {isLanShown ? (
                  <TipLine
                    tone="lan"
                    label={t('firewall.legend.lan', 'Your network')}
                    value={hovered.lan.toLocaleString()}
                  />
                ) : null}
                <TipLine
                  tone="in"
                  label={t('firewall.legend.letIn', 'Let in')}
                  value={hovered.letIn.toLocaleString()}
                />
                <TipLine
                  tone="out"
                  label={t('firewall.legend.out', 'Going out')}
                  value={hovered.out.toLocaleString()}
                />
                <TipLine
                  tone="stop"
                  label={t('firewall.legend.stopped', 'Stopped')}
                  value={hovered.stopped.toLocaleString()}
                />
              </>
            ) : (
              <>
                <TipLine
                  tone="in"
                  label={t('firewall.traffic.received', 'Received')}
                  value={formatBytes(hovered.bytesIn)}
                />
                <TipLine
                  tone="out"
                  label={t('firewall.traffic.sent', 'Sent')}
                  value={formatBytes(hovered.bytesOut)}
                />
              </>
            )}
          </div>
        )}
      </div>
    </FirewallCard>
  );
}

/**
 * One line of the tooltip.
 *
 * @param props - The line.
 * @param props.tone - Its colour.
 * @param props.label - What it counts.
 * @param props.value - The value, written.
 * @returns The line.
 */
function TipLine(props: {
  readonly tone: TrafficTone;
  readonly label: string;
  readonly value: string;
}) {
  return (
    <span className="flex items-center gap-2 text-caption text-foreground-muted">
      <ToneDot tone={props.tone} />
      <span className="grow">{props.label}</span>
      <span className="font-mono text-foreground">{props.value}</span>
    </span>
  );
}
