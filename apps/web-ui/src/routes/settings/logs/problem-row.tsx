/**
 * One thing that went wrong: what it said, whose it is, how many times; and, opened, why, what led
 * to it and what can be done.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type {
  LogLineView,
  LogProblem,
  LogProblemDetail,
  LogRecording,
  LogViewLevel,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  buttonFace,
  CopyButton,
  FormMessage,
  IconWell,
  ListRow,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Fact } from '@/components/fact';
import { LEVEL_STYLE } from '@/components/log-row';
import { RepeatCount } from '@/components/repeat-count';
import { StepList, type StepTone } from '@/components/step-list';
import { dateTimeFormat } from '@/i18n/formatters';
import { toMessage } from '@/lib/error-message';
import { absoluteTime, relativeTime, shortTime } from '@/lib/format-time';
import { fetchLogProblem, LOG_QUERY_KEYS } from '@/logs/api';
import type { LogFilter } from '@/logs/log-filters';
import { isRecordable, useSourceNames, type NameSource } from '@/logs/log-text';
import { RecordingRow } from '@/routes/settings/logs/recording';
import { describeUserAgent } from '@/settings/user-agent';

/** How far around a line "Lines around it" goes, in milliseconds. */
const AROUND_MS = 30_000;

/** The longest value shown among the facts, in characters; all of it is in the copy. */
const FACT_LENGTH = 300;

/** The tone of a step's mark. */
const STEP_TONE: Readonly<Record<LogViewLevel, StepTone>> = {
  error: 'danger',
  warning: 'warning',
  info: 'neutral',
  debug: 'neutral',
};

/** A step's time, to the millisecond. */
const STEP_TIME: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
  hour12: false,
};

/** What a row needs. */
export type ProblemRowProps = {
  readonly problem: LogProblem;
  readonly recording: LogRecording | null;
  readonly isOpen: boolean;
  readonly onToggle: () => void;

  /** Shows something else of the log. */
  readonly onShow: (change: Partial<LogFilter>) => void;
};

/**
 * What a line carried, as facts: its plain values, by their own names.
 *
 * @param line - The line.
 * @param reason - Why it failed, which is a fact of its own.
 * @returns The names and the values.
 */
function factsOf(line: LogLineView, reason: string | null): [string, string][] {
  return Object.entries(line.context).flatMap(([key, value]): [string, string][] => {
    if (key === 'err' || value === null || value === reason) {
      return [];
    }

    const said = typeof value === 'string' ? value : JSON.stringify(value);

    return [[key, said.length > FACT_LENGTH ? `${said.slice(0, FACT_LENGTH)}…` : said]];
  });
}

/**
 * Everything known of a problem, to paste where somebody is asked for help.
 *
 * @param problem - The problem.
 * @param detail - Its last time.
 * @param nameOf - Names a source.
 * @returns The text.
 */
function asText(problem: LogProblem, detail: LogProblemDetail, nameOf: NameSource): string {
  return [
    `${problem.message} (${nameOf(problem.source)}${problem.device === null ? '' : `, ${problem.device.id}`}) ×${String(problem.count)}`,
    `${problem.firstAt.toISOString()} - ${problem.lastAt.toISOString()}`,
    '',
    ...detail.steps.map(
      (step) =>
        `${step.time.toISOString()} ${sourceText(step)} ${step.level.toUpperCase()} ${step.message}`,
    ),
    '',
    JSON.stringify(detail.line.context, null, 2),
  ].join('\n');
}

/**
 * A line's source as `docker logs` writes it.
 *
 * @param line - The line.
 * @returns Its id.
 */
function sourceText(line: LogLineView): string {
  return line.source.id;
}

/**
 * What an open row shows.
 *
 * @param props - The row's own.
 * @returns The facts, the steps and the ways on.
 */
function ProblemDetail(props: ProblemRowProps) {
  const { t } = useTranslation();
  const { problem, recording, onShow } = props;
  const nameOf = useSourceNames();
  const canRecord = useSession((state) => state.can('settings:write'));
  const detail = useQuery({
    queryKey: [...LOG_QUERY_KEYS.problem, problem.fingerprint, problem.lastAt.getTime()],

    /**
     * Reads the problem's last time.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns It.
     */
    queryFn: async ({ signal }) => fetchLogProblem(problem.fingerprint, problem.lastAt, signal),
    // It keeps happening, and each time is another line: the last one stays until the next is read.
    placeholderData: keepPreviousData,
  });

  if (detail.isPending) {
    return <p className="pb-4 text-ui text-foreground-subtle">{t('common.loading', 'Loading…')}</p>;
  }

  if (detail.isError) {
    return (
      <div className="pb-4">
        <FormMessage>{toMessage(detail.error)}</FormMessage>
      </div>
    );
  }

  const { line, reason, steps, stepsKind, startedBy } = detail.data;
  const { device } = problem;

  return (
    <div className="flex flex-col gap-3.5 pb-4">
      <dl className="overflow-hidden rounded-field border border-border">
        {reason === null ? null : <Fact term={t('logs.why', 'Why')}>{reason}</Fact>}
        <Fact term={t('logs.when', 'When')}>
          {problem.count === 1
            ? absoluteTime(problem.lastAt)
            : t('logs.firstAndLast', 'First {{first}}, last {{last}}', {
                first: shortTime(problem.firstAt),
                last: shortTime(problem.lastAt),
              })}
        </Fact>
        {device === null ? null : <Fact term={t('logs.device', 'Device')}>{device.name}</Fact>}
        {startedBy === null ? null : (
          <Fact term={t('logs.askedBy', 'Asked by')}>
            {[
              startedBy.actor.name,
              ...(startedBy.userAgent === null ? [] : [describeUserAgent(startedBy.userAgent)]),
            ].join(', ')}
          </Fact>
        )}
        {factsOf(line, reason).map(([key, value]) => (
          <Fact key={key} term={key}>
            <span translate="no" className="font-mono text-caption">
              {value}
            </span>
          </Fact>
        ))}
      </dl>

      {steps.length < 2 ? null : (
        <div className="flex flex-col gap-2">
          <span className="text-ui-sm font-medium text-foreground-muted">
            {stepsKind === 'trace'
              ? t('logs.steps', 'What happened, step by step')
              : t('logs.justBefore', 'Just before')}
          </span>
          <StepList
            steps={steps.map((step) => ({
              key: step.id,
              tone: STEP_TONE[step.level],
              line: (
                <>
                  <span className="font-mono text-foreground-subtle tabular">
                    {dateTimeFormat(STEP_TIME).format(step.time)}
                  </span>{' '}
                  <span className="text-foreground-muted">{nameOf(step.source)}</span>{' '}
                  {step.level === 'error' || step.level === 'warning' ? (
                    <span className={`font-mono font-medium ${LEVEL_STYLE[step.level].className}`}>
                      {LEVEL_STYLE[step.level].label}{' '}
                    </span>
                  ) : null}
                  <span className="break-words">{step.message}</span>
                  {step.device === null ? null : (
                    <span className="text-foreground-subtle"> · {step.device.name}</span>
                  )}
                </>
              ),
            }))}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {device?.exists !== true ? null : (
          <Link
            to={`/devices/${encodeURIComponent(device.id)}`}
            className={buttonFace({ variant: 'ghost', size: 'compact' })}
          >
            <AppIcon id="arrow-up-right" size={14} />
            {t('audit.open', 'Open {{name}}', { name: device.name })}
          </Link>
        )}
        <Button
          variant="ghost"
          size="compact"
          onClick={() => {
            onShow({
              view: 'lines',
              from: new Date(line.time.getTime() - AROUND_MS).toISOString(),
              to: new Date(line.time.getTime() + AROUND_MS).toISOString(),
              levels: [],
              sources: [],
              instance: '',
              trace: '',
              q: '',
              open: '',
            });
          }}
        >
          <AppIcon id="list" size={14} />
          {t('logs.around', 'Lines around it')}
        </Button>
        <CopyButton value={asText(problem, detail.data, nameOf)} />
      </div>

      {canRecord && isRecordable(problem.source) ? (
        <div className="border-t border-border pt-1">
          <RecordingRow source={problem.source} recording={recording} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Renders the row.
 *
 * @param props - See {@link ProblemRowProps}.
 * @returns The row.
 */
export function ProblemRow(props: ProblemRowProps) {
  const { problem, isOpen, onToggle } = props;
  const nameOf = useSourceNames();
  const isError = problem.level === 'error';
  const count = problem.count > 1 ? <RepeatCount count={problem.count} /> : null;
  const when = (
    <time
      dateTime={problem.lastAt.toISOString()}
      title={absoluteTime(problem.lastAt)}
      className="whitespace-nowrap text-foreground-subtle"
    >
      {relativeTime(problem.lastAt)}
    </time>
  );

  return (
    <ListRow
      lead={
        <IconWell size={32} tone={isError ? 'danger' : 'warning'}>
          <AppIcon id={isError ? 'circle-x' : 'triangle-alert'} size={15} />
        </IconWell>
      }
      title={problem.message}
      subtitle={
        <>
          <span className="block truncate">
            {[nameOf(problem.source), problem.device?.name]
              .filter((name) => name !== undefined)
              .join(' · ')}
          </span>
          {/* On a phone the message needs the width: how many and how long ago go under it. */}
          <span className="flex items-center gap-1.5 sm:hidden">
            {count}
            {when}
          </span>
        </>
      }
      meta={count === null ? undefined : <span className="max-sm:hidden">{count}</span>}
      trailing={<span className="text-ui-sm max-sm:hidden">{when}</span>}
      isOpen={isOpen}
      onToggle={onToggle}
    >
      <ProblemDetail {...props} />
    </ListRow>
  );
}
