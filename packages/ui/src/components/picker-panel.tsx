/**
 * The panel every picker drops: an optional heading, a search, a list of rows - a leading block,
 * sections under a heading, a last action row - and an optional footer. In place of all that it
 * can show a form (Add room), the panel sliding to the form's height as the form slides in.
 *
 * Built on {@link Popover}: portalled, placed under its control, closed by a press outside or by
 * Escape. The focus stays in the search the whole time - a press in the panel does not take it -
 * and the arrow keys move a light through the rows (`aria-activedescendant`), the way a combobox's
 * listbox works. Pointing at a row lights it too, in place, so its light fades out behind the
 * pointer (`.row-lit`).
 */
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../lib/cn.js';
import { markMatch } from '../lib/mark-match.js';
import { isMotionReduced } from '../lib/motion.js';
import { queryWords } from '../lib/search-text.js';

import { AppIcon } from './app-icon.js';
import { CheckMark } from './check-mark.js';
import { GroupLabel } from './group-label.js';
import { Popover } from './popover.js';

/** One row of a picker. */
export type PickerOption = {
  readonly value: string;
  readonly label: string;

  /** An `IconWell` of 28: the icon, dashed for none, solid for the chosen one. */
  readonly lead: ReactNode;

  /** On the right: "3 devices", "Empty". */
  readonly meta?: string | undefined;

  /** Muted after the label: the floor of a room that shares its name. */
  readonly note?: string | undefined;

  /** A row that does something rather than being chosen: "Add “bag”", "Add room". */
  readonly isAction?: boolean;
};

/** A group of rows under a heading. */
export type PickerSection = {
  readonly id: string;

  /** A floor's name; none draws no heading. */
  readonly heading?: string;

  readonly options: readonly PickerOption[];
};

/** What is chosen: one value, or a set of them. */
export type PickerSelection =
  | { readonly mode: 'single'; readonly value: string | null }
  | { readonly mode: 'multiple'; readonly values: ReadonlySet<string> };

/** The search row, and what it narrows the list to. */
type PickerSearch =
  | {
      /** Whether the panel has its search row (the default); without one the list takes the keys. */
      readonly hasSearch?: true;
      readonly query: string;
      readonly onQueryChange: (query: string) => void;
      readonly searchLabel: string;
      readonly searchPlaceholder: string;
    }
  | {
      /**
       * No search row: a short list (a few months, some states) the list itself takes the keys
       * for - arrows, Home and End move the light, Space or Enter picks, Escape closes.
       */
      readonly hasSearch: false;
      readonly query?: undefined;
      readonly onQueryChange?: undefined;
      readonly searchLabel?: undefined;
      readonly searchPlaceholder?: undefined;
    };

/** What the panel needs. */
export type PickerPanelProps = PickerSearch & {
  /** The control it hangs off; focused again when Tab leaves the panel. */
  readonly anchor: RefObject<HTMLElement | null>;

  readonly isOpen: boolean;
  readonly onClose: () => void;

  /** The listbox's id: the trigger's `aria-controls`. */
  readonly listId: string;

  /** What the listbox is called. */
  readonly label: string;

  /** Above the search: "Put <b>Lamp</b> in". */
  readonly heading?: ReactNode | undefined;

  /** Rows above a rule, while the query is blank: "No room". */
  readonly leading?: readonly PickerOption[] | undefined;

  /** Under that rule, while the query is blank: the recent rooms. */
  readonly top?: ReactNode | undefined;

  /** The sections, already narrowed to the query by the caller. */
  readonly sections: readonly PickerSection[];

  /** After the sections: "Add “q”". */
  readonly trailing?: PickerOption | undefined;

  /** What is said when a query lists nothing. */
  readonly emptyText?: string | undefined;

  /** What is shown when there is nothing at all and the query is blank. */
  readonly empty?: ReactNode | undefined;

  readonly selection: PickerSelection;

  /** Several at once: the tick of a section's heading. */
  readonly groupState?: ((section: PickerSection) => boolean | 'mixed') | undefined;
  readonly onGroupToggle?: ((section: PickerSection) => void) | undefined;

  /** Picks a row, ticks or unticks it, or runs its action. */
  readonly onActivate: (option: PickerOption) => void;

  /** Under the list: a `PickerFooterAction` or a `PickerFooterClear`. */
  readonly footer?: ReactNode | undefined;

  /** Set: the panel shows this form instead of its list. */
  readonly form?: ReactNode | undefined;

  /** Its width in pixels; the anchor's width when left out. */
  readonly width?: number | undefined;

  /** Which side of the anchor it opens on: `above` when what is under it must stay in sight. */
  readonly side?: 'below' | 'above';

  /**
   * The row lit when the panel opens, is searched or comes back from its form (a tag just made);
   * by default the chosen row (single) or none (multiple).
   */
  readonly startValue?: string | undefined;

  /** Keys in the search before the panel's own: Backspace on an empty search, say. */
  readonly onSearchKeyDown?: ((event: KeyboardEvent<HTMLInputElement>) => void) | undefined;

  /** Where `option.note` renders: `inline` after the label (default) or `subline` under it. */
  readonly noteLayout?: 'inline' | 'subline';
};

/** The curve the panel's motion follows. */
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** How long the panel takes to reach the height of a form or of the list again. */
const MORPH_MS = 220;

/**
 * Keeps a row in view inside the list, never scrolling the page.
 *
 * @param list - The list.
 * @param row - The row.
 */
function keepInView(list: HTMLElement, row: HTMLElement): void {
  const bottom = row.offsetTop + row.offsetHeight;

  if (row.offsetTop < list.scrollTop + 34) {
    list.scrollTop = row.offsetTop - 38;
  } else if (bottom > list.scrollTop + list.clientHeight) {
    list.scrollTop = bottom - list.clientHeight + 4;
  }
}

/**
 * Renders the panel.
 *
 * @param props - See {@link PickerPanelProps}.
 * @returns The panel, or nothing while shut.
 */
export function PickerPanel(props: PickerPanelProps) {
  const {
    anchor,
    isOpen,
    onClose,
    listId,
    label,
    heading,
    leading = [],
    top,
    sections,
    trailing,
    emptyText,
    empty,
    selection,
    groupState,
    onGroupToggle,
    onActivate,
    footer,
    form,
    width,
    side = 'below',
    startValue,
    onSearchKeyDown,
    noteLayout = 'inline',
  } = props;
  const hasSearch = props.hasSearch !== false;
  const query = props.query ?? '';
  const isMultiple = selection.mode === 'multiple';
  const isBlank = query.trim() === '';
  const isForm = form !== undefined;
  const shownLeading = isBlank ? leading : [];
  const listed = sections.flatMap((section) => section.options);
  const order = [...shownLeading, ...listed, ...(trailing === undefined ? [] : [trailing])];

  /**
   * Whether a row is the chosen one, or one of those ticked.
   *
   * @param option - The row.
   * @returns True when chosen.
   */
  const isChosen = (option: PickerOption): boolean =>
    option.isAction !== true &&
    (selection.mode === 'single'
      ? option.value === selection.value
      : selection.values.has(option.value));

  const startAt =
    startValue === undefined
      ? -1
      : order.findIndex((option) => option.value === startValue && option.isAction !== true);
  const start =
    startAt >= 0
      ? startAt
      : isBlank
        ? selection.mode === 'single'
          ? order.findIndex((option) => isChosen(option))
          : -1
        : 0;

  // The lit row lives outside React's state: lighting one must not draw the list again, or the
  // light leaving the last row would not fade.
  const active = useRef(-1);
  const list = useRef<HTMLDivElement>(null);
  // What holds the focus and takes the keys: the search, or the list when there is none.
  const search = useRef<HTMLElement | null>(null);

  /**
   * Lights a row, and tells the search which one.
   *
   * @param index - Its place in the arrow-key order; -1 for none.
   * @param isScrolled - Whether to bring it into view.
   */
  const light = useCallback((index: number, isScrolled: boolean): void => {
    active.current = index;

    const rows = list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [];

    for (const [at, row] of [...rows].entries()) {
      row.toggleAttribute('data-active', at === index);
    }

    const row = index < 0 ? undefined : rows[index];

    if (row === undefined) {
      search.current?.removeAttribute('aria-activedescendant');
    } else {
      search.current?.setAttribute('aria-activedescendant', row.id);

      if (isScrolled && list.current !== null) {
        keepInView(list.current, row);
      }
    }
  }, []);

  // Lit again whenever it opens or the query changes: on the chosen row, the first, or none.
  const lightKey = `${String(isOpen)}|${query}|${String(isForm)}`;
  const litFor = useRef('');
  const wanted = useRef({ key: lightKey, start });

  useLayoutEffect(() => {
    wanted.current = { key: lightKey, start };
  });

  /** Lights the row the panel opens or is searched on, once; otherwise keeps the light. */
  const relight = useCallback((): void => {
    if (litFor.current !== wanted.current.key) {
      litFor.current = wanted.current.key;
      light(wanted.current.start, true);
    } else {
      // Drawn again for another reason (a row ticked): the light stays where it was.
      light(active.current, false);
    }
  }, [light]);

  useLayoutEffect(() => {
    // The popover draws its panel a render after it opens, out of this one: the list's own ref
    // lights it then.
    if (list.current !== null) {
      relight();
    }
  });

  /**
   * Keeps the list, and lights it as it appears.
   *
   * @param element - The list, or null as it goes.
   */
  const listRef = useCallback(
    (element: HTMLDivElement | null): void => {
      list.current = element;

      if (!hasSearch) {
        search.current = element;
        element?.focus({ preventScroll: true });
      }

      if (element !== null) {
        relight();
      }
    },
    [relight, hasSearch],
  );

  /**
   * Focuses the search as it appears, the caret after what is typed.
   *
   * @param input - The search, or null as it goes.
   */
  const focusSearch = useCallback((input: HTMLInputElement | null): void => {
    search.current = input;

    if (input !== null) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, []);

  // The list's place, kept while the form is shown, and the panel's height before a switch.
  const scrolled = useRef(0);
  const body = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  const shownForm = useRef(isForm);
  const [slide, setSlide] = useState<'right' | 'left' | null>(null);
  const [slideFor, setSlideFor] = useState(isForm);

  // Adjusted while rendering, so the content that comes is drawn sliding from its first frame.
  if (slideFor !== isForm) {
    setSlideFor(isForm);
    setSlide(isMotionReduced() ? null : isForm ? 'right' : 'left');
  }

  if (!isOpen && slide !== null) {
    setSlide(null);
  }

  useLayoutEffect(() => {
    const element = body.current;

    if (element === null) {
      return undefined;
    }

    if (shownForm.current === isForm) {
      height.current = element.offsetHeight;

      return undefined;
    }

    shownForm.current = isForm;

    if (!isForm && list.current !== null) {
      list.current.scrollTop = scrolled.current;
    }

    const from = height.current;
    const to = element.offsetHeight;

    height.current = to;

    if (isMotionReduced() || from === 0 || from === to) {
      return undefined;
    }

    // A height measured now and a moment ago: no class can carry it, so it is set on the element.
    element.style.height = `${String(from)}px`;
    element.style.overflow = 'hidden';
    element.getBoundingClientRect();
    element.style.transition = `height ${String(MORPH_MS)}ms ${EASE}`;
    element.style.height = `${String(to)}px`;

    const timer = setTimeout(() => {
      element.style.removeProperty('height');
      element.style.removeProperty('overflow');
      element.style.removeProperty('transition');
    }, MORPH_MS + 20);

    return () => {
      clearTimeout(timer);
    };
  }, [isForm]);

  /**
   * Moves the light with the arrows, picks with Enter, and leaves with Tab.
   *
   * @param event - The key.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.target instanceof HTMLInputElement) {
      onSearchKeyDown?.(event as KeyboardEvent<HTMLInputElement>);
    }

    if (event.defaultPrevented) {
      return;
    }

    const count = order.length;
    const at = active.current;

    if (!hasSearch && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();

      if (count > 0) {
        light(event.key === 'Home' ? 0 : count - 1, true);
      }
    } else if (!hasSearch && event.key === 'Escape') {
      event.preventDefault();
      onClose();
      anchor.current?.focus();
    } else if (!hasSearch && event.key === ' ') {
      const option = at < 0 ? undefined : order[at];

      event.preventDefault();

      if (option !== undefined) {
        onActivate(option);
      }
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();

      if (count === 0) {
        return;
      }

      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = at < 0 ? (step === 1 ? 0 : count - 1) : (at + step + count) % count;

      light(next, true);
    } else if (event.key === 'Enter') {
      const option = at < 0 ? undefined : order[at];

      if (option !== undefined) {
        event.preventDefault();
        onActivate(option);
      }
    } else if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
      anchor.current?.focus();
    }
  };

  /**
   * Keeps the focus in the search when the panel is pressed anywhere but a field.
   *
   * @param event - The press.
   */
  const onMouseDown = (event: MouseEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement;

    if (target.closest('input, textarea, select') === null) {
      event.preventDefault();
    }
  };

  const words = queryWords(query);

  // Where each section's rows start in the arrow keys' order.
  const offsets = sections.reduce<number[]>(
    (starts, section, place) => [
      ...starts,
      place === 0
        ? shownLeading.length
        : (starts[place - 1] ?? 0) + (sections[place - 1]?.options.length ?? 0),
    ],
    [],
  );

  /**
   * Lights the row under the pointer.
   *
   * @param event - The pointer arriving over something in the list.
   */
  const onRowHover = (event: MouseEvent<HTMLDivElement>): void => {
    const option = (event.target as HTMLElement).closest<HTMLElement>('[role="option"]');
    const at = Number(option?.dataset['index'] ?? Number.NaN);

    if (!Number.isNaN(at) && at !== active.current) {
      light(at, false);
    }
  };

  /**
   * Draws a row.
   *
   * @param option - The row.
   * @param at - Its place in the arrow keys' order.
   * @returns The option.
   */
  const row = (option: PickerOption, at: number) => {
    const chosen = isChosen(option);

    return (
      // The focus stays in the search, which takes the keys for every row
      // (aria-activedescendant): a row is pressed, never focused.
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events
      <div
        key={`${option.isAction === true ? 'action' : 'option'}-${option.value}`}
        id={`${listId}-${String(at)}`}
        role="option"
        aria-selected={chosen}
        tabIndex={-1}
        data-index={at}
        onClick={() => {
          onActivate(option);
        }}
        className={cn(
          'row-lit flex min-h-9.5 cursor-pointer items-center gap-2.5 rounded-chip py-1 pr-2.5 pl-1.5 text-ui text-foreground-muted pointer-coarse:min-h-11',
          chosen && (isMultiple ? 'text-foreground' : 'font-medium text-foreground'),
          option.isAction === true && 'text-primary',
        )}
      >
        {isMultiple && option.isAction !== true ? <CheckMark state={chosen} /> : null}
        {option.lead}
        {noteLayout === 'subline' ? (
          <span className="flex min-w-0 grow flex-col">
            <span className="truncate">
              {markMatch(option.label, words, 'rounded-[3px] bg-primary/12 text-primary')}
            </span>
            {option.note === undefined ? null : (
              <span className="truncate text-caption text-foreground-subtle">{option.note}</span>
            )}
          </span>
        ) : (
          <>
            <span className="grow truncate">
              {markMatch(option.label, words, 'rounded-[3px] bg-primary/12 text-primary')}
            </span>
            {option.note === undefined ? null : (
              <span className="shrink-0 text-caption text-foreground-subtle">{option.note}</span>
            )}
          </>
        )}
        {option.meta === undefined ? null : (
          <span className="shrink-0 text-caption font-normal text-foreground-subtle tabular">
            {option.meta}
          </span>
        )}
      </div>
    );
  };

  const isEmpty = isBlank && order.length === 0 && empty !== undefined;

  const listView = (
    <>
      {heading === undefined ? null : (
        <div className="border-b border-border px-3.5 py-2.5 text-ui-sm text-foreground-muted">
          {heading}
        </div>
      )}

      {props.hasSearch === false ? null : (
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3 text-foreground-subtle">
          <AppIcon id="search" size={16} />
          <input
            ref={focusSearch}
            type="search"
            value={query}
            aria-label={props.searchLabel}
            placeholder={props.searchPlaceholder}
            spellCheck={false}
            autoComplete="off"
            aria-controls={listId}
            onChange={(event) => {
              props.onQueryChange(event.target.value);
            }}
            onKeyDown={onKeyDown}
            className="min-w-0 grow bg-transparent text-ui text-foreground outline-none placeholder:text-foreground-subtle [&::-webkit-search-cancel-button]:appearance-none"
          />
        </div>
      )}

      {isEmpty ? (
        <div className="px-5 pt-6.5 pb-5.5 text-center">{empty}</div>
      ) : (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={hasSearch ? -1 : 0}
          aria-label={label}
          {...(hasSearch ? {} : { onKeyDown })}
          aria-multiselectable={isMultiple}
          onScroll={(event) => {
            scrolled.current = event.currentTarget.scrollTop;
          }}
          /* eslint-disable-next-line jsx-a11y/mouse-events-have-key-events -- the keys light a row
             from the search, which keeps the focus; the pointer lights the one under it. */
          onMouseOver={onRowHover}
          className="relative max-h-75 overflow-y-auto overscroll-contain p-1"
        >
          {shownLeading.length === 0 ? null : (
            <>
              {shownLeading.map((option, at) => row(option, at))}
              <div className="mx-1.5 my-1 h-px bg-border" />
            </>
          )}
          {isBlank ? top : null}

          {sections.map((section, place) => {
            const state = groupState?.(section);
            const isFirst = place === 0;

            return (
              <div
                key={section.id}
                role="group"
                aria-label={section.heading}
                className={cn('mt-1 border-t border-border', isFirst && 'mt-0 border-t-0')}
              >
                {section.heading === undefined ? null : (
                  <div className="sticky -top-1 z-1 bg-surface px-2.5 pt-3 pb-1.5">
                    {isMultiple && state !== undefined ? (
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={state}
                        tabIndex={-1}
                        onClick={() => {
                          onGroupToggle?.(section);
                        }}
                        className="group/head flex items-center gap-2"
                      >
                        <CheckMark
                          state={state}
                          className={cn(
                            state === false && 'group-hover/head:border-foreground-subtle',
                          )}
                        />
                        <GroupLabel className="transition-colors group-hover/head:text-foreground">
                          {section.heading}
                        </GroupLabel>
                      </button>
                    ) : (
                      <GroupLabel>{section.heading}</GroupLabel>
                    )}
                  </div>
                )}
                {section.options.map((option, at) => row(option, (offsets[place] ?? 0) + at))}
              </div>
            );
          })}

          {!isBlank && listed.length === 0 && emptyText !== undefined ? (
            <p className="m-2.5 text-caption text-foreground-subtle">{emptyText}</p>
          ) : null}

          {trailing === undefined ? null : row(trailing, order.length - 1)}
        </div>
      )}

      {footer === undefined ? null : (
        <div className="shrink-0 border-t border-border p-1.5">{footer}</div>
      )}
    </>
  );

  return (
    <Popover
      anchor={anchor}
      isOpen={isOpen}
      onClose={onClose}
      label={label}
      hasExit
      side={side}
      {...(width === undefined ? {} : { width })}
      // Rows light up in the raised surface, so the panel is the plain one (the mockups' look).
      className={cn('bg-surface', isForm && 'overflow-visible')}
    >
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- not a control: it
          only keeps a press in the panel from taking the focus out of the search. */}
      <div
        ref={body}
        onMouseDown={onMouseDown}
        className={cn(
          'flex min-h-0 flex-col',
          !isForm && 'overflow-hidden',
          slide === 'right' && 'animate-picker-in-right',
          slide === 'left' && 'animate-picker-in-left',
        )}
      >
        {isForm ? form : listView}
      </div>
    </Popover>
  );
}

/** What the footer's action needs. */
export type PickerFooterActionProps = {
  readonly label: string;
  readonly onPress: () => void;
};

/**
 * The one action of a picker's footer: "Add room", "Add tag".
 *
 * @param props - See {@link PickerFooterActionProps}.
 * @returns The button.
 */
export function PickerFooterAction(props: PickerFooterActionProps) {
  return (
    <button
      type="button"
      onClick={props.onPress}
      className="group/action press flex h-9 w-full items-center justify-center gap-2 rounded-chip bg-primary/12 text-ui font-medium text-primary hover:bg-primary/20"
    >
      <AppIcon
        id="plus"
        size={16}
        className="transition-transform duration-220 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/action:rotate-90"
      />
      {props.label}
    </button>
  );
}

/** What the footer's clear needs. */
export type PickerFooterClearProps = {
  /** How many are ticked; none disables it, in place. */
  readonly count: number;
  readonly onClear: () => void;
};

/**
 * Clears what a filter's picker has ticked: "Clear 3". With nothing ticked it stays, disabled, so
 * the panel never changes height.
 *
 * @param props - See {@link PickerFooterClearProps}.
 * @returns The button.
 */
export function PickerFooterClear(props: PickerFooterClearProps) {
  const { t } = useTranslation();
  const { count, onClear } = props;

  return (
    <button
      type="button"
      disabled={count === 0}
      onClick={onClear}
      className="press flex h-9 w-full items-center justify-center gap-2 rounded-chip bg-surface-raised text-ui text-foreground-muted transition-[color,background-color,opacity] duration-120 hover:enabled:text-foreground disabled:opacity-45"
    >
      <AppIcon id="x" size={14} />
      {count > 0
        ? t('ui.pickerPanel.clearCount', 'Clear {{count}}', { count })
        : t('ui.pickerPanel.clear', 'Clear')}
    </button>
  );
}
