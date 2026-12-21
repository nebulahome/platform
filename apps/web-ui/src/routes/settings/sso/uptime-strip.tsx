/**
 * Reachability history strip for SSO health buckets.
 *
 * Displays either the 18-bar rolled-up mini strip on the SSO Overview (`size="mini"`) or the
 * 72-bar 24-hour strip on SSO Activity (`size="full"`). Each sample sits in the slot of the clock
 * window it covers, the last slot being now's, so a gap in the samples (Nebula was off) stays a
 * gap at its time. The strip is one picture with one label; a bar's hover title gives its detail.
 */
import { useTranslation } from 'react-i18next';

import {
  SSO_HEALTH_ACTIVITY_BARS,
  SSO_HEALTH_BUCKET_SECONDS,
  SSO_HEALTH_OVERVIEW_BARS,
  type SsoHealthSample,
  type SsoHealthStatus,
} from '@nebulahome/contracts';
import { cn } from '@nebulahome/ui';

import { formatShortTime } from '@/routes/settings/sso/sso-helpers';

/** Props accepted by {@link UptimeStrip}. */
export type UptimeStripProps = {
  /** Reachability buckets, in any order. */
  readonly buckets: readonly SsoHealthSample[];

  /** Compact 18-bar overview strip or full 72-bar 24-hour strip. */
  readonly size: 'mini' | 'full';

  /** What the strip says, read out in its place. */
  readonly label?: string;

  /** The moment the last slot holds; now when not given. */
  readonly now?: Date;

  /** Extra layout classes. */
  readonly className?: string;
};

/** Token fill classes for each reachability state. */
const BAR_TONES: Readonly<Record<SsoHealthStatus, string>> = {
  up: 'bg-success/70',
  degraded: 'bg-warning',
  down: 'bg-danger',
};

/** How long one full-strip slot covers: one health bucket. */
export const FULL_SLOT_MS = SSO_HEALTH_BUCKET_SECONDS * 1_000;

/** How long one mini-strip slot covers: the 24 hours over its bars. */
export const MINI_SLOT_MS = (SSO_HEALTH_ACTIVITY_BARS * FULL_SLOT_MS) / SSO_HEALTH_OVERVIEW_BARS;

/**
 * Puts each sample in the slot of the clock window it covers; the last slot is now's.
 *
 * @param samples - Server-provided samples.
 * @param now - The moment the last slot holds.
 * @param slotMs - How long one slot covers.
 * @param count - How many slots.
 * @returns The slots, oldest first, null where no sample was taken.
 */
export function placeBySlot(
  samples: readonly SsoHealthSample[],
  now: Date,
  slotMs: number,
  count: number,
): (SsoHealthSample | null)[] {
  const slots: (SsoHealthSample | null)[] = Array.from({ length: count }, () => null);
  const lastStart = Math.floor(now.getTime() / slotMs) * slotMs;

  for (const sample of samples) {
    const start = Math.floor(new Date(sample.bucketAt).getTime() / slotMs) * slotMs;
    const index = count - 1 - (lastStart - start) / slotMs;

    if (index >= 0 && index < count) {
      slots[index] = sample;
    }
  }

  return slots;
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
  const isMini = size === 'mini';
  const slots = placeBySlot(
    buckets,
    props.now ?? new Date(),
    isMini ? MINI_SLOT_MS : FULL_SLOT_MS,
    isMini ? SSO_HEALTH_OVERVIEW_BARS : SSO_HEALTH_ACTIVITY_BARS,
  );
  const defaultLabel = isMini
    ? t('settings.sso.health.miniLabel', 'Recent SSO reachability')
    : t('settings.sso.health.fullLabel', 'SSO reachability over the last 24 hours');

  /**
   * Builds the hover copy for one reachability bucket.
   *
   * @param sample - Bucket data, or null when no probe ran.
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

    return sample.latencyMs === null
      ? t('settings.sso.health.tooltip', '{{time}} · {{status}}', { time, status: statusLabel })
      : t('settings.sso.health.tooltipLatency', '{{time}} · {{status}} ({{latency}} ms)', {
          time,
          status: statusLabel,
          latency: sample.latencyMs,
        });
  };

  return (
    <div
      role="img"
      aria-label={props.label ?? defaultLabel}
      className={cn(
        'flex items-end',
        isMini ? 'h-3.5 gap-[1.5px]' : 'h-7 w-full gap-px sm:gap-0.5',
        className,
      )}
    >
      {slots.map((sample, index) => (
        <span
          // eslint-disable-next-line react/no-array-index-key -- slots are fixed positions in time
          key={index}
          title={isMini ? undefined : describe(sample)}
          className={cn(
            'block',
            isMini ? 'h-3.5 w-[3px] rounded-[1px]' : 'h-7 min-w-0 flex-1 rounded-[2px]',
            sample === null ? 'bg-border-strong/60' : BAR_TONES[sample.status],
          )}
        />
      ))}
    </div>
  );
}
