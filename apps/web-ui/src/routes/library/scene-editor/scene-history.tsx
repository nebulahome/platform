/**
 * The times a scene was applied, as History and the dock read them (`RunSource`): who applied it,
 * how it went, who did not answer; and one of them drawn over the grid.
 */
import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { SceneMember, SceneRun, SceneRunResult } from '@nebulahome/contracts';
import { AppIcon, Button, Note, type RunStripRun, type StatusDotTone } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import { isWaiting } from '@/lib/is-waiting';
import { fetchSceneRuns, LIBRARY_QUERY_KEYS } from '@/library/api';
import { namesText } from '@/library/scene-apply-toast';
import type { EditorRun, RunSource } from '@/routes/library/editor/history/run-source';
import type { RunTrace } from '@/routes/library/editor/history/run-trace';
import { entityName } from '@/routes/library/scene-editor/scene-face';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { marksOf } from '@/routes/library/scene-editor/scene-marks';
import { useScene } from '@/routes/library/scene-editor/scene-store';

/** How many are read at a time. */
const PAGE = 30;

/** How many that did not answer are listed with their reason. */
const SHOWN_FAILED = 5;

/** One time, as the shared pieces read it. */
export type SceneHistoryRun = EditorRun & { readonly run: SceneRun };

/** How each ending reads. */
const OUTCOMES: Readonly<
  Record<
    SceneRunResult,
    {
      readonly label: Message;
      readonly tone: StatusDotTone;
      readonly bar: RunStripRun['result'];
    }
  >
> = {
  applied: {
    label: defineMessage('sceneEditor.outcome.applied', 'Applied'),
    tone: 'success',
    bar: 'success',
  },
  partial: {
    label: defineMessage('sceneEditor.outcome.partlyApplied', 'Partly applied'),
    tone: 'warning',
    bar: 'condition_not_met',
  },
  rolled_back: {
    label: defineMessage('sceneEditor.outcome.putBack', 'Put back'),
    tone: 'danger',
    bar: 'failed',
  },
  failed: {
    label: defineMessage('sceneEditor.outcome.failed', 'Not applied'),
    tone: 'danger',
    bar: 'failed',
  },
};

/**
 * Who applied a scene, in a line.
 *
 * @param run - The time.
 * @returns "By Roberto".
 */
export function startedLine(run: Pick<SceneRun, 'startedBy' | 'startedByName'>): string {
  const { startedBy, startedByName } = run;

  if (startedByName !== null) {
    return translate('sceneEditor.history.by', 'By {{name}}', { name: startedByName });
  }

  // Somebody or something since gone.
  switch (startedBy.kind) {
    case 'alias': {
      return translate('sceneEditor.history.byAlias', 'By an alias');
    }
    case 'automation': {
      return translate('sceneEditor.history.byAutomation', 'By an automation');
    }
    default: {
      return translate('sceneEditor.history.byHand', 'By hand');
    }
  }
}

/**
 * What a time opens into: who did not answer and why, how many did, and Show on the grid.
 *
 * @param props - The time.
 * @param props.run - The time.
 * @returns The content.
 */
function RunDetail(props: { readonly run: SceneRun }) {
  const { run } = props;
  const { t } = useTranslation();
  const house = useSceneHouse();
  const showRun = useScene((state) => state.showRun);

  /**
   * Names an entity.
   *
   * @param entityId - The entity.
   * @returns Its name, or its address once it is gone.
   */
  const nameOf = (entityId: string): string => {
    const entity = house.entityOf(entityId);

    return entity === undefined ? entityId : entityName(entity, house);
  };
  const failed = run.entities.filter((entity) => entity.result === 'failed');
  const well = run.entities.filter((entity) =>
    ['ok', 'rolled_back'].includes(entity.result),
  ).length;
  const skipped = run.entities.filter((entity) => entity.result === 'skipped');
  const isPutBack = run.result === 'rolled_back';

  return (
    <div className="flex flex-col gap-2 bg-surface-raised/70 pt-1 pr-3.5 pb-3.5 pl-9.5">
      {failed.length === 0 ? null : (
        <ul className="flex flex-col gap-1">
          {failed.slice(0, SHOWN_FAILED).map((entity) => (
            <li key={entity.entityId} className="flex flex-col">
              <span className="text-ui-sm text-foreground">{nameOf(entity.entityId)}</span>
              <span className="text-caption text-danger">
                {entity.error ?? t('sceneEditor.mark.silent', 'It did not answer')}
              </span>
            </li>
          ))}
          {failed.length > SHOWN_FAILED ? (
            <li className="text-caption text-foreground-subtle">
              {namesText(failed.slice(SHOWN_FAILED).map((entity) => nameOf(entity.entityId)))}
            </li>
          ) : null}
        </ul>
      )}
      <p className="text-ui-sm text-foreground-muted">
        {isPutBack
          ? t('sceneEditor.history.putBack', {
              count: well,
              defaultValue_one: '{{count}} entity put back as it was',
              defaultValue_other: '{{count}} entities put back as they were',
            })
          : t('sceneEditor.history.well', {
              count: well,
              defaultValue_one: '{{count}} entity set',
              defaultValue_other: '{{count}} entities set',
            })}
      </p>
      {skipped.length === 0 ? null : (
        <p className="text-caption text-foreground-subtle">
          {t('sceneEditor.history.skipped', 'Left alone, with nothing to set: {{names}}', {
            names: namesText(skipped.map((entity) => nameOf(entity.entityId))),
          })}
        </p>
      )}
      <Button
        variant="ghost"
        size="compact"
        className="self-start"
        onClick={() => {
          showRun(run.id);
        }}
      >
        <AppIcon id="layout-grid" size={14} />
        {t('sceneEditor.history.show', 'Show on the grid')}
      </Button>
    </div>
  );
}

/**
 * Reads the times a scene was applied, newest first.
 *
 * Under the scenes' own key, so what tells the page that a scene was applied - here, from the
 * dashboard, by an automation - reads them again too.
 *
 * @param sceneId - The scene; none while it is new.
 * @returns The times.
 */
export function useSceneRunSource(sceneId: string | undefined): RunSource<SceneHistoryRun> {
  const { t } = useTranslation();
  const canRead = useSession((state) => state.can('history:read'));
  const query = useInfiniteQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.scenes, sceneId ?? 'new', 'runs'],
    enabled: sceneId !== undefined && canRead,
    initialPageParam: undefined as string | undefined,

    /**
     * Reads one page.
     *
     * @param context - What TanStack Query provides.
     * @param context.pageParam - Where the page starts.
     * @param context.signal - Cancels the request.
     * @returns The page.
     */
    queryFn: async ({
      pageParam,
      signal,
    }: {
      pageParam: string | undefined;
      signal: AbortSignal;
    }) => fetchSceneRuns(sceneId ?? '', PAGE, signal, pageParam),

    /**
     * Where the next page starts.
     *
     * @param page - The last page.
     * @returns Its cursor, or undefined at the end.
     */
    getNextPageParam: (page) => page.nextCursor,
  });
  const runs = useMemo(
    () =>
      query.data?.pages.flatMap((page) =>
        page.items.map((run) => ({
          id: run.id,
          time: new Date(run.time),
          durationMs: run.durationMs,
          run,
        })),
      ) ?? [],
    [query.data],
  );

  return {
    runs,
    isPending: isWaiting(query),
    error: query.data === undefined ? query.error : null,
    isFetching: query.isFetching,
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,

    /** Reads the next page. */
    loadMore: () => {
      void query.fetchNextPage();
    },
    filters: [
      {
        value: 'applied',
        label: t('sceneEditor.outcome.applied', 'Applied'),
        inCount: t('sceneEditor.outcome.appliedLower', 'applied'),

        /**
         * Keeps a time all of it went well.
         *
         * @param entry - The time.
         * @param entry.run - The run itself.
         * @returns True for one.
         */
        test: ({ run }) => run.result === 'applied',
      },
      {
        value: 'partial',
        label: t('sceneEditor.outcome.partial', 'Partly'),
        inCount: t('sceneEditor.outcome.partialLower', 'partly'),

        /**
         * Keeps a time some or none of it did.
         *
         * @param entry - The time.
         * @param entry.run - The run itself.
         * @returns True for one.
         */
        test: ({ run }) => run.result === 'partial' || run.result === 'failed',
      },
      {
        value: 'rolled_back',
        label: t('sceneEditor.outcome.putBack', 'Put back'),
        inCount: t('sceneEditor.outcome.putBackLower', 'put back'),

        /**
         * Keeps a time everything went back.
         *
         * @param entry - The time.
         * @param entry.run - The run itself.
         * @returns True for one.
         */
        test: ({ run }) => run.result === 'rolled_back',
      },
    ],

    /**
     * How a time went.
     *
     * @param entry - The time.
     * @param entry.run - The run itself.
     * @returns Its outcome.
     */
    outcomeOf: ({ run }) => {
      const { label, tone } = OUTCOMES[run.result];

      return { word: text(label), label: text(label), tone };
    },

    /**
     * Its bar in the dock's strip.
     *
     * @param entry - The time.
     * @param entry.run - The run itself.
     * @returns The bar.
     */
    barOf: ({ run }) => OUTCOMES[run.result].bar,

    /**
     * Who applied it.
     *
     * @param entry - The time.
     * @param entry.run - The run itself.
     * @returns The line.
     */
    lineOf: ({ run }) => startedLine(run),

    /**
     * What it opens into.
     *
     * @param entry - The time.
     * @param entry.run - The run itself.
     * @returns The content.
     */
    detailOf: ({ run }) => <RunDetail run={run} />,
    notSaved: !canRead
      ? t('sceneEditor.history.denied', 'You may not read history')
      : sceneId === undefined
        ? t('sceneEditor.history.notSaved', 'Not applied yet: save the scene first.')
        : undefined,
  };
}

/**
 * A time the scene was applied, drawn on the scene as it now is.
 *
 * @param entry - The time.
 * @param members - The scene's members now.
 * @returns How each block went; one the scene did not have then has nothing.
 */
export function traceOfScene(entry: SceneHistoryRun, members: readonly SceneMember[]): RunTrace {
  return {
    time: entry.time,
    isSkipped: false,
    tags: new Map(
      [...marksOf(entry.run.entities, members)].map(([id, { tone, label }]) => [
        id,
        { tone, label, outcome: tone === 'danger' ? 'failed' : 'ran' },
      ]),
    ),
  };
}

/**
 * The entities a time set whose block is no longer in the scene, for the note over the dock.
 *
 * @param props - The time.
 * @param props.entry - The time drawn.
 * @returns The note; none when every one still has its block.
 */
export function GoneNote(props: { readonly entry: SceneHistoryRun }) {
  const { entry } = props;
  const { t } = useTranslation();
  const house = useSceneHouse();
  const members = useScene((state) => state.draft.members);
  const keys = new Set(
    [...entry.run.entities].flatMap((entity) =>
      marksOf([entity], members).size === 0 ? [entity.entityId] : [],
    ),
  );

  if (keys.size === 0) {
    return null;
  }

  return (
    <Note tone="neutral" size="compact">
      {t('sceneEditor.history.gone', 'Set then and no longer in the scene: {{names}}', {
        names: namesText(
          [...keys].map((entityId) => {
            const entity = house.entityOf(entityId);

            return entity === undefined ? entityId : entityName(entity, house);
          }),
        ),
      })}
    </Note>
  );
}
