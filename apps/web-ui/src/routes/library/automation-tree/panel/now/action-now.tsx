/**
 * An action's Now card (Appendix A.3, A.4): what it sets, starts, waits for or calls, which branch
 * would run right now, and how the last HTTP call went. Set entity has none: its cards say it.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';

import { stateTokenOf, type AutomationAction } from '@nebulahome/contracts';
import { AppIcon, NowCard } from '@nebulahome/ui';

import { blockIdOf } from '@/lib/block-ids';
import { formatDuration } from '@/lib/duration';
import { runDayTime } from '@/lib/format-time';
import { runOutcome } from '@/lib/run-outcome';
import { fetchAutomationRuns, LIBRARY_QUERY_KEYS } from '@/library/api';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { stateLabel } from '@/routes/library/automation/state-choices';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { findPath } from '@/routes/library/automation-tree/document-ops';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { allHold } from '@/routes/library/automation-tree/panel/now/condition-now';
import { useHouseNow } from '@/routes/library/automation-tree/panel/now/use-house-now';
import { countWords } from '@/routes/library/automation-tree/panel/sections/control-sections';

/** How many runs are read for an HTTP block's last call. */
const RUNS_READ = 20;

/**
 * The last run that reached an HTTP block: when, and how it went.
 *
 * @param path - The block's path, or null.
 * @returns The run's time and result, or null.
 */
function useLastCall(path: string | null) {
  const { automationId } = useParams();
  const runs = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.automationRuns, automationId ?? 'new', 'http'],
    enabled: automationId !== undefined && path !== null,

    /**
     * Reads the latest runs.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The runs.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      fetchAutomationRuns(automationId ?? '', RUNS_READ, signal),
  });

  for (const run of runs.data?.items ?? []) {
    const step = run.trace.find((each) => each.path === path);

    if (step !== undefined) {
      return { time: step.at, result: step.result };
    }
  }

  return null;
}

/**
 * Renders an action's Now card.
 *
 * @param props - The action.
 * @param props.action - The action.
 * @returns The card, or nothing.
 */
export function ActionNow(props: { readonly action: AutomationAction }) {
  const { action } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const now = useHouseNow();
  const draft = useEditor((state) => state.draft);
  const lastCall = useLastCall(
    action.type === 'http_request' ? findPath(draft, blockIdOf(action)) : null,
  );

  switch (action.type) {
    case 'command': {
      return null;
    }
    case 'scene': {
      const scene = house.scenes.find((each) => each.key === action.sceneKey);

      return scene === undefined ? null : (
        <NowCard
          tone="lane"
          icon={<AppIcon id="layers" size={19} />}
          label={t('automationPanels.now.itSets', 'It sets')}
          value={t('automationPanels.scene.count', {
            count: scene.members.length,
            defaultValue_one: '{{count}} entity',
            defaultValue_other: '{{count}} entities',
          })}
          note={t(
            'automationPanels.now.sceneNote',
            'If some of them do not answer, the run still goes on.',
          )}
        />
      );
    }
    case 'automation': {
      const target = house.automations.find((each) => each.key === action.automationKey);

      if (target === undefined) {
        return null;
      }

      return target.isEnabled ? (
        <NowCard
          tone="lane"
          icon={<AppIcon id="zap" size={19} />}
          label={t('automationPanels.now.itStarts', 'It starts')}
          value={target.name}
          note={t('automationPanels.now.startsNote', 'This run carries on without waiting for it.')}
        />
      ) : (
        <NowCard
          tone="warning"
          icon={<AppIcon id="triangle-alert" size={19} />}
          label={t('automationPanels.now.isOff', 'It is off')}
          value={target.name}
          note={t(
            'automationPanels.now.offNote',
            'When this block runs it is skipped, and the run goes on.',
          )}
        />
      );
    }
    case 'wait_duration': {
      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="hourglass" size={19} />}
          label={t('automationPanels.now.itWaits', 'It waits')}
          value={formatDuration(action.durationMs)}
          note={t(
            'automationPanels.now.waitNote',
            'Then the next block runs. The run stays open meanwhile.',
          )}
        />
      );
    }
    case 'wait_for': {
      const holds = action.conditions.length > 0 && allHold(action.conditions, now) === true;

      return (
        <NowCard
          tone={holds ? 'success' : 'lane'}
          icon={<AppIcon id={holds ? 'circle-check' : 'hourglass'} size={19} />}
          label={t('automationPanels.now.rightNow', 'Right now')}
          value={
            holds
              ? t('automationPanels.now.goOn', 'It would go on at once')
              : t('automationPanels.now.wouldWait', 'It would wait')
          }
          note={t('automationPanels.now.upTo', 'Up to {{time}}; then the run goes on.', {
            time: formatDuration(action.timeoutMs),
          })}
        />
      );
    }
    case 'wait_for_trigger': {
      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="hourglass" size={19} />}
          label={t('automationPanels.now.waitsUntil', 'It waits until')}
          value={faceOf(action.trigger, 'trigger', house.names).summary}
          note={t('automationPanels.now.upTo', 'Up to {{time}}; then the run goes on.', {
            time: formatDuration(action.timeoutMs),
          })}
        />
      );
    }
    case 'notify': {
      return (
        <NowCard
          tone="warning"
          icon={<AppIcon id="triangle-alert" size={19} />}
          label={t('automationPanels.now.notYet', 'Not available yet')}
          value={t('automationPanels.now.runFails', 'A run that reaches it fails')}
          note={t('automationPanels.now.notifyNote', 'Keep it off until notifications arrive.')}
        />
      );
    }
    case 'package_service': {
      const found = house.packages.find((each) => each.id === action.packageId);
      const name = found?.name ?? action.packageId;
      const isRunning = found?.state === 'running';

      return (
        <NowCard
          tone={isRunning ? 'lane' : 'warning'}
          icon={<AppIcon id={isRunning ? 'package' : 'triangle-alert'} size={19} />}
          label={t('automationPanels.now.itCalls', 'It calls')}
          value={
            <>
              {name} · <span className="font-mono text-[15px]">{action.service}</span>
            </>
          }
          note={
            isRunning
              ? t('automationPanels.now.packageRunning', '{{name}} is installed and running.', {
                  name,
                })
              : t('automationPanels.now.packageStopped', '{{name}} is not running now.', { name })
          }
        />
      );
    }
    case 'http_request': {
      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="send" size={19} />}
          label={t('automationPanels.now.lastRun', 'Last run')}
          value={
            lastCall === null
              ? t('automationPanels.now.notRunYet', 'Not run yet')
              : `${runDayTime(new Date(lastCall.time))} · ${
                  lastCall.result === 'ok'
                    ? runOutcome('success').label
                    : runOutcome('failed').label
                }`
          }
          note={`${action.method} ${action.url.replace(/^https?:\/\//u, '').split(/[/?]/u)[0] ?? ''}`}
        />
      );
    }
    case 'if': {
      const holds = allHold(action.conditions, now) === true;

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="git-branch" size={19} />}
          label={t('automationPanels.now.rightNow', 'Right now')}
          value={
            holds
              ? t('automationPanels.now.thenRuns', 'Then would run')
              : action.else === undefined
                ? t('automationPanels.now.nothingRuns', 'Nothing would run')
                : t('automationPanels.now.elseRuns', 'Else would run')
          }
          note={
            action.else === undefined
              ? t('automationPanels.now.inThen', '{{then}} in Then.', {
                  then: countWords(action.then, t),
                })
              : t('automationPanels.now.inThenElse', '{{then}} in Then, {{else}} in Else.', {
                  then: countWords(action.then, t),
                  else: countWords(action.else, t),
                })
          }
        />
      );
    }
    case 'switch': {
      const entity = house.entityOf(action.entityId);
      const token = stateTokenOf(house.stateOf(action.entityId));
      const matched = action.cases.find((each) => each.value === token);

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="split" size={19} />}
          label={t('automationPanels.now.rightNow', 'Right now')}
          value={
            matched === undefined
              ? t('automationPanels.now.otherwiseRuns', 'Otherwise would run')
              : t('automationPanels.now.caseRuns', '“{{value}}” would run', {
                  value: stateLabel(matched.value, entity),
                })
          }
          note={t(
            'automationPanels.now.switchNote',
            '{{entity}} is {{state}}. The first case that matches runs.',
            {
              entity: house.names.entity(action.entityId) ?? action.entityId,
              state: token === undefined ? '—' : stateLabel(token, entity),
            },
          )}
        />
      );
    }
    case 'for': {
      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="repeat" size={19} />}
          label={t('automationPanels.now.itRuns', 'It runs')}
          value={
            action.over.kind === 'count'
              ? t('automationPanels.for.timesValue', {
                  count: action.over.count,
                  defaultValue_one: '{{count}} time',
                  defaultValue_other: '{{count}} times',
                })
              : t('automationPanels.now.notYet', 'Not available yet')
          }
          note={t('automationPanels.now.eachTime', '{{blocks}} each time.', {
            blocks: countWords(action.actions, t),
          })}
        />
      );
    }
    case 'while':
    case 'do_while': {
      const holds = allHold(action.conditions, now) === true;

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id={action.type === 'while' ? 'repeat' : 'repeat-2'} size={19} />}
          label={t('automationPanels.now.rightNow', 'Right now')}
          value={
            holds
              ? t('automationPanels.now.wouldRepeat', 'It would repeat')
              : action.type === 'while'
                ? t('automationPanels.now.nothingRuns', 'Nothing would run')
                : t('automationPanels.now.runsOnce', 'It would run once')
          }
          note={t(
            'automationPanels.now.loopNote',
            'It stops after 10 000 rounds, and the block fails.',
          )}
        />
      );
    }
    case 'sequence': {
      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="list-ordered" size={19} />}
          label={t('automationPanels.now.itRuns', 'It runs')}
          value={countWords(action.actions, t)}
          note={t(
            'automationPanels.now.sequenceNote',
            'In order, as one block: name it, move it or turn it off together.',
          )}
        />
      );
    }
    case 'parallel': {
      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="columns-2" size={19} />}
          label={t('automationPanels.now.itRuns', 'It runs')}
          value={t('automationPanels.now.branchesAtOnce', '{{n}} branches at once', {
            n: action.branches.length,
          })}
          note={t(
            'automationPanels.now.parallelNote',
            'The run goes on when all have finished. The first to fail stops the others.',
          )}
        />
      );
    }
    case 'stop': {
      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="octagon-x" size={19} />}
          label={t('automationPanels.now.itEnds', 'It ends')}
          value={t('automationPanels.now.runAsDone', 'The run, as done')}
          note={t(
            'automationPanels.now.stopNote',
            'Nothing after it runs. The automation stays on; in a Parallel branch every branch ends.',
          )}
        />
      );
    }
  }
}
