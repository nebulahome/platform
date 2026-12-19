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

  /** `field`: `large` (44 px, default) or `medium` (38 px). */
  readonly size?: 'large' | 'medium';

  /** What opening the trigger reveals: a combobox `listbox` (default) or a `dialog`. */
  readonly popup?: 'listbox' | 'dialog';

  /** The button: the panel's anchor. */
  readonly ref?: Ref<HTMLButtonElement> | undefined;

  readonly id?: string;

  /** The panel's listbox id: its `aria-controls` when `popup` is `listbox`. */
  readonly listId?: string | undefined;

  readonly isOpen: boolean;
  readonly onToggle: () => void;

  /** field: a key that opens it with that character as the query (typeahead); facet: none. */
  readonly onTypeahead?: (character: string) => void;

  /** What it is called: "Room", "Area". */
  readonly label: string;

  readonly describedBy?: string | undefined;
  readonly disabled?: boolean;

  /** Native tooltip text on the trigger button. */
  readonly title?: string | undefined;

  /** Draws the trigger in its invalid (danger border) state. */
  readonly isInvalid?: boolean;

  /** field: an `IconWell` (the room's icon, or a dashed one for none). */
  readonly lead?: ReactNode;

  /** field: "Kitchen". */
  readonly value?: ReactNode;

  /** field: key for the swap wrapper so `animate-picker-swap` replays on change. */
  readonly valueKey?: string | undefined;

  /** field: prevents the value from shrinking before the note truncates. */
  readonly isValueKept?: boolean;

  /** field: draws the value in monospace (`font-mono text-mono-ui`). */
  readonly isValueMono?: boolean;

  /** field: muted after the value - its floor. */
  readonly note?: ReactNode;

  /** field: shown before the chevron (for example a member count). */
  readonly trailing?: ReactNode;

  /** field: the value drawn muted and regular ("No room"). */
  readonly isPlaceholder?: boolean;

  /** facet: what is ticked, how many more, and whether nothing is. */
  readonly summary?: { readonly text: string; readonly more: number; readonly isEmpty: boolean };
};

/**
 * Renders the trigger.
 *
 * @param props - See {@link PickerTriggerProps}.
 * @returns The trigger button.
 */
export function PickerTrigger(props: PickerTriggerProps) {
  const {
    look,
    size = 'large',
    popup = 'listbox',
    ref,
    id,
    listId,
    isOpen,
    onToggle,
    onTypeahead,
    label,
    describedBy,
    disabled = false,
    title,
    isInvalid = false,
    lead,
    value,
    valueKey,
    isValueKept = false,
    isValueMono = false,
    note,
    trailing,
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

  const isDialog = popup === 'dialog';
  const isMediumField = look === 'field' && size === 'medium';

  const chevron = (
    <AppIcon
      id="chevron-down"
      size={16}
      className={cn(
        'shrink-0 text-foreground-subtle transition-transform duration-220 ease-[cubic-bezier(0.16,1,0.3,1)]',
        look === 'facet' && 'ml-auto',
        isOpen && 'rotate-180',
      )}
    />
  );

  return (
    <button
      ref={ref}
      type="button"
      id={id}
      title={title}
      role={isDialog ? undefined : 'combobox'}
      aria-label={label}
      aria-haspopup={popup}
      aria-expanded={isOpen}
      aria-controls={isDialog ? undefined : listId}
      aria-describedby={describedBy}
      aria-invalid={isInvalid || undefined}
      disabled={disabled}
      onClick={onToggle}
      onKeyDown={onKeyDown}
      className={cn(
        look === 'field'
          ? isMediumField
            ? cn(
                controlFace({ size: 'medium', isInvalid }),
                'press flex w-full items-center gap-2.5 pr-2.5 text-left',
                lead !== undefined && 'pl-1.25',
              )
            : cn(
                controlFace({ size: 'large', isInvalid }),
                'press flex h-11 w-full items-center gap-2.5 pr-3 pl-1.75 text-left',
              )
          : cn(
              controlFace({ size: 'compact', isInvalid }),
              'press flex w-full items-center gap-1.5 text-left',
              summary !== undefined &&
                !summary.isEmpty &&
                !isInvalid &&
                'border-primary/55 bg-primary/12',
            ),
        isOpen && (isInvalid ? 'border-danger shadow-focus' : 'border-primary shadow-focus'),
      )}
    >
      {look === 'field' ? (
        <>
          <span
            key={valueKey ?? (typeof value === 'string' ? value : undefined)}
            className="flex min-w-0 grow animate-picker-swap items-center gap-2.5"
          >
            {lead}
            <span className="flex min-w-0 items-baseline gap-2 truncate">
              <span
                className={cn(
                  isValueKept ? 'shrink-0' : 'truncate',
                  isPlaceholder ? 'font-normal text-foreground-muted' : 'font-medium',
                  isValueMono && 'font-mono text-mono-ui',
                )}
              >
                {value}
              </span>
              {note === undefined ? null : (
                <span
                  className={cn(
                    'text-ui-sm text-foreground-subtle',
                    isMediumField ? 'min-w-0 shrink-[100] truncate' : 'shrink-0',
                  )}
                >
                  {note}
                </span>
              )}
            </span>
          </span>
          {trailing === undefined ? null : (
            <span className="shrink-0 text-ui-sm text-foreground-muted tabular-nums">
              {trailing}
            </span>
          )}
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
