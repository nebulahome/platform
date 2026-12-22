/**
 * One line of a log, wherever a log is shown.
 */
import { useState, type ReactNode } from 'react';

import type { ContainerLogLine } from '@nebulahome/contracts';
import { cn } from '@nebulahome/ui';

import { dateTimeFormat } from '@/i18n/formatters';
import type { LogLevel, LogTone, ReadLine } from '@/lib/log-lines';

/** The classes of each tone a program's colour stands for. */
const TONE_CLASSES: Readonly<Record<LogTone, string>> = {
  danger: 'text-danger',
  warning: 'text-warning',
  success: 'text-success',
  accent: 'text-primary',
  subtle: 'text-foreground-subtle',
};

/** How each level is shown in its column. */
export const LEVEL_STYLE: Readonly<
  Record<LogLevel, { readonly label: string; readonly className: string }>
> = {
  error: { label: 'ERR', className: 'text-danger' },
  warning: { label: 'WRN', className: 'text-warning' },
  info: { label: 'INF', className: 'text-primary' },
  debug: { label: 'DBG', className: 'text-foreground-subtle' },
};

/** A time as the table shows it: the viewer's hours, minutes, seconds and milliseconds. */
const TIME: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
  hour12: false,
};

/** A time in full, for the tooltip. */
const FULL_TIME: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'medium' };

/**
 * A message, with what was searched for marked.
 *
 * @param props - The line and the search.
 * @param props.read - The line, read.
 * @param props.search - What was searched for; empty for nothing.
 * @returns The message.
 */
function Message(props: { readonly read: ReadLine; readonly search: string }) {
  const { read, search } = props;
  const needle = search.trim().toLowerCase();

  return (
    <>
      {read.segments.map((segment, index) => {
        const className = cn(
          segment.tone === null ? undefined : TONE_CLASSES[segment.tone],
          segment.isBold && 'font-medium',
        );

        if (needle === '') {
          return (
            // eslint-disable-next-line react/no-array-index-key -- stretches of one line never move
            <span key={index} className={className}>
              {segment.text}
            </span>
          );
        }

        const parts: ReactNode[] = [];
        const lower = segment.text.toLowerCase();
        let from = 0;
        let at = lower.indexOf(needle);

        while (at !== -1) {
          parts.push(segment.text.slice(from, at));
          parts.push(
            <mark key={at} className="rounded-chip bg-warning/30 text-foreground">
              {segment.text.slice(at, at + needle.length)}
            </mark>,
          );
          from = at + needle.length;
          at = lower.indexOf(needle, from);
        }

        parts.push(segment.text.slice(from));

        return (
          // eslint-disable-next-line react/no-array-index-key -- stretches of one line never move
          <span key={index} className={className}>
            {parts}
          </span>
        );
      })}
    </>
  );
}

/** What a row needs. */
export type LogRowProps = {
  /** When the line came, null when it carried no time; and which stream it was written to. */
  readonly line: Pick<ContainerLogLine, 'at' | 'stream'>;
  readonly read: ReadLine;

  /** Who wrote it, where one list holds the lines of many. */
  readonly source?: string | undefined;

  /** What was searched for, marked in the message. */
  readonly search: string;

  /** Whether a long line wraps rather than scrolls. */
  readonly isWrapped: boolean;
};

/**
 * One line of a log: its time, its level, who wrote it, its message, and what it carried on a
 * click.
 *
 * @param props - See {@link LogRowProps}.
 * @returns The row.
 */
export function LogRow(props: LogRowProps) {
  const { line, read, source, search, isWrapped } = props;
  const [isOpen, setOpen] = useState(false);
  const level = read.level === null ? null : LEVEL_STYLE[read.level];

  return (
    <li
      className={cn(
        'grid gap-x-3 border-l-2 px-3 py-0.5 hover:bg-surface-raised',
        source === undefined
          ? 'grid-cols-[auto_2.25rem_minmax(0,1fr)]'
          : 'grid-cols-[auto_2.25rem_minmax(0,1fr)] sm:grid-cols-[auto_2.25rem_7.5rem_minmax(0,1fr)]',
        line.stream === 'stderr' ? 'border-danger/60' : 'border-transparent',
      )}
    >
      <span
        className="text-foreground-subtle tabular select-none"
        title={line.at === null ? undefined : dateTimeFormat(FULL_TIME).format(line.at)}
      >
        {line.at === null ? '—' : dateTimeFormat(TIME).format(line.at)}
      </span>
      <span className={cn('font-medium select-none', level?.className ?? 'text-transparent')}>
        {level?.label ?? '·'}
      </span>
      {source === undefined ? null : (
        <span className="truncate text-foreground-muted" title={source}>
          {source}
        </span>
      )}
      <span
        className={cn(
          'min-w-0 text-foreground',
          source !== undefined && 'max-sm:col-span-3',
          isWrapped ? 'break-words whitespace-pre-wrap' : 'whitespace-pre',
        )}
      >
        <Message read={read} search={search} />
        {read.json === null ? null : (
          <>
            {' '}
            <button
              type="button"
              className="rounded-chip px-1 text-foreground-subtle hover:text-foreground"
              aria-expanded={isOpen}
              onClick={() => {
                setOpen(!isOpen);
              }}
            >
              {isOpen ? '{−}' : '{…}'}
            </button>
            {isOpen ? (
              <pre className="mt-1 mb-1.5 overflow-x-auto rounded-field bg-surface-raised px-2.5 py-1.5 text-foreground-muted">
                {JSON.stringify(read.json, null, 2)}
              </pre>
            ) : null}
          </>
        )}
      </span>
    </li>
  );
}
