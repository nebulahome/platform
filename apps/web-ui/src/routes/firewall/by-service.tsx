/**
 * By service (board FW-Page): which part of Nebula each connection was for, and a last grey row for the
 * computer's other programs - only counted, never listed, never blocked (U16).
 */
import { useTranslation } from 'react-i18next';

import type { FirewallSummary } from '@nebulahome/contracts';
import { AppIcon, cn, type UiIconId } from '@nebulahome/ui';

import { serviceName } from '@/firewall/firewall-text';
import { shortCount } from '@/lib/format-count';

import { FirewallCard } from './firewall-ui';

/** The parts that only go out. */
const OUT_ONLY = new Set(['integrations', 'updates', 'cloud', 'certificates', 'backup']);

/** A part's look: its icon, its chip and its bar. */
type Look = { readonly icon: UiIconId; readonly chip: string; readonly bar: string };

/**
 * A part of Nebula's icon and colour.
 *
 * @param service - The part.
 * @returns Its icon and its classes.
 */
function lookOf(service: string): Look {
  if (service.startsWith('container:'))
    return { icon: 'container', chip: 'bg-tag-violet/12 text-tag-violet', bar: 'bg-tag-violet' };
  if (service.startsWith('package:'))
    return { icon: 'package', chip: 'bg-tag-pink/12 text-tag-pink', bar: 'bg-tag-pink' };
  switch (service) {
    case 'web':
      return { icon: 'monitor', chip: 'bg-primary/12 text-primary', bar: 'bg-primary' };
    case 'mqtt':
      return { icon: 'radio-tower', chip: 'bg-tag-teal/12 text-tag-teal', bar: 'bg-tag-teal' };
    case 'integrations':
      return { icon: 'cpu', chip: 'bg-tag-blue/12 text-tag-blue', bar: 'bg-tag-blue' };
    case 'updates':
    case 'cloud':
      return { icon: 'cloud', chip: 'bg-tag-cyan/12 text-tag-cyan', bar: 'bg-tag-cyan' };
    case 'other':
      return {
        icon: 'server',
        chip: 'border border-dashed border-border-strong text-foreground-subtle',
        bar: 'bg-border-strong',
      };
    default:
      return { icon: 'network', chip: 'bg-tag-indigo/12 text-tag-indigo', bar: 'bg-tag-indigo' };
  }
}

/**
 * Renders the card.
 *
 * @param props - The period.
 * @param props.summary - Its parts of Nebula.
 * @returns The card.
 */
export function ByService(props: { readonly summary: FirewallSummary }) {
  const { t } = useTranslation();
  // The other programs last, whatever their count: they are not Nebula.
  const services = [
    ...props.summary.services.filter((each) => each.service !== 'other'),
    ...props.summary.services.filter((each) => each.service === 'other'),
  ];
  const max = Math.max(1, ...services.map((each) => each.connections));
  if (services.length === 0) return null;

  return (
    <FirewallCard
      title={t('firewall.services.title', 'By service')}
      sub={t(
        'firewall.services.sub',
        'Which part of Nebula each connection was for. Other programs on this computer are only counted: never listed, never blocked.',
      )}
    >
      <div className="mt-3 border-t border-border">
        {services.map((each, index) => {
          const isOther = each.service === 'other';
          const look = lookOf(each.service);
          const where = isOther
            ? t('firewall.services.otherNote', 'not Nebula · counted only')
            : each.service.startsWith('container:')
              ? `${t('firewall.services.container', 'container')}${each.ports.length > 0 ? ` · ${each.ports.join(' · ')}` : ''}`
              : OUT_ONLY.has(each.service) || each.ports.length === 0
                ? t('firewall.services.out', 'out')
                : each.ports.join(' · ');
          return (
            <div
              key={each.service}
              className={cn(
                'grid grid-cols-[minmax(200px,1fr)_minmax(120px,1.6fr)_80px] items-center gap-4 px-5 py-3',
                index > 0 && 'border-t border-border',
              )}
            >
              <span className="flex min-w-0 items-center gap-3">
                <span
                  className={cn(
                    'inline-flex size-8 shrink-0 items-center justify-center rounded-[9px]',
                    look.chip,
                  )}
                >
                  <AppIcon id={look.icon} className="size-4" />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className={cn(
                      'truncate text-ui',
                      isOther ? 'text-foreground-muted' : 'text-foreground',
                    )}
                  >
                    {serviceName(each.service)}
                  </span>
                  <span className="font-mono text-[11.5px] text-foreground-subtle">{where}</span>
                </span>
              </span>
              <span className="flex h-2 overflow-hidden rounded-[3px] bg-well">
                <span
                  className={cn('rounded-[3px]', look.bar, !isOther && 'opacity-85')}
                  /* eslint-disable-next-line react/forbid-dom-props -- the bar's length is the count itself. */
                  style={{ width: `${((each.connections / max) * 100).toFixed(1)}%` }}
                />
              </span>
              <span
                className={cn(
                  'text-right font-mono text-ui-sm',
                  isOther ? 'text-foreground-muted' : 'text-foreground',
                )}
              >
                {shortCount(each.connections)}
              </span>
            </div>
          );
        })}
      </div>
    </FirewallCard>
  );
}
