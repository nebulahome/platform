/**
 * System › Firewall (HANDOFF_FIREWALL.md §10.1, boards FW-Page, FW-Country, FW-Local, FW-All-Countries, FW-States,
 * FW-Watch): every connection to and from Nebula - its ports, the containers it installed and what it opens.
 *
 * The status line and the notices first, then the tiles, the map, Traffic, the live Activity and the parts of
 * Nebula. Blocked right now comes with the rules (PLAN_FIREWALL.md F5); the address pages with F4.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { FirewallOverview, FirewallPeriod, FirewallSummary } from '@nebulahome/contracts';
import { AppIcon, Button, PageHeader, Segmented } from '@nebulahome/ui';

import { FIREWALL_QUERY_KEYS, fetchFirewallStatus, fetchFirewallSummary } from '@/firewall/api';
import { firewallStanding, periodLabel } from '@/firewall/firewall-text';
import type { ActivityState } from '@/firewall/live-activity';
import { signalled } from '@/lib/signalled';

import { ActivityCard } from './activity-card';
import { AddressDialogHost } from './address-dialog';
import { BlockedNow } from './blocked-now';
import { ByService } from './by-service';
import { CountriesDialog } from './countries-dialog';
import { FirewallMap } from './firewall-map';
import { FirewallNotices } from './firewall-notices';
import { FirewallTiles } from './firewall-tiles';
import { TrafficChart } from './traffic-chart';

/** The periods, in order. */
const PERIODS: readonly FirewallPeriod[] = ['1h', '24h', '7d', '30d'];

/**
 * The page's content, from data already read: the page reads it, the gallery hands it samples.
 *
 * @param props - What to show.
 * @param props.overview - The firewall's state.
 * @param props.summary - The period's summary, while it loads none.
 * @param props.period - The period.
 * @param props.onPeriod - Changes the period.
 * @param props.activity - A list for the Activity card to start from (the gallery).
 * @param props.now - The clock (the gallery).
 * @returns The page.
 */
export function FirewallView(props: {
  readonly overview: FirewallOverview;
  readonly summary: FirewallSummary | undefined;
  readonly period: FirewallPeriod;
  readonly onPeriod: (period: FirewallPeriod) => void;
  readonly activity?: ActivityState;
  readonly now?: () => number;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isCountriesOpen, setCountriesOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const { overview, summary } = props;
  const standing = firewallStanding(overview);
  const hasBytes = overview.netwatch?.hasBytes ?? false;
  const periodText = t('firewall.periodText', 'Last {{period}}', {
    period: periodLabel(props.period),
  });

  return (
    <div className="page-scroll flex min-h-0 min-w-0 grow flex-col gap-5 pt-6 pb-10 *:shrink-0">
      <PageHeader
        title={t('firewall.page.title', 'Firewall')}
        meta={
          <span
            className={
              standing.tone === 'success'
                ? 'inline-flex h-7 items-center gap-2 rounded-pill bg-success-soft px-3 font-sans text-caption font-medium text-success'
                : 'inline-flex h-7 items-center gap-2 rounded-pill bg-warning-soft px-3 font-sans text-caption font-medium text-warning'
            }
          >
            <span className="size-2 rounded-full bg-current" />
            {standing.text}
          </span>
        }
        actions={
          <>
            <Segmented
              label={t('firewall.period.label', 'Period')}
              size="compact"
              value={props.period}
              options={PERIODS.map((each) => ({ value: each, label: periodLabel(each) }))}
              onChange={props.onPeriod}
            />
            <Button variant="ghost" onClick={() => void navigate('/settings/network/firewall')}>
              <AppIcon id="sliders-horizontal" className="size-4" />
              {t('firewall.page.rules', 'Rules')}
            </Button>
          </>
        }
      />
      <p className="-mt-3 text-ui text-foreground-muted">
        {t(
          'firewall.page.lead',
          'Every connection to and from Nebula: its ports, the containers it installed and what it opens.',
        )}
      </p>

      <FirewallNotices overview={overview} />

      {summary === undefined ? null : (
        <>
          <FirewallTiles summary={summary} hasBytes={hasBytes} />
          <FirewallMap
            summary={summary}
            overview={overview}
            periodText={periodText}
            selected={selected}
            onSelect={setSelected}
            onAllCountries={() => {
              setCountriesOpen(true);
            }}
          />
          <TrafficChart summary={summary} hasBytes={hasBytes} />
        </>
      )}

      <ActivityCard initial={props.activity} now={props.now} />

      <BlockedNow />

      {summary === undefined ? null : <ByService summary={summary} />}

      <AddressDialogHost />

      {isCountriesOpen && summary !== undefined ? (
        <CountriesDialog
          summary={summary}
          overview={overview}
          periodText={periodText}
          onClose={() => {
            setCountriesOpen(false);
          }}
          onPick={(code) => {
            setSelected(code);
            setCountriesOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function FirewallPage() {
  const [period, setPeriod] = useState<FirewallPeriod>('24h');
  const status = useQuery({
    queryKey: FIREWALL_QUERY_KEYS.status,
    queryFn: signalled(fetchFirewallStatus),
    refetchInterval: 30_000,
  });
  const summary = useQuery({
    queryKey: [...FIREWALL_QUERY_KEYS.summary, period],
    /**
     * Reads the period chosen.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The summary.
     */
    queryFn: ({ signal }) => fetchFirewallSummary(period, signal),
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });

  if (status.data === undefined) {
    return (
      <div className="page-scroll flex min-h-0 min-w-0 grow flex-col gap-5 pt-6 pb-10 *:shrink-0" />
    );
  }

  return (
    <FirewallView
      overview={status.data}
      summary={summary.data}
      period={period}
      onPeriod={setPeriod}
    />
  );
}
