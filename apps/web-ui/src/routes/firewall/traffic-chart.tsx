/**
 * Traffic (board FW-Page): a bar per stretch of the period. Above the line what got through - let in, going out,
 * and your network when the page is filtered on it - below it what was stopped. In Data, what came in above and
 * what went out below. Connections or Data is the chart's own; the page's filters narrow its bars. At its foot,
 * the parts of Nebula as pills: a click filters the page on one (the other programs are only counted).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallSummary } from '@nebulahome/contracts';
import { AppIcon, cn, GroupLabel, Segmented } from '@nebulahome/ui';

import { serviceName } from '@/firewall/firewall-text';
import { toggled, type FirewallFilters } from '@/firewall/page-filters';
import { dateTimeFormat } from '@/i18n/formatters';
import { formatBytes } from '@/lib/format-bytes';
import { shortCount } from '@/lib/format-count';

import { FirewallCard, TONE_CLASS, ToneDot, TRAFFIC_TONE, type TrafficTone } from './firewall-ui';
import { lookOf } from './service-look';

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
 * @param props.filters - The page's filters: your network is drawn when they pick it.
 * @param props.onFilters - Changes them: a service pill.
 * @param props.all - The whole period: the service pills and their counts.
 * @returns The card.
 */
export function TrafficChart(props: {
  readonly summary: FirewallSummary;
  readonly hasBytes: boolean;
  readonly filters: FirewallFilters;
  readonly onFilters: (changes: Partial<FirewallFilters>) => void;
  readonly all: FirewallSummary | undefined;
}) {
  const { t } = useTranslation();
  const { summary } = props;
  const [mode, setMode] = useState<'connections' | 'data'>('connections');
  // Your network would flatten the rest: drawn only when the page is filtered on it.
  const isLanShown = props.filters.kind.includes('lan');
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
      <ServicePills
        summary={props.all ?? summary}
        chosen={props.filters.service}
        onToggle={(service, isOn) => {
          props.onFilters({ service: toggled(props.filters.service, service, isOn) });
        }}
      />
    </FirewallCard>
  );
}

/**
 * The parts of Nebula, as pills at the foot of the card: a click filters the page on one. The computer's other
 * programs come last, dashed: only counted, never listed, so never a filter (U16).
 *
 * @param props - The pills.
 * @param props.summary - The whole period's parts.
 * @param props.chosen - The parts the page is filtered on.
 * @param props.onToggle - Filters on a part, or stops.
 * @returns The row, or nothing.
 */
function ServicePills(props: {
  readonly summary: FirewallSummary;
  readonly chosen: readonly string[];
  readonly onToggle: (service: string, isOn: boolean) => void;
}) {
  const { t } = useTranslation();
  // The other programs last, whatever their count: they are not Nebula.
  const services = [
    ...props.summary.services.filter((each) => each.service !== 'other'),
    ...props.summary.services.filter((each) => each.service === 'other'),
  ];
  if (services.length === 0) return null;

  return (
    <div className="mx-5 mb-4 flex flex-col gap-2.5 border-t border-border pt-3.5">
      <GroupLabel>{t('firewall.traffic.byService', 'By service · click one to filter')}</GroupLabel>
      <div className="flex flex-wrap gap-2">
        {services.map((each) => {
          const look = lookOf(each.service);
          const isOther = each.service === 'other';
          const isOn = props.chosen.includes(each.service);
          const inner = (
            <>
              <span
                className={cn(
                  'inline-flex size-6 shrink-0 items-center justify-center rounded-full',
                  isOther ? undefined : look.chip,
                )}
              >
                <AppIcon id={look.icon} size={13} className={isOther ? look.text : undefined} />
              </span>
              {isOther
                ? t('firewall.traffic.otherPrograms', 'Other programs')
                : serviceName(each.service)}
              <span className="font-mono text-caption text-foreground-muted">
                {shortCount(each.connections)}
              </span>
            </>
          );
          return isOther ? (
            <span
              key={each.service}
              title={t(
                'firewall.traffic.otherNote',
                'Other programs on this computer: counted, never listed, never blocked',
              )}
              className="inline-flex h-8.5 items-center gap-2 rounded-pill border border-dashed border-border-strong pr-3 pl-1.5 text-ui-sm whitespace-nowrap text-foreground-subtle"
            >
              {inner}
            </span>
          ) : (
            <button
              key={each.service}
              type="button"
              aria-pressed={isOn}
              onClick={() => {
                props.onToggle(each.service, !isOn);
              }}
              className={cn(
                'inline-flex h-8.5 items-center gap-2 rounded-pill border pr-3 pl-1.5 text-ui-sm whitespace-nowrap transition-colors',
                isOn
                  ? 'border-primary bg-primary-soft text-foreground'
                  : 'border-border-strong bg-surface-raised text-foreground hover:bg-surface-high',
              )}
            >
              {inner}
            </button>
          );
        })}
      </div>
    </div>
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
