/**
 * What happened to an alias, as History reads it (`RunSource`): each value that changed and who
 * changed it, each action that ran, each change of its setup.
 *
 * The values need the right to read history: without it they are not asked for, and their filter is
 * not there. The runs of one action, for its tree, are the same source narrowed to it.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  aliasFileEntrySchema,
  diffAliasEntry,
  type AliasActionRun,
  type AliasChange,
  type AliasPartDef,
  type AliasSetupChange,
  type StateHistoryPoint,
} from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { translate } from '@/i18n/messages';
import { isWaiting } from '@/lib/is-waiting';
import { runOutcome, type RunOutcome } from '@/lib/run-outcome';
import { actionOf } from '@/library/alias-draft';
import { formatPartValue, partLabel, partValueOf } from '@/library/alias-model';
import { commandWords } from '@/library/alias-starts';
import {
  fetchAliasActionRuns,
  fetchAliasSetupHistory,
  fetchStateHistory,
  LIBRARY_QUERY_KEYS,
} from '@/library/api';
import { formatThreshold, type ReadingEntity } from '@/library/reading-format';
import { useCauseNames } from '@/library/use-cause-names';
import { actionDocument, actionTree } from '@/routes/library/aliases/action/action-document';
import { ChangeLine } from '@/routes/library/aliases/change-line';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias, useAliasStore } from '@/routes/library/aliases/editor/alias-store';
import { ASKED } from '@/routes/library/aliases/editor/flow/part-chart';
import type { EditorRun, RunSource } from '@/routes/library/editor/history/run-source';
import { RunDetail } from '@/routes/library/tree/panel/run-detail';
import { TreeDocumentContext } from '@/routes/library/tree/tree-document';

/** One day, in milliseconds. */
const DAY_MS = 86_400_000;

/** One thing that happened. */
export type AliasEntry = EditorRun &
  (
    | {
        readonly kind: 'value';
        readonly part: string;
        readonly change: string;
        readonly origin: string;

        /** Whether somebody asked for it: a person, a scene, an automation. */
        readonly isAsked: boolean;
      }
    | {
        readonly kind: 'setup';
        readonly setup: AliasSetupChange;
        readonly changes: readonly AliasChange[];
      }
    | { readonly kind: 'action'; readonly run: AliasActionRun }
  );

/**
 * The changes of an alias's values: one for each value that moved, oldest first.
 *
 * @param points - The alias's changes, oldest first.
 * @param defs - Its parts.
 * @param reading - What its own number is written from.
 * @param originOf - Who caused a change, in words.
 * @returns The entries.
 */
export function valueEntries(
  points: readonly StateHistoryPoint[],
  defs: readonly AliasPartDef[],
  reading: ReadingEntity,
  originOf: (point: StateHistoryPoint) => string,
): Extract<AliasEntry, { kind: 'value' }>[] {
  const entries: Extract<AliasEntry, { kind: 'value' }>[] = [];
  const previous = new Map<string, string>();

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
      const said = formatPartValue(def, kept, reading, formatThreshold);
      const was = previous.get(def.key);

      if (was !== undefined && was !== said) {
        entries.push({
          id: `${def.key}@${String(point.time.getTime())}`,
          time: point.time,
          durationMs: null,
          kind: 'value',
          part: partLabel(def),
          change: `${was} → ${said}`,
          origin: originOf(point),
          isAsked: ASKED.has(point.context?.type ?? ''),
        });
      }

      previous.set(def.key, said);
    }
  }

  return entries;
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
 * A change of the setup in a few words.
 *
 * @param changes - What changed.
 * @param action - Made, changed or imported.
 * @returns The words.
 */
export function setupWords(
  changes: readonly AliasChange[],
  action: AliasSetupChange['action'],
): string {
  if (action !== 'update') {
    return action === 'create'
      ? translate('library.aliasPage.created', 'Created')
      : translate('library.aliasPage.imported', 'Imported');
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
 * What a change of the setup changed.
 *
 * @param change - The change.
 * @returns Each difference; none for one made whole, or kept in a form this no longer reads.
 */
function changesOf(change: AliasSetupChange): readonly AliasChange[] {
  const before = aliasFileEntrySchema.safeParse(change.before);
  const after = aliasFileEntrySchema.safeParse(change.after);

  return before.success && after.success ? diffAliasEntry(before.data, after.data) : [];
}

/**
 * What started a run, in a few words.
 *
 * @param run - The run.
 * @param def - The value it is of.
 * @param reading - What the value's number is written from.
 * @returns "It is turned on", "40 % → 62 %".
 */
export function startWords(
  run: AliasActionRun,
  def: AliasPartDef | undefined,
  reading: ReadingEntity,
): string {
  if (run.when.kind === 'command') {
    const { command } = run.when.command;

    return commandWords(typeof command === 'string' ? command : '');
  }

  const { from, to } = run.when;

  return def === undefined
    ? `${wordOf(from)} → ${wordOf(to)}`
    : `${formatPartValue(def, from, reading, formatThreshold)} → ${formatPartValue(def, to, reading, formatThreshold)}`;
}

/**
 * Reads what happened to the alias.
 *
 * @param only - The action it is narrowed to, in its tree; everything when not given.
 * @param only.part - The value it is of.
 * @param only.action - Its id.
 * @returns What happened, newest first.
 */
export function useAliasHistory(only?: {
  readonly part: string;
  readonly action: string;
}): RunSource<AliasEntry> {
  const { t } = useTranslation();
  const { detail, defs, reading } = useAliasScope();
  const { alias } = detail;
  const canReadValues = useSession((state) => state.can)('history:read');
  const isOpen = useAlias(
    (state) => (state.overlay === 'history' && state.selectedId === null) || state.traceId !== null,
  );
  const days = useAlias((state) => state.historyDays);
  const causeOf = useCauseNames();
  const isWhole = only === undefined;
  const values = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.history, alias.entityId, 'alias-history', days],
    enabled: isOpen && isWhole && canReadValues,

    /**
     * Reads the alias's changes over the period.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the read.
     * @returns The changes.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const to = new Date();

      return fetchStateHistory(
        { entityId: alias.entityId, from: new Date(to.getTime() - days * DAY_MS), to },
        signal,
      );
    },
  });
  const runs = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.aliases, alias.id, 'action-runs', days],
    enabled: isOpen,

    /**
     * Reads the runs of its actions over the period.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the read.
     * @returns The runs.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      fetchAliasActionRuns(alias.id, days, signal),
  });
  const setup = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.aliases, alias.id, 'setup-history', days],
    enabled: isOpen && isWhole,

    /**
     * Reads the changes of its setup over the period.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the read.
     * @returns The changes.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      fetchAliasSetupHistory(alias.id, days, signal),
  });

  const entries = useMemo((): AliasEntry[] => {
    const acted = (runs.data ?? [])
      .filter(
        (run) => only === undefined || (run.part === only.part && run.actionId === only.action),
      )
      .map((run): AliasEntry => ({
        id: run.id,
        time: run.time,
        durationMs: run.durationMs,
        kind: 'action',
        run,
      }));
    const changed = (setup.data ?? []).map((change): AliasEntry => ({
      id: `setup@${String(change.at.getTime())}`,
      time: change.at,
      durationMs: null,
      kind: 'setup',
      setup: change,
      changes: changesOf(change),
    }));
    const moved = valueEntries(
      canReadValues ? (values.data ?? []) : [],
      defs,
      reading,
      (point) => causeOf(point.context).label,
    );

    return [...acted, ...changed, ...moved].toSorted(
      (one, other) => other.time.getTime() - one.time.getTime(),
    );
    // The action is told by its value and its id, not by the object that names it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    runs.data,
    setup.data,
    values.data,
    canReadValues,
    defs,
    reading,
    causeOf,
    only?.part,
    only?.action,
  ]);
  /**
   * The value a run is of.
   *
   * @param part - Its key.
   * @returns The value, or undefined for one taken out since.
   */
  const defOf = (part: string): AliasPartDef | undefined => defs.find((def) => def.key === part);
  const queries = [
    runs,
    ...(isWhole ? [setup] : []),
    ...(isWhole && canReadValues ? [values] : []),
  ];

  return {
    runs: entries,
    isPending: isWaiting(...queries),
    error: queries.find((query) => query.data === undefined && query.error !== null)?.error,
    isFetching: queries.some((query) => query.isFetching),
    hasMore: false,
    isLoadingMore: false,
    /**
     * All of the period is read at once.
     *
     * @returns Nothing.
     */
    loadMore: () => undefined,
    /**
     * How many there are, in words.
     *
     * @param count - How many.
     * @returns "3 entries".
     */
    countWords: (count) =>
      t('aliasEditor.history.count', {
        count,
        defaultValue_one: '{{count}} entry',
        defaultValue_other: '{{count}} entries',
      }),
    filters: isWhole
      ? [
          ...(canReadValues
            ? [
                {
                  value: 'values',
                  label: t('aliasEditor.history.values', 'Values'),
                  inCount: t('aliasEditor.history.valuesLower', 'values'),
                  /**
                   * Keeps the values.
                   *
                   * @param entry - An entry.
                   * @returns True for one.
                   */
                  test: (entry: AliasEntry) => entry.kind === 'value',
                },
              ]
            : []),
          {
            value: 'actions',
            label: t('aliasEditor.history.actions', 'Actions'),
            inCount: t('aliasEditor.history.actionsLower', 'actions'),
            /**
             * Keeps the runs.
             *
             * @param entry - An entry.
             * @returns True for one.
             */
            test: (entry) => entry.kind === 'action',
          },
          {
            value: 'setup',
            label: t('aliasEditor.history.setup', 'Setup'),
            inCount: t('aliasEditor.history.setupLower', 'setup'),
            /**
             * Keeps the setup.
             *
             * @param entry - An entry.
             * @returns True for one.
             */
            test: (entry) => entry.kind === 'setup',
          },
        ]
      : [
          {
            value: 'failed',
            label: t('automationTree.history.failed', 'Failed'),
            inCount: t('automationTree.history.failedLower', 'failed'),
            /**
             * Keeps the runs that did not work.
             *
             * @param entry - An entry.
             * @returns True for one.
             */
            test: (entry) =>
              entry.kind === 'action' &&
              (entry.run.result === 'failed' || entry.run.result === 'timeout'),
          },
        ],
    /**
     * How it went, or what it is about.
     *
     * @param entry - An entry.
     * @returns The word and its colour.
     */
    outcomeOf: (entry): RunOutcome => {
      switch (entry.kind) {
        case 'action': {
          return runOutcome(entry.run.result);
        }
        case 'setup': {
          const words = t('aliasEditor.history.setup', 'Setup');

          return { word: words, label: words, tone: 'accent' };
        }
        case 'value': {
          return { word: entry.part, label: entry.part, tone: 'neutral' };
        }
      }
    },
    /**
     * Its bar in the strip.
     *
     * @param entry - An entry.
     * @returns How it went.
     */
    barOf: (entry) => (entry.kind === 'action' ? entry.run.result : 'success'),
    /**
     * What happened, in a line.
     *
     * @param entry - An entry.
     * @returns The line.
     */
    lineOf: (entry) => {
      switch (entry.kind) {
        case 'action': {
          const def = defOf(entry.run.part);
          const started = startWords(entry.run, def, reading);

          return isWhole && def !== undefined ? `${partLabel(def)} · ${started}` : started;
        }
        case 'setup': {
          return [setupWords(entry.changes, entry.setup.action), entry.setup.by]
            .filter((part) => part !== null)
            .join(' · ');
        }
        case 'value': {
          return `${entry.change} · ${entry.origin}`;
        }
      }
    },
    /**
     * Why it did not work.
     *
     * @param entry - An entry.
     * @returns The reason, or null.
     */
    errorOf: (entry) => (entry.kind === 'action' ? entry.run.error : null),
    /**
     * A reading that moves by itself is in its chart, and under Values.
     *
     * @param entry - An entry.
     * @returns True for one of those.
     */
    isOnlyFiltered: (entry) => entry.kind === 'value' && !entry.isAsked,
    /**
     * What it opens into.
     *
     * @param entry - An entry.
     * @returns Its detail, or null for a value.
     */
    detailOf: (entry) => (entry.kind === 'value' ? null : <EntryDetail entry={entry} />),
  };
}

/**
 * What an entry opens into.
 *
 * @param props - The entry.
 * @param props.entry - The entry.
 * @returns The steps of a run, or the differences of a setup.
 */
function EntryDetail(props: { readonly entry: Exclude<AliasEntry, { kind: 'value' }> }): ReactNode {
  const { entry } = props;
  const { t } = useTranslation();

  switch (entry.kind) {
    case 'action': {
      return <ActionRunDetail run={entry.run} />;
    }
    case 'setup': {
      return (
        <div className="flex flex-col gap-1.5 bg-surface-raised/70 py-3 pr-3.5 pl-9.5">
          {entry.changes.length === 0 ? (
            <p className="text-ui-sm text-foreground-subtle">
              {t('aliasEditor.history.whole', 'The whole of it, at once.')}
            </p>
          ) : (
            entry.changes.map((change) => (
              <ChangeLine
                key={`${change.sign}${change.path}`}
                sign={change.sign}
                path={change.path}
                className="flex flex-wrap items-baseline gap-x-2 font-mono text-mono-caption"
              >
                {change.before === undefined && change.after === undefined ? null : (
                  <span className="text-foreground-subtle">
                    {[change.before, change.after]
                      .filter((value) => value !== undefined)
                      .map((value) => wordOf(value))
                      .join(' → ')}
                  </span>
                )}
              </ChangeLine>
            ))
          )}
        </div>
      );
    }
  }
}

/**
 * The steps a run of an action went through, on its own tree as it is now.
 *
 * @param props - The run.
 * @param props.run - The run.
 * @returns The steps, and the way to see them on the tree.
 */
function ActionRunDetail(props: { readonly run: AliasActionRun }) {
  const { run } = props;
  const { t } = useTranslation();
  const store = useAliasStore();
  const { detail, defs, house, valueOf, reading } = useAliasScope();
  const def = defs.find((each) => each.key === run.part);
  const isThere = useAlias((state) => actionOf(state.draft, run.part, run.actionId) !== undefined);
  const document = useMemo(
    () =>
      def === undefined || !isThere
        ? null
        : actionDocument(
            store,
            { aliasId: detail.alias.id, def, action: run.actionId },
            actionTree(store, { def, action: run.actionId }),
            {
              isReadOnly: true,
              /**
               * The house as it is now.
               *
               * @returns It.
               */
              house: () => house,
              /**
               * What the value is now.
               *
               * @returns It.
               */
              now: () => valueOf(def),
              /**
               * What its number is written from.
               *
               * @returns It.
               */
              reading: () => reading,
              /**
               * Nothing is taken out from History.
               *
               * @returns Nothing.
               */
              onRemove: () => undefined,
            },
          ),
    [store, detail.alias.id, def, isThere, run.actionId, house, valueOf, reading],
  );

  return document === null ? (
    <p className="bg-surface-raised/70 py-3 pr-3.5 pl-9.5 text-ui-sm text-foreground-subtle">
      {t('aliasEditor.history.gone', 'This action is no longer here.')}
    </p>
  ) : (
    <TreeDocumentContext value={document}>
      <RunDetail run={run} />
    </TreeDocumentContext>
  );
}
