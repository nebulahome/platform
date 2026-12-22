/**
 * A text field whose suggestions open under it (ROOT PLAN_INTEGRATIONS_V2.md D26): the Address
 * field lists the devices heard on the network, the Model field the integration's models, the
 * first run's Town field the towns. The list opens on focus, narrows as the caller filters it by
 * what is typed, and a pick fills the field; typing something that is not listed is allowed too.
 *
 * The list floats over the dialog in the kit's {@link Popover}, as a dropdown's does, so opening it
 * moves nothing. The focus stays in the field: every key is handled there.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn, GroupLabel, IconWell, Kbd, Popover, TextField } from '@nebulahome/ui';

/** One suggestion. */
export type ComboboxOption = {
  /** Its id, unique in the list. */
  readonly id: string;

  /** What it is called. */
  readonly label: string;

  /** The line under it, in mono: "192.168.1.66 · heard just now". */
  readonly detail?: string;

  /** What sits on its left: its icon. */
  readonly lead?: ReactNode;
};

/** What the field needs. */
export type ComboboxProps = {
  /** The field's label. */
  readonly label: string;

  /** What is typed. */
  readonly value: string;

  /** Called with what is typed. */
  readonly onChange: (value: string) => void;

  /** The suggestions, already narrowed by what is typed. */
  readonly options: readonly ComboboxOption[];

  /**
   * Called with the suggestion picked.
   *
   * @param option - The one picked.
   */
  readonly onPick: (option: ComboboxOption) => void;

  /** The list's heading: "Found on your network". */
  readonly listTitle: string;

  /** What the heading says on the right: "14 not added yet", "2 of 14". */
  readonly listCount?: string;

  /** The line at the foot of the list: "Type to filter, or pick one". */
  readonly listHint?: string;

  /**
   * What the list says, in place of suggestions, when there is none for what is typed. Absent, the
   * list stays shut: also while the caller is still looking.
   */
  readonly emptyText?: string | undefined;

  /** Whether what is typed is drawn in mono: an address. */
  readonly isMono?: boolean;

  readonly placeholder?: string;
  readonly hint?: ReactNode;
  readonly error?: string | undefined;
  readonly required?: boolean;
};

/**
 * Renders the field and, while it has focus and something to suggest, the list hanging off it.
 *
 * @param props - See {@link ComboboxProps}.
 * @returns The field.
 */
export function Combobox(props: ComboboxProps) {
  const { t } = useTranslation();
  const listId = useId();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { options, emptyText } = props;
  const isEmpty = options.length === 0;
  const isShown = isOpen && (!isEmpty || emptyText !== undefined);
  const current = Math.min(active, options.length - 1);

  // The arrows move past what the list shows: it follows them.
  useEffect(() => {
    if (isShown) {
      list.current?.children[current]?.scrollIntoView({ block: 'nearest' });
    }
  }, [isShown, current]);

  /**
   * Picks a suggestion and closes the list.
   *
   * @param option - The one picked.
   */
  const pick = (option: ComboboxOption): void => {
    props.onPick(option);
    setOpen(false);
  };

  /**
   * Moves through the list with the arrows, picks with Enter, closes with Escape.
   *
   * @param event - The key pressed in the field.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActive((index) =>
        options.length === 0
          ? 0
          : (index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length,
      );
    } else if (event.key === 'Enter' && isShown) {
      const option = options[current];

      if (option !== undefined) {
        event.preventDefault();
        pick(option);
      }
    } else if (event.key === 'Escape' && isShown) {
      // The list closes; the dialog stays.
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <>
      <TextField
        ref={field}
        label={props.label}
        value={props.value}
        placeholder={props.placeholder}
        hint={props.hint}
        error={props.error}
        required={props.required}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={isShown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={isShown && !isEmpty ? `${listId}-${String(current)}` : undefined}
        className={cn(props.isMono === true && 'font-mono placeholder:font-sans')}
        onFocus={() => {
          setOpen(true);
        }}
        // Still focused after a pick or Escape: a press opens it again, as a dropdown's does.
        onClick={() => {
          setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
        }}
        onChange={(event) => {
          props.onChange(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />

      <Popover
        anchor={field}
        isOpen={isShown}
        onClose={() => {
          setOpen(false);
        }}
        label={props.listTitle}
      >
        <div className="flex shrink-0 items-center justify-between px-3.5 pt-3 pb-1.5">
          <GroupLabel>{props.listTitle}</GroupLabel>
          {props.listCount === undefined ? null : <GroupLabel>{props.listCount}</GroupLabel>}
        </div>
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={props.listTitle}
          // A press on the list - its scrollbar too - leaves the focus in the field.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          className="flex max-h-60 min-h-0 flex-col overflow-y-auto px-1.5 pb-1.5"
        >
          {isEmpty ? (
            <li
              role="option"
              aria-disabled="true"
              aria-selected={false}
              className="px-2.5 py-2 text-ui-sm text-foreground-muted"
            >
              {emptyText}
            </li>
          ) : null}
          {options.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${String(index)}`}
              role="option"
              aria-selected={index === current}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-field px-2.5 py-2',
                index === current ? 'bg-surface-high' : 'hover:bg-surface-high/60',
              )}
              // Down, not click: a click lands after the field's blur has closed the list.
              onMouseDown={() => {
                pick(option);
              }}
              onMouseEnter={() => {
                setActive(index);
              }}
            >
              {option.lead === undefined ? null : (
                <IconWell size={28} look="framed">
                  {option.lead}
                </IconWell>
              )}
              <span className="flex min-w-0 grow flex-col">
                <span className="truncate text-ui font-medium text-foreground">{option.label}</span>
                {option.detail === undefined ? null : (
                  <span className="truncate font-mono text-mono-caption text-foreground-muted">
                    {option.detail}
                  </span>
                )}
              </span>
              {index === current ? (
                <span className="shrink-0">
                  <Kbd>{t('library.addDevice.enterKey', 'Enter')}</Kbd>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {props.listHint === undefined ? null : (
          <p className="shrink-0 border-t border-border px-3.5 py-2 text-caption text-foreground-subtle">
            {props.listHint}
          </p>
        )}
      </Popover>
    </>
  );
}
