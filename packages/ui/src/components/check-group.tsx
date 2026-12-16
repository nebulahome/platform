/**
 * A titled group of rows to tick, and its row: the devices of a kind in the Without-a-room dialog,
 * the rooms of the tag picker dialog.
 *
 * The group's heading can be a tick for the whole group - ticked, empty, or mixed while only some
 * of its rows are - and it can fold. Without a tick the heading only names the group, and folds it
 * when asked. Folded rows slide shut and leave the keyboard's and a screen reader's way.
 *
 * A row is a `checkbox` itself - its box, its icon, its name and line - with Space and Enter to
 * tick it; a badge and a button of its own (choose a room, open its entities) stand beside it, not
 * inside it.
 */
import { useId, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { CheckMark } from './check-mark.js';
import { Collapse } from './collapse.js';

/** What a group needs. */
export type CheckGroupProps = {
  /** What the group is: "Lights", a room's name. */
  readonly label: ReactNode;

  /** Muted after the label: a floor's name. */
  readonly note?: ReactNode;

  /** On the right: "4", "2 of 5 devices · 1 entity". */
  readonly summary?: ReactNode;

  /** Whether the summary is lit (something in the group is ticked). */
  readonly isSummaryLit?: boolean;

  /** The group's own tick; left out, the heading has none. */
  readonly state?: boolean | 'mixed';

  /** With `state`: ticks or unticks the rows the caller shows. */
  readonly onToggle?: () => void;

  /** With `state`: what the group's tick is called: "Every device in Kitchen". */
  readonly checkLabel?: string;

  /** With `onOpenChange`: whether it is open. */
  readonly isOpen?: boolean;

  /** Makes it foldable: called with whether it should be open. */
  readonly onOpenChange?: (isOpen: boolean) => void;

  /** Its rows (`CheckRow`), or anything. */
  readonly children: ReactNode;
};

/** The focus ring every control of these rows draws. */
const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/**
 * Renders the group.
 *
 * @param props - See {@link CheckGroupProps}.
 * @returns The section.
 */
export function CheckGroup(props: CheckGroupProps) {
  const {
    label,
    note,
    summary,
    isSummaryLit = false,
    state,
    onToggle,
    checkLabel,
    isOpen,
    onOpenChange,
    children,
  } = props;
  const bodyId = useId();
  const isShown = isOpen ?? true;
  const hasTick = state !== undefined;

  const text = (
    <>
      <span className="truncate font-semibold">{label}</span>
      {note === undefined ? null : (
        <span className="shrink-0 text-ui-sm text-foreground-subtle">{note}</span>
      )}
      {summary === undefined ? null : (
        <span
          className={cn(
            'ml-auto shrink-0 text-ui-sm transition-colors',
            isSummaryLit
              ? 'text-primary'
              : 'text-foreground-muted group-hover/head:text-foreground',
          )}
        >
          {summary}
        </span>
      )}
    </>
  );

  return (
    <section className="border-t border-border first:border-t-0">
      <div className="flex min-h-12 items-center gap-1.5">
        {hasTick && onOpenChange !== undefined ? (
          <button
            type="button"
            role="checkbox"
            aria-checked={state}
            aria-label={checkLabel}
            onClick={onToggle}
            className={cn('flex size-8.5 shrink-0 items-center justify-center rounded-chip', FOCUS)}
          >
            <CheckMark state={state} />
          </button>
        ) : null}

        {onOpenChange === undefined ? (
          hasTick ? (
            // Not foldable: the whole heading is the group's tick.
            <button
              type="button"
              role="checkbox"
              aria-checked={state}
              aria-label={checkLabel}
              onClick={onToggle}
              className={cn(
                'group/head flex min-h-12 min-w-0 grow items-center gap-1.5 rounded-chip text-left',
                FOCUS,
              )}
            >
              <span className="flex size-8.5 shrink-0 items-center justify-center">
                <CheckMark state={state} />
              </span>
              {text}
            </button>
          ) : (
            <div className="flex min-w-0 grow items-center gap-1.5">{text}</div>
          )
        ) : (
          <button
            type="button"
            aria-expanded={isShown}
            aria-controls={bodyId}
            onClick={() => {
              onOpenChange(!isShown);
            }}
            className={cn(
              'group/head flex min-h-12 min-w-0 grow items-center gap-1.5 rounded-chip text-left',
              FOCUS,
            )}
          >
            {text}
            <AppIcon
              id="chevron-down"
              size={16}
              className={cn(
                'shrink-0 text-foreground-subtle transition-transform duration-280 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/head:text-foreground',
                !isShown && '-rotate-90',
              )}
            />
          </button>
        )}
      </div>

      <Collapse id={bodyId} isOpen={isShown} pace="calm" className="pb-2">
        {children}
      </Collapse>
    </section>
  );
}

/** What a row needs. */
export type CheckRowProps = {
  /** Ticked, empty, or partly ticked. */
  readonly state: boolean | 'mixed';

  /** Ticks or unticks it. */
  readonly onToggle: () => void;

  /** What its tick is called: "Select Desk lamp". */
  readonly label: string;

  /** Before the name: an `IconWell` (32 for a device, 28 round for an entity). */
  readonly lead?: ReactNode;

  /** Its name. */
  readonly title: ReactNode;

  /** A line under the name. */
  readonly subtitle?: ReactNode;

  /** After the tick: "Added", "Removed". */
  readonly badge?: ReactNode;

  /** A button outside the tick: Choose room, an expander. */
  readonly trailing?: ReactNode;

  /** Whether the row is drawn chosen (Without-a-room). */
  readonly isSelected?: boolean;
};

/**
 * Renders a row.
 *
 * @param props - See {@link CheckRowProps}.
 * @returns The row.
 */
export function CheckRow(props: CheckRowProps) {
  const {
    state,
    onToggle,
    label,
    lead,
    title,
    subtitle,
    badge,
    trailing,
    isSelected = false,
  } = props;

  /**
   * Ticks it from the keyboard, as a native checkbox does with Space - and with Enter too.
   *
   * @param event - The key.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      onToggle();
    }
  };

  return (
    <div
      className={cn(
        'row-lit flex min-h-13 items-center gap-1.5 rounded-tile pr-1.5',
        isSelected && 'bg-primary/12',
      )}
    >
      <div
        role="checkbox"
        aria-checked={state}
        aria-label={label}
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={onKeyDown}
        className={cn(
          'flex min-w-0 grow cursor-pointer items-center gap-2.5 self-stretch rounded-tile pl-2',
          FOCUS,
        )}
      >
        <CheckMark state={state} />
        {lead}
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-ui font-medium text-foreground">{title}</span>
          {subtitle === undefined ? null : (
            <span className="truncate text-ui-sm text-foreground-muted">{subtitle}</span>
          )}
        </span>
      </div>
      {badge}
      {trailing}
    </div>
  );
}
