/**
 * Checks run one after the other, each with how it went: trying a backup location (reach the
 * server, sign in, write a file), checking an uploaded backup.
 *
 * Each row is a round mark - a tick, a cross, a spinner, an empty dashed ring for one not tried yet
 * - its label and, at the end, a short fact in mono ("4 ms", "SMB 3.1.1"). A title names the whole
 * (red once a step failed), with room for an action beside it ("Check again") and a footer under a
 * rule (the free space found). The list is a polite live region: a screen reader hears each step
 * as it changes.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { IconWell } from './icon-well.js';

/** One check. */
export type CheckListItem = {
  readonly id: string;
  readonly label: string;
  readonly status: 'ok' | 'failed' | 'running' | 'pending';

  /** A short fact, at the end of the row in mono. */
  readonly detail?: string;
};

/** What the list needs. */
export type CheckListProps = {
  /** What the checks are, as a whole: "Connection checked". */
  readonly title: string;

  /** The title's colour: `danger` once a step failed. */
  readonly tone?: 'neutral' | 'danger';

  /** Beside the title: a compact "Check again". */
  readonly action?: ReactNode;

  /** The checks, in order. */
  readonly items: readonly CheckListItem[];

  /** Under a rule at the bottom: what the checks found. */
  readonly footer?: ReactNode;

  /** Layout only. */
  readonly className?: string;
};

/**
 * One check's round mark.
 *
 * @param props - The check's status.
 * @param props.status - How it went.
 * @returns The mark.
 */
function CheckMark(props: { readonly status: CheckListItem['status'] }) {
  const { t } = useTranslation();

  const said = {
    ok: t('ui.checkList.ok', 'passed'),
    failed: t('ui.checkList.failed', 'failed'),
    running: t('ui.checkList.running', 'running'),
    pending: t('ui.checkList.pending', 'not tried'),
  }[props.status];

  return (
    <>
      {props.status === 'ok' ? (
        <IconWell size={26} shape="round" tone="success">
          <AppIcon id="check" size={13} strokeWidth={2.5} />
        </IconWell>
      ) : props.status === 'failed' ? (
        <IconWell size={26} shape="round" tone="danger">
          <AppIcon id="x" size={13} strokeWidth={2.5} />
        </IconWell>
      ) : props.status === 'running' ? (
        <IconWell size={26} shape="round" tone="primary">
          <AppIcon
            id="loader-circle"
            size={13}
            className="animate-spin motion-reduce:animate-none"
          />
        </IconWell>
      ) : (
        <IconWell size={26} shape="round" look="dashed">
          {null}
        </IconWell>
      )}
      <span className="sr-only">{said}</span>
    </>
  );
}

/**
 * Renders the checks.
 *
 * @param props - See {@link CheckListProps}.
 * @returns The list.
 */
export function CheckList(props: CheckListProps) {
  const { title, tone = 'neutral', action, items, footer, className } = props;

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-inner border border-border bg-well px-4 py-3.5',
        className,
      )}
    >
      <div className="flex min-h-7 items-center justify-between gap-3">
        <span
          className={cn(
            'text-ui-sm font-medium',
            tone === 'danger' ? 'text-danger' : 'text-foreground',
          )}
        >
          {title}
        </span>
        {action}
      </div>
      <ul aria-live="polite" className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-2.5 text-ui-sm">
            <CheckMark status={item.status} />
            <span
              className={cn(
                'min-w-0 flex-1',
                item.status === 'ok'
                  ? 'text-foreground-muted'
                  : item.status === 'pending'
                    ? 'text-foreground-subtle'
                    : 'text-foreground',
              )}
            >
              {item.label}
            </span>
            {item.detail === undefined ? null : (
              <span
                className={cn(
                  'shrink-0 font-mono text-mono-caption',
                  item.status === 'failed' ? 'text-danger' : 'text-foreground-subtle',
                )}
              >
                {item.detail}
              </span>
            )}
          </li>
        ))}
      </ul>
      {footer === undefined ? null : (
        <div className="border-t border-border pt-3 text-ui-sm text-foreground-muted">{footer}</div>
      )}
    </div>
  );
}
