/**
 * Reachability history strip for SSO health buckets.
 *
 * Displays either the 18-bar rolled-up mini strip on the SSO Overview (`size="mini"`) or the
 * 72-bar 24-hour strip on SSO Activity (`size="full"`). Each bar uses NebulaHome status tokens
 * (`bg-success`, `bg-warning`, `bg-danger`) and exposes bucket time, status, and latency via
 * `Tooltip`.
 */
import { useTranslation } from 'react-i18next';

import {
  SSO_HEALTH_ACTIVITY_BARS,
  SSO_HEALTH_OVERVIEW_BARS,
  type SsoHealthSample,
  type SsoHealthStatus,
} from '@nebulahome/contracts';
import { cn, Tooltip } from '@nebulahome/ui';

import { formatShortTime } from '@/routes/settings/sso/sso-helpers';

/** Props accepted by {@link UptimeStrip}. */
export type UptimeStripProps = {
  /** Ordered reachability buckets (oldest to newest). */
  readonly buckets: readonly SsoHealthSample[];

  /** Compact 18-bar overview strip or full 72-bar 24-hour strip. */
  readonly size: 'mini' | 'full';

  /** Accessible label announcing what the strip measures. */
  readonly label?: string;

  /** Extra layout classes. */
  readonly className?: string;
};

/** Token fill classes for each reachability state. */
const BAR_TONES: Readonly<Record<SsoHealthStatus, string>> = {
  up: 'bg-success/70',
  degraded: 'bg-warning',
  down: 'bg-danger',
};

/**
 * Pads or slices buckets to match the strip's target bar count so the chart always spans cleanly.
 *
 * @param buckets - Server-provided samples (oldest to newest).
 * @param target - Desired bar count (18 or 72).
 * @returns Fixed-length list where missing historical slots are `null`.
 */
function normalizeBuckets(
  buckets: readonly SsoHealthSample[],
  target: number,
): (SsoHealthSample | null)[] {
  if (buckets.length >= target) {
    return buckets.slice(buckets.length - target);
  }

  const padding: (SsoHealthSample | null)[] = Array.from(
    { length: target - buckets.length },
    () => null,
  );

  return [...padding, ...buckets];
}

/**
 * Renders the 18-bar or 72-bar SSO reachability strip.
 *
 * @param props - See {@link UptimeStripProps}.
 * @returns The strip element.
 */
export function UptimeStrip(props: UptimeStripProps) {
  const { t, i18n } = useTranslation();
  const { buckets, size, className } = props;
  const target = size === 'mini' ? SSO_HEALTH_OVERVIEW_BARS : SSO_HEALTH_ACTIVITY_BARS;
  const slots = normalizeBuckets(buckets, target);
  const defaultLabel =
    size === 'mini'
      ? t('settings.sso.health.miniLabel', 'Recent SSO reachability')
      : t('settings.sso.health.fullLabel', 'SSO reachability over the last 24 hours');

  /**
   * Builds the tooltip copy for one reachability bucket.
   *
   * @param sample - Bucket data, or null when no probe ran yet.
   * @returns Localized summary sentence.
   */
  const describe = (sample: SsoHealthSample | null): string => {
    if (sample === null) {
      return t('settings.sso.health.noSample', 'No probe recorded');
    }

    const time = formatShortTime(sample.bucketAt, i18n.language);
    const statusLabel =
      sample.status === 'up'
        ? t('settings.sso.health.statusUp', 'Healthy')
        : sample.status === 'degraded'
          ? t('settings.sso.health.statusDegraded', 'Slow or intermittent')
          : t('settings.sso.health.statusDown', 'Unreachable');

    if (sample.latencyMs !== null) {
      return t('settings.sso.health.tooltipLatency', '{{time}} · {{status}} ({{latency}} ms)', {
        time,
        status: statusLabel,
        latency: sample.latencyMs,
      });
    }

    return t('settings.sso.health.tooltip', '{{time}} · {{status}}', {
      time,
      status: statusLabel,
    });
  };

  return (
    <div
      role="img"
      aria-label={props.label ?? defaultLabel}
      className={cn(
        'flex items-end',
        size === 'mini' ? 'h-3.5 gap-[1.5px]' : 'h-7 w-full gap-0.75',
        className,
      )}
    >
      {slots.map((sample, index) => {
        const key =
          sample === null
            ? `empty-${String(index)}`
            : sample.bucketAt instanceof Date
              ? sample.bucketAt.toISOString()
              : sample.bucketAt;
        const barClass = cn(
          'block border-0 p-0 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary',
          size === 'mini' ? 'h-3.5 w-[3px] rounded-[1px]' : 'h-7 flex-1 rounded-[2px]',
          sample === null ? 'bg-border-strong/60' : BAR_TONES[sample.status],
        );

        if (size === 'mini') {
          return <span key={key} aria-hidden="true" className={barClass} />;
        }

        const label = describe(sample);

        return (
          <Tooltip key={key} text={label} className="text-center">
            <button type="button" aria-label={label} className={barClass} />
          </Tooltip>
        );
      })}
    </div>
  );
}
