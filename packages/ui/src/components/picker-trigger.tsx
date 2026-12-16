/**
 * The closed face of a picker: a field showing what is chosen (a room and its floor), or a filter's
 * facet summing up what is ticked. Either opens the picker's panel; a field also opens it as a
 * letter is typed, that letter already searched for.
 */
import type { KeyboardEvent, ReactNode, Ref } from 'react';

import { cn } from '../lib/cn.js';
import { controlFace } from '../lib/control-face.js';

import { AppIcon } from './app-icon.js';

/** What the trigger needs. */
export type PickerTriggerProps = {
  /** `field`: a form's field; `facet`: a filter in the Filter sheet. */
  readonly look: 'field' | 'facet';

  /** The button: the panel's anchor. */
  readonly ref?: Ref<HTMLButtonElement> | undefined;

  readonly id?: string;

  /** The panel's listbox: its `aria-controls`. */
  readonly listId: string;

  readonly isOpen: boolean;
  readonly onToggle: () => void;

  /** field: a key that opens it with that character as the query (typeahead); facet: none. */
  readonly onTypeahead?: (character: string) => void;

  /** What it is called: "Room", "Area". */
  readonly label: string;

  readonly describedBy?: string | undefined;
  readonly disabled?: boolean;

  /** field: an `IconWell` of 28 (the room's icon, or a dashed one for none). */
  readonly lead?: ReactNode;

  /** field: "Kitchen". */
  readonly value?: ReactNode;

  /** field: muted after the value - its floor. */
  readonly note?: ReactNode;

  /** field: the value drawn muted and regular ("No room"). */
  readonly isPlaceholder?: boolean;

  /** facet: what is ticked, how many more, and whether nothing is. */
  readonly summary?: { readonly text: string; readonly more: number; readonly isEmpty: boolean };
};

/**
 * Renders the trigger.
 *
 * @param props - See {@link PickerTriggerProps}.
 * @returns The combobox button.
 */
export function PickerTrigger(props: PickerTriggerProps) {
  const {
    look,
    ref,
    id,
    listId,
    isOpen,
    onToggle,
    onTypeahead,
    label,
    describedBy,
    disabled = false,
    lead,
    value,
    note,
    isPlaceholder = false,
    summary,
  } = props;

  /**
   * Opens the panel with the arrows, or with a typed letter as its query.
   *
   * @param event - The key.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (isOpen) {
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      onToggle();
    } else if (
      onTypeahead !== undefined &&
      event.key.length === 1 &&
      event.key !== ' ' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      onTypeahead(event.key);
    }
  };

  const chevron = (
    <AppIcon
      id="chevron-down"
      size={16}
      className={cn(
        'ml-auto shrink-0 text-foreground-subtle transition-transform duration-220 ease-[cubic-bezier(0.16,1,0.3,1)]',
        isOpen && 'rotate-180',
      )}
    />
  );

  return (
    <button
      ref={ref}
      type="button"
      id={id}
      role="combobox"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={isOpen}
      aria-controls={listId}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={onToggle}
      onKeyDown={onKeyDown}
      className={cn(
        look === 'field'
          ? cn(
              controlFace({ size: 'large' }),
              'press flex h-11 w-full items-center gap-2.5 pr-3 pl-1.75 text-left',
            )
          : cn(
              controlFace({ size: 'compact' }),
              'press flex w-full items-center gap-1.5 text-left',
              summary !== undefined && !summary.isEmpty && 'border-primary/55 bg-primary/12',
            ),
        isOpen && 'border-primary shadow-focus',
      )}
    >
      {look === 'field' ? (
        <>
          <span
            key={typeof value === 'string' ? value : undefined}
            className="flex min-w-0 grow animate-picker-swap items-center gap-2.5"
          >
            {lead}
            <span className="flex min-w-0 items-baseline gap-2 truncate">
              <span
                className={cn(
                  'truncate',
                  isPlaceholder ? 'font-normal text-foreground-muted' : 'font-medium',
                )}
              >
                {value}
              </span>
              {note === undefined ? null : (
                <span className="shrink-0 text-ui-sm text-foreground-subtle">{note}</span>
              )}
            </span>
          </span>
          {chevron}
        </>
      ) : (
        <>
          <span
            className={cn(
              'truncate',
              summary === undefined || summary.isEmpty
                ? 'font-normal text-foreground-subtle'
                : 'font-medium text-foreground',
            )}
          >
            {summary?.text}
          </span>
          {summary !== undefined && summary.more > 0 ? (
            <span className="shrink-0 rounded-[6px] bg-primary/12 px-1.5 font-mono text-[11px] leading-[18px] text-primary">
              +{summary.more}
            </span>
          ) : null}
          {chevron}
        </>
      )}
    </button>
  );
}
