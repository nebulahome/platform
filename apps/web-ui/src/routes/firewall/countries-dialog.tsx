/**
 * Every country of the period (board FW-All-Countries): a search, three orders and a table. A click picks the
 * country on the map.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallOverview, FirewallSummary } from '@nebulahome/contracts';
import { AppIcon, Button, cn, Modal, Segmented, TextField } from '@nebulahome/ui';

import { collator } from '@/i18n/formatters';
import { regionName } from '@/lib/region-names';

import { CountryCode, TONE_CLASS, ToneDot, type TrafficTone } from './firewall-ui';

/** The orders of the table. */
type Order = 'connections' | 'stopped' | 'name';

/**
 * Renders the dialog.
 *
 * @param props - The period's countries.
 * @param props.summary - The summary.
 * @param props.overview - Which countries the rule admits.
 * @param props.periodText - The period, written.
 * @param props.onPick - Picks a country on the map.
 * @param props.onClose - Closes the dialog.
 * @returns The dialog.
 */
export function CountriesDialog(props: {
  readonly summary: FirewallSummary;
  readonly overview: FirewallOverview;
  readonly periodText: string;
  readonly onPick: (code: string) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const [order, setOrder] = useState<Order>('connections');
  const [search, setSearch] = useState('');
  const admitted = new Set(props.overview.internet === 'countries' ? props.overview.countries : []);
  const sorter = collator();
  const query = search.trim().toLowerCase();
  const rows = props.summary.countries
    .map((each) => ({ ...each, name: regionName(each.country) }))
    .filter(
      (each) =>
        query === '' ||
        each.name.toLowerCase().includes(query) ||
        each.country.toLowerCase() === query,
    )
    .sort((a, b) =>
      order === 'name'
        ? sorter.compare(a.name, b.name)
        : order === 'stopped'
          ? b.stopped - a.stopped
          : b.letIn + b.stopped + b.out - (a.letIn + a.stopped + a.out),
    );
  const max = Math.max(
    1,
    ...props.summary.countries.map((each) => each.letIn + each.stopped + each.out),
  );

  /**
   * A number of the table, a dash for none.
   *
   * @param value - The number.
   * @param tone - Its colour.
   * @returns The cell.
   */
  const cell = (value: number, tone: TrafficTone) => (
    <span
      className={cn(
        'text-right font-mono text-ui-sm',
        value > 0 ? TONE_CLASS[tone].text : 'text-foreground-disabled',
      )}
    >
      {value > 0 ? value.toLocaleString() : '–'}
    </span>
  );

  return (
    <Modal
      isOpen
      onClose={props.onClose}
      size="large"
      layout="card"
      lead={
        <span className="inline-flex size-11 items-center justify-center rounded-tile bg-tag-cyan/12 text-tag-cyan">
          <AppIcon id="globe" className="size-5" />
        </span>
      }
      title={t('firewall.countries.title', 'Countries')}
      description={t('firewall.countries.description', '{{period}} · {{n}} countries', {
        period: props.periodText,
        n: props.summary.countries.length,
      })}
      footer={
        <div className="flex w-full items-center justify-between gap-4">
          <span className="text-ui-sm text-foreground-subtle">
            {t('firewall.countries.hint', 'A click picks the country on the map.')}
          </span>
          <Button variant="ghost" onClick={props.onClose}>
            {t('common.close', 'Close')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField
          label={t('firewall.countries.search', 'Search a country')}
          isLabelHidden
          type="search"
          value={search}
          placeholder={t('firewall.countries.search', 'Search a country')}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label={t('firewall.countries.order', 'Order')}
            size="compact"
            value={order}
            options={[
              { value: 'connections', label: t('firewall.countries.most', 'Most connections') },
              { value: 'stopped', label: t('firewall.countries.mostStopped', 'Most stopped') },
              { value: 'name', label: t('firewall.countries.az', 'A–Z') },
            ]}
            onChange={setOrder}
          />
          <span className="flex items-center gap-3.5 text-caption text-foreground-subtle">
            <span className="inline-flex items-center gap-1.5">
              <ToneDot tone="in" size={6} />
              {t('firewall.legend.letIn', 'Let in')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ToneDot tone="stop" size={6} />
              {t('firewall.legend.stopped', 'Stopped')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ToneDot tone="out" size={6} />
              {t('firewall.legend.out', 'Going out')}
            </span>
          </span>
        </div>
        <div className="overflow-hidden rounded-tile border border-border">
          <div className="grid grid-cols-[minmax(160px,1.4fr)_minmax(80px,1fr)_64px_64px_64px] items-center gap-3.5 px-4 pt-3 pb-2 font-mono text-label text-foreground-subtle uppercase">
            <span>{t('firewall.countries.country', 'Country')}</span>
            <span />
            <span className="text-right">{t('firewall.countries.in', 'In')}</span>
            <span className="text-right">{t('firewall.countries.stop', 'Stop')}</span>
            <span className="text-right">{t('firewall.countries.out', 'Out')}</span>
          </div>
          {rows.length === 0 ? (
            <p className="border-t border-border px-4 py-6 text-center text-ui-sm text-foreground-subtle">
              {t('firewall.countries.none', 'No country matches.')}
            </p>
          ) : (
            rows.map((each) => (
              <button
                key={each.country}
                type="button"
                onClick={() => {
                  props.onPick(each.country);
                }}
                className={cn(
                  'grid w-full grid-cols-[minmax(160px,1.4fr)_minmax(80px,1fr)_64px_64px_64px] items-center gap-3.5 border-t border-border px-4 py-2.5 text-left hover:bg-foreground/3',
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <CountryCode code={each.country} />
                  <span className="truncate text-ui text-foreground">{each.name}</span>
                  {admitted.has(each.country) ? (
                    <span className="inline-flex h-5 items-center rounded-pill bg-primary/14 px-2 text-[11.5px] font-medium text-primary">
                      {t('firewall.countries.allowed', 'Allowed')}
                    </span>
                  ) : null}
                </span>
                <span className="flex h-1.5 gap-px overflow-hidden rounded-[3px] bg-well">
                  {(['in', 'stop', 'out'] as const).map((tone) => {
                    const value =
                      tone === 'in' ? each.letIn : tone === 'stop' ? each.stopped : each.out;
                    return value > 0 ? (
                      <span
                        key={tone}
                        className={cn('min-w-0.75', TONE_CLASS[tone].bg)}
                        /* eslint-disable-next-line react/forbid-dom-props -- a segment's length is its count. */
                        style={{ width: `${((value / max) * 100).toFixed(1)}%` }}
                      />
                    ) : null;
                  })}
                </span>
                {cell(each.letIn, 'in')}
                {cell(each.stopped, 'stop')}
                {cell(each.out, 'out')}
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}
