/**
 * The History tab: what the alias's parts became and who asked (Values), the runs of their
 * actions with their steps (Actions), and the changes to its setup with a Diff of each (Setup), by
 * day, over the period chosen.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  aliasFileEntrySchema,
  diffAliasEntry,
  type AliasActionRun,
  type AliasChange,
  type AliasPartDef,
  type AliasSetupChange,
  type AliasView,
  type StateHistoryPoint,
  type TraceStep,
  type EntityView,
} from '@nebulahome/contracts';
import { AppIcon, Button, Card, Loading, Modal, Segmented, SelectField } from '@nebulahome/ui';

import { dateTimeFormat } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import { commandLabel } from '@/lib/command-choices';
import { formatDuration } from '@/lib/duration';
import { toMessage } from '@/lib/error-message';
import { clockText } from '@/lib/format-time';
import { isWaiting } from '@/lib/is-waiting';
import { aliasReading, formatPartValue, partLabel, partValueOf } from '@/library/alias-model';
import {
  fetchAliasActionRuns,
  fetchAliasSetupHistory,
  fetchStateHistory,
  LIBRARY_QUERY_KEYS,
} from '@/library/api';
import { formatThreshold, type ReadingEntity } from '@/library/reading-format';
import { useCauseNames } from '@/library/use-cause-names';
import { ChangeLine } from '@/routes/library/aliases/change-line';
import { InsetList, InsetRow } from '@/routes/library/inset-list';

/** The periods the tab reads, in days. */
const PERIODS = [1, 7, 30] as const;

/** One row of the tab. */
type Row = {
  readonly at: Date;
  readonly kind: 'value' | 'setup' | 'action';
  readonly part: string;
  readonly change: string;
  readonly origin: string;
  readonly diff?: readonly AliasChange[];

  /** For a run of an action: the run, with its steps. */
  readonly run?: AliasActionRun;
};

/** The glyph of each kind of row. */
const KIND_ICONS = { value: 'activity', setup: 'pencil', action: 'zap' } as const;

/** The columns, shared by the header and the rows. */
const COLUMNS =
  'grid grid-cols-[64px_132px_minmax(0,1fr)_minmax(0,1fr)_160px] items-center gap-3 px-4';

/**
 * The rows of the value changes: one per part that changed, oldest first.
 *
 * @param points - The alias's changes, oldest first.
 * @param defs - Its parts.
 * @param reading - What its own number is written from.
 * @param originOf - Who caused a change, in words.
 * @returns The rows.
 */
export function valueRows(
  points: readonly StateHistoryPoint[],
  defs: readonly AliasPartDef[],
  reading: ReadingEntity,
  originOf: (point: StateHistoryPoint) => string,
): Row[] {
  const rows: Row[] = [];
  const previous = new Map<string, { readonly kept: unknown; readonly said: string }>();

  for (const point of points) {
    for (const def of defs) {
      if (def.kind === 'picture' || def.kind === 'rooms') {
        continue;
      }

      const value = partValueOf(def, point.state);

      if (value === undefined) {
        continue;
      }

      // A change is told by the value, to the hundredth, and written to the digit: between 1234
      // and 1249 W, "1.2 kW" has not moved.
      const kept = typeof value === 'number' ? Math.round(value * 100) / 100 : value;
      const now = { kept, said: formatPartValue(def, kept, reading, formatThreshold) };
      const was = previous.get(def.key);

      if (was !== undefined && was.said !== now.said) {
        rows.push({
          at: point.time,
          kind: 'value',
          part: partLabel(def),
          change: `${was.said} → ${now.said}`,
          origin: originOf(point),
        });
      }

      previous.set(def.key, now);
    }
  }

  return rows;
}

/**
 * A value in a change's words.
 *
 * @param value - The value.
 * @returns It, as text.
 */
function wordOf(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * A setup change in a few words.
 *
 * @param changes - What changed.
 * @param action - Made, changed or imported.
 * @returns The words.
 */
function setupWords(changes: readonly AliasChange[], action: AliasSetupChange['action']): string {
  if (action !== 'update') {
    return action === 'create'
      ? translate('library.aliasPage.created', 'Created')
      : translate('library.aliasPage.imported', 'Imported');
  }

  const source = changes.find((change) => change.path.endsWith('.from'));

  if (source !== undefined && changes.length <= 3) {
    return translate('library.aliasPage.sourceChanged', 'Source {{before}} → {{after}}', {
      before: wordOf(source.before),
      after: wordOf(source.after),
    });
  }

  const code = changes.find((change) => change.path === 'code');

  if (code !== undefined && changes.length === 1) {
    return translate('library.aliasPage.linesChanged', '{{lines}} lines changed', {
      lines: wordOf(code.after),
    });
  }

  return changes.length === 1
    ? (changes[0]?.path ?? '')
    : translate('library.aliasPage.changeCount', {
        count: changes.length,
        defaultValue_one: '{{count}} change',
        defaultValue_other: '{{count}} changes',
      });
}

/**
 * A run of an action in a few words: what started it, and how it went.
 *
 * @param run - The run.
 * @param defs - The alias's parts.
 * @param reading - What its own number is written from.
 * @returns The words.
 */
function runWords(
  run: AliasActionRun,
  defs: readonly AliasPartDef[],
  reading: ReadingEntity,
): string {
  const def = defs.find((each) => each.key === run.part);
  const command = run.when.kind === 'command' ? run.when.command['command'] : undefined;
  const started =
    run.when.kind === 'command'
      ? commandLabel(typeof command === 'string' ? command : '')
      : def === undefined
        ? `${wordOf(run.when.from)} → ${wordOf(run.when.to)}`
        : `${formatPartValue(def, run.when.from, reading, formatThreshold)} → ${formatPartValue(def, run.when.to, reading, formatThreshold)}`;
  const took = run.durationMs === null ? '' : ` · ${formatDuration(run.durationMs)}`;

  return run.result === 'success' ? `${started}${took}` : `${started} · ${run.error ?? run.result}`;
}

/**
 * The History tab.
 *
 * @param props - The alias and its parts.
 * @param props.alias - The alias.
 * @param props.defs - Its parts.
 * @param props.entity - Its entity, once read.
 * @returns The tab.
 */
export function AliasHistoryTab(props: {
  readonly alias: AliasView;
  readonly defs: readonly AliasPartDef[];
  readonly entity: EntityView | undefined;
}) {
  const { t } = useTranslation();
  const { alias, defs, entity } = props;
  const reading = aliasReading(alias.display, entity);
  const [show, setShow] = useState<'all' | 'values' | 'actions' | 'setup'>('all');
  const [days, setDays] = useState<(typeof PERIODS)[number]>(7);
  const [diff, setDiff] = useState<Row | null>(null);
  const [steps, setSteps] = useState<Row | null>(null);
  const causeName = useCauseNames();
  const [openedAt] = useState(Date.now);
  const values = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.history, alias.entityId, 'alias-history', days],
    /**
     * Reads the alias's changes over the period.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the read.
     * @returns The changes.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const to = new Date();
      const from = new Date(to.getTime() - days * 86_400_000);

      return fetchStateHistory({ entityId: alias.entityId, from, to }, signal);
    },
    enabled: show === 'all' || show === 'values',
  });
  const runs = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.aliases, alias.id, 'action-runs', days],
    /**
     * Reads the runs of the alias's actions over the period.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the read.
     * @returns The runs.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      fetchAliasActionRuns(alias.id, days, signal),
    enabled: show === 'all' || show === 'actions',
  });
  const setup = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.aliases, alias.id, 'setup-history', days],
    /**
     * Reads the changes to the alias's setup over the period.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the read.
     * @returns The changes.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      fetchAliasSetupHistory(alias.id, days, signal),
    enabled: show === 'all' || show === 'setup',
  });

  const rows: Row[] = [
    ...(show === 'setup' || show === 'actions'
      ? []
      : valueRows(values.data ?? [], defs, reading, (point) => {
          if (point.context?.type === 'alias') {
            const fn = Object.values(alias.parts).find((part) => part.from === 'code');

            return fn?.from === 'code' ? `${fn.function}()` : causeName(point.context).label;
          }

          // A change nobody asked for is the alias working itself out.
          return causeName(point.context ?? { type: 'alias' }).label;
        })),
    ...(show === 'all' || show === 'actions'
      ? (runs.data ?? []).map((run): Row => {
          const def = defs.find((each) => each.key === run.part);

          return {
            at: run.time,
            kind: 'action',
            part: def === undefined ? run.part : partLabel(def),
            change: runWords(run, defs, reading),
            origin: run.origin.name ?? causeName({ type: 'alias' }).label,
            run,
          };
        })
      : []),
    ...(show === 'values' || show === 'actions'
      ? []
      : (setup.data ?? []).map((change): Row => {
          const before = aliasFileEntrySchema.safeParse(change.before);
          const after = aliasFileEntrySchema.safeParse(change.after);
          const changes = diffAliasEntry(
            before.success ? before.data : null,
            after.success ? after.data : null,
          );
          const part = changes.find((each) => each.path.includes('.'))?.path.split('.')[0];
          const def = defs.find((each) => each.key === part);

          return {
            at: change.at,
            kind: 'setup',
            part: def === undefined ? t('library.aliasPage.setup', 'Setup') : partLabel(def),
            change: setupWords(changes, change.action),
            origin: change.by ?? t('library.aliasPage.platform', 'Nebula'),
            diff: changes,
          };
        })),
  ].toSorted((left, right) => right.at.getTime() - left.at.getTime());

  const day = dateTimeFormat({ weekday: 'long', day: 'numeric', month: 'long' });
  const today = new Date(openedAt).toDateString();
  const yesterday = new Date(openedAt - 86_400_000).toDateString();

  /**
   * A day's heading.
   *
   * @param at - A time in it.
   * @returns Today, Yesterday, or the date.
   */
  const dayOf = (at: Date): string =>
    at.toDateString() === today
      ? t('library.aliasPage.today', 'Today')
      : at.toDateString() === yesterday
        ? t('library.aliasPage.yesterday', 'Yesterday')
        : day.format(at);
  const headings = [...new Set(rows.map((row) => dayOf(row.at)))];
  const isReading = isWaiting(values, setup, runs);
  const failed = [values, setup, runs].find(
    (query) => query.data === undefined && query.error !== null,
  );

  return (
    <>
      <div className="flex items-center gap-3">
        <Segmented
          label={t('library.aliases.show', 'Show')}
          size="compact"
          options={[
            { value: 'all', label: t('library.aliasPage.all', 'All') },
            { value: 'values', label: t('library.aliasPage.values', 'Values') },
            { value: 'actions', label: t('library.aliasPage.actions', 'Actions') },
            { value: 'setup', label: t('library.aliasPage.setup', 'Setup') },
          ]}
          value={show}
          onChange={setShow}
        />
        <span className="grow" />
        <span className="w-44">
          <SelectField
            label={t('library.aliasPage.period', 'Period')}
            isLabelHidden
            size="compact"
            options={[
              { value: '1', label: t('library.aliasPage.last24Hours', 'Last 24 hours') },
              { value: '7', label: t('library.aliasPage.last7Days', 'Last 7 days') },
              { value: '30', label: t('library.aliasPage.last30Days', 'Last 30 days') },
            ]}
            value={String(days)}
            onChange={(value) => {
              setDays(PERIODS.find((each) => String(each) === value) ?? 7);
            }}
          />
        </span>
      </div>
      <Card radius="panel">
        <div
          className={`${COLUMNS} border-b border-border py-3 font-mono text-label text-foreground-subtle uppercase`}
        >
          <span>{t('library.aliasPage.time', 'Time')}</span>
          <span>{t('library.aliasPage.kind', 'Kind')}</span>
          <span>{t('library.aliasPage.part', 'Part')}</span>
          <span>{t('library.aliasPage.change', 'Change')}</span>
          <span>{t('library.aliasPage.origin', 'Origin')}</span>
        </div>
        {rows.length === 0 && isReading ? (
          <Loading />
        ) : rows.length === 0 ? (
          <p className="px-4 py-4 text-ui-sm text-foreground-subtle">
            {failed === undefined
              ? t('library.aliasPage.nothingInPeriod', 'Nothing changed in this period.')
              : toMessage(failed.error)}
          </p>
        ) : (
          headings.map((heading) => (
            <div key={heading}>
              <div className="border-b border-border bg-canvas/40 px-4 py-1.5 text-caption font-medium text-foreground-muted">
                {heading}
              </div>
              {rows
                .filter((row) => dayOf(row.at) === heading)
                .map((row) => (
                  <div
                    key={`${String(row.at.getTime())}:${row.kind}:${row.part}`}
                    className={`${COLUMNS} border-b border-border py-2.5 last:border-b-0`}
                  >
                    <span className="font-mono text-caption text-foreground-subtle">
                      {clockText(row.at)}
                    </span>
                    <span className="flex items-center gap-1.5 text-ui-sm text-foreground-muted">
                      <AppIcon
                        id={KIND_ICONS[row.kind]}
                        size={13}
                        className={
                          row.kind === 'action' ? 'text-primary' : 'text-foreground-subtle'
                        }
                      />
                      {row.kind === 'value'
                        ? t('library.aliasPage.value', 'Value')
                        : row.kind === 'action'
                          ? t('library.aliasPage.action', 'Action')
                          : t('library.aliasPage.setup', 'Setup')}
                    </span>
                    <span className="truncate text-ui-sm">{row.part}</span>
                    <span
                      className={`truncate text-ui-sm ${
                        row.run !== undefined && row.run.result !== 'success'
                          ? 'text-danger'
                          : 'text-foreground'
                      }`}
                    >
                      {row.change}
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-2">
                      <span className="truncate text-ui-sm text-foreground-muted">
                        {row.origin}
                      </span>
                      {row.diff === undefined || row.diff.length === 0 ? null : (
                        <Button
                          variant="bare"
                          size="compact"
                          onClick={() => {
                            setDiff(row);
                          }}
                        >
                          {t('library.aliasPage.diff', 'Diff')}
                        </Button>
                      )}
                      {row.run === undefined || row.run.trace.length === 0 ? null : (
                        <Button
                          variant="bare"
                          size="compact"
                          onClick={() => {
                            setSteps(row);
                          }}
                        >
                          {t('library.aliasPage.steps', 'Steps')}
                        </Button>
                      )}
                    </span>
                  </div>
                ))}
            </div>
          ))
        )}
      </Card>
      <Modal
        isOpen={diff !== null}
        size="large"
        title={t('library.aliasPage.diffTitle', 'Setup changed · {{when}}', {
          when: diff === null ? '' : `${dayOf(diff.at)} ${clockText(diff.at)}`,
        })}
        onClose={() => {
          setDiff(null);
        }}
      >
        <div className="flex flex-col gap-1 font-mono text-mono-caption">
          {(diff?.diff ?? []).map((change) => (
            <ChangeLine
              key={`${change.sign}${change.path}`}
              sign={change.sign}
              path={change.path}
              className="grid grid-cols-[16px_200px_minmax(0,1fr)] gap-3"
            >
              <span className="min-w-0 break-all">
                {change.before === undefined ? null : (
                  <span className="text-foreground-subtle line-through">
                    {JSON.stringify(change.before)}
                  </span>
                )}
                {change.before !== undefined && change.after !== undefined ? ' → ' : null}
                {change.after === undefined ? null : <span>{JSON.stringify(change.after)}</span>}
              </span>
            </ChangeLine>
          ))}
        </div>
      </Modal>
      <Modal
        isOpen={steps !== null}
        size="large"
        title={t('library.aliasPage.stepsTitle', 'Action ran · {{when}}', {
          when: steps === null ? '' : `${dayOf(steps.at)} ${clockText(steps.at)}`,
        })}
        {...(steps === null ? {} : { description: steps.change })}
        onClose={() => {
          setSteps(null);
        }}
      >
        <RunSteps steps={steps?.run?.trace ?? []} />
      </Modal>
    </>
  );
}

/**
 * The steps of a run, in order: what each did, how it went and how long it took.
 *
 * @param props - The steps.
 * @param props.steps - The steps.
 * @returns The list.
 */
function RunSteps(props: { readonly steps: readonly TraceStep[] }) {
  return (
    <InsetList isOrdered>
      {props.steps.map((step, index) => (
        <InsetRow
          key={`${step.path}:${String(index)}`}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-start"
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-ui-sm text-foreground">{step.detail ?? step.type}</span>
            <span className="truncate font-mono text-mono-caption text-foreground-subtle">
              {step.path}
            </span>
            {step.error === undefined ? null : (
              <span className="text-caption text-danger">{step.error}</span>
            )}
          </span>
          <span
            className={`text-caption tabular ${
              step.result === 'failed' || step.result === 'timeout'
                ? 'text-danger'
                : 'text-foreground-muted'
            }`}
          >
            {step.result} · {formatDuration(step.durationMs)}
          </span>
        </InsetRow>
      ))}
    </InsetList>
  );
}
