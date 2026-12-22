/**
 * The list a menu button opens: the ⋯ of a detail page, the ▾ of an Install button.
 *
 * A `surface` panel with `shadow-float` under its button, one row per choice - a glyph, the
 * choice, a line saying what it does - a destructive one in `danger`. Opening it moves the focus
 * to the first choice; the arrow keys move along, Escape closes it and gives the focus back to the
 * button, and focus leaving it closes it, which is what a click elsewhere means for a keyboard as
 * well as a mouse.
 *
 * Shared by {@link OverflowMenu} and {@link MenuButton}, which differ only in their button.
 *
 * The list is placed against its button and portalled out (`anchored-list.ts`), as a dropdown's
 * is: a menu whose button sits in a surface of its own - an island over a canvas, a card with a
 * stacking context - would otherwise open under whatever stacks above that surface.
 */
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

import type { UiIconId } from '../icons/ui-set.js';
import { hostFor, useAnchoredPlacement } from '../lib/anchored-list.js';
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { CheckGlyph } from './check-mark.js';
import { Kbd } from './kbd.js';

/**
 * The surface every list that opens over the page sits on: a menu, a select's options, the
 * formula field's suggestions. Where it opens and how high it stacks are the caller's.
 */
export const MENU_SURFACE =
  'reveal rounded-tile border border-border-strong bg-surface p-1 shadow-float';
/** One choice of a menu. */
export type MenuItem = {
  /** What it does, in words. */
  readonly label: string;

  /** What it is listed under: a small line over the first choice of each group. */
  readonly group?: string;

  /** What tells it from the others, when two may share a label; the label when not given. */
  readonly id?: string;

  /** A line under it: what choosing it means. */
  readonly description?: string;

  /** A glyph before it. */
  readonly icon?: UiIconId;

  /** Whether it is the current choice: a drawn tick before it, in place of an icon. */
  readonly isChosen?: boolean;

  /** A choice that destroys something: drawn in `danger`; or its glyph in `warning`. */
  readonly tone?: 'danger' | 'warning';

  /** Whether it can be chosen now. */
  readonly disabled?: boolean;

  /** Something gone, listed for the record: its label struck through, and it cannot be chosen. */
  readonly isStruck?: boolean;

  /** Why it cannot, shown on hover. */
  readonly disabledReason?: string;

  /** The key that does the same, printed at the row's end: `Ctrl D`, `Del`. */
  readonly shortcut?: string;

  /** Called when it is chosen; the menu closes first. */
  readonly onSelect: () => void;
};

/** What the menu's state hands its button. */
export type MenuState = {
  /** Whether the list is open. */
  readonly isOpen: boolean;

  /** Opens or closes it. */
  readonly toggle: () => void;

  /** The button, for the focus to come back to. */
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
};

/** What the menu needs. */
export type MenuProps = {
  /** The choices, in order. */
  readonly items: readonly MenuItem[];

  /** The button that opens it, given the menu's state. */
  readonly trigger: (state: MenuState) => ReactNode;

  /** Which edge of the button the list lines up with, or its middle. */
  readonly align?: 'start' | 'center' | 'end';

  /** How wide the list is: room for a line under each choice, or just the choices. */
  readonly width?: 'narrow' | 'wide';

  /** Anything extra for the outer element. */
  readonly className?: string | undefined;

  /** A small line over the choices, saying what they are: "3 unsaved changes". */
  readonly heading?: string;
};

/** How far a menu keeps from the viewport's edges. */
const VIEWPORT_MARGIN = 8;

/** The tallest a menu gets before its choices scroll: room for six described ones. */
const MAX_MENU_HEIGHT = 420;

/**
 * Renders a button and the list it opens.
 *
 * @param props - See {@link MenuProps}.
 * @returns The menu.
 */
export function Menu(props: MenuProps) {
  const { items, trigger, align = 'end', width = 'narrow', className, heading } = props;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // What the list hangs off: the button, when the trigger hands it `buttonRef`, else the element
  // round the trigger - as wide as the button, or the row it stretches across.
  const anchorRef = useRef<HTMLElement | null>(null);
  const list = useAnchoredPlacement(anchorRef, MAX_MENU_HEIGHT);
  const { placement } = list;
  const isOpen = placement !== null;

  // Where the list is mounted, read off the button as it opens: the dialog it is in, or the body.
  const [host, setHost] = useState<HTMLElement | null>(null);

  // How far the list is moved along to stay in the window: a button near one edge of a phone.
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    const box = isOpen ? listRef.current?.getBoundingClientRect() : undefined;
    const right = globalThis.document.documentElement.clientWidth - VIEWPORT_MARGIN;

    setShift(
      box === undefined
        ? 0
        : box.left < VIEWPORT_MARGIN
          ? VIEWPORT_MARGIN - box.left
          : Math.min(0, right - box.right),
    );
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      listRef.current
        ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
        ?.focus();
    }
  }, [isOpen]);

  /** Opens the list against the button. */
  const open = (): void => {
    const anchor = buttonRef.current ?? wrapperRef.current;

    if (anchor !== null) {
      anchorRef.current = anchor;
      setHost(hostFor(anchor));
      list.open();
    }
  };

  /** Closes the list and gives the focus back to the button. */
  const close = (): void => {
    list.close();
    buttonRef.current?.focus();
  };

  /**
   * Moves along the choices, or closes the list.
   *
   * @param event - The key pressed inside the list.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }

    event.preventDefault();
    const choices = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? []),
    ];
    const at = choices.findIndex((choice) => choice === document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    choices[(at + step + choices.length) % choices.length]?.focus();
  };

  /**
   * Closes the list when the focus leaves the button and the list both. The list is portalled out
   * of this element, so it is asked as well: its focus events still bubble here through React.
   *
   * @param event - The focus leaving an element inside.
   */
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget;

    if (!event.currentTarget.contains(next) && !(listRef.current?.contains(next) ?? false)) {
      list.close();
    }
  };

  return (
    <div ref={wrapperRef} className={cn('relative', className)} onBlur={onBlur}>
      {trigger({
        isOpen,
        buttonRef,

        /** Opens or closes the list. */
        toggle: () => {
          if (isOpen) {
            list.close();
          } else {
            open();
          }
        },
      })}

      {placement === null || host === null
        ? null
        : createPortal(
            <div
              ref={listRef}
              role="menu"
              tabIndex={-1}
              onKeyDown={onKeyDown}
              /* eslint-disable-next-line react/forbid-dom-props -- a position measured from the
                 button as the menu opens, and again whenever anything under it scrolls: a value
                 no class can carry (RULES.md 15.3). */
              style={{
                position: 'fixed',
                maxHeight: placement.maxHeight,
                ...(align === 'end'
                  ? {
                      right:
                        globalThis.document.documentElement.clientWidth -
                        (placement.left + placement.width) -
                        shift,
                    }
                  : {
                      left: placement.left + (align === 'center' ? placement.width / 2 : 0) + shift,
                    }),
                ...(placement.top === undefined ? {} : { top: placement.top }),
                ...(placement.bottom === undefined ? {} : { bottom: placement.bottom }),
              }}
              className={cn(
                'z-50 flex animate-rise flex-col overflow-y-auto',
                MENU_SURFACE,
                align === 'center' && '-translate-x-1/2',
                // As wide as its words: left to itself it is sized from the button it hangs off.
                width === 'wide' ? 'w-72' : 'w-max max-w-72 min-w-48',
              )}
            >
              {heading === undefined ? null : (
                <div className="px-3 pt-1.5 pb-1 text-caption font-medium text-foreground-subtle">
                  {heading}
                </div>
              )}
              <MenuRows items={items} onChoose={close} />
            </div>,
            host,
          )}
    </div>
  );
}

/**
 * The choices, each group under its own small line.
 *
 * @param props - The choices.
 * @param props.items - In order.
 * @param props.onChoose - Closes the menu, before a choice runs.
 * @param props.isSlim - Whether they are a context menu's rows.
 * @returns The rows.
 */
function MenuRows(props: {
  readonly items: readonly MenuItem[];
  readonly onChoose: () => void;
  readonly isSlim?: boolean;
}) {
  const { items, onChoose, isSlim = false } = props;

  return items.map((item, index) => (
    <Fragment key={item.id ?? item.label}>
      {item.group === undefined || item.group === items[index - 1]?.group ? null : (
        <div className="px-3 pt-1.5 pb-1 text-caption font-medium text-foreground-subtle">
          {item.group}
        </div>
      )}
      <MenuRow item={item} onChoose={onChoose} isSlim={isSlim} />
    </Fragment>
  ));
}

/** What a row needs. */
type MenuRowProps = {
  /** The choice. */
  readonly item: MenuItem;

  /** Closes the menu, before the choice runs. */
  readonly onChoose: () => void;

  /** Whether it is a context menu's row: one line, the label in the regular weight. */
  readonly isSlim?: boolean;
};

/**
 * One choice of a menu: its glyph or tick, its words, and the key that does the same.
 *
 * @param props - See {@link MenuRowProps}.
 * @returns The row.
 */
function MenuRow(props: MenuRowProps) {
  const { item, onChoose, isSlim = false } = props;

  return (
    <button
      type="button"
      role="menuitem"
      disabled={item.disabled === true || item.isStruck === true}
      title={item.disabled === true ? item.disabledReason : undefined}
      onClick={() => {
        onChoose();
        item.onSelect();
      }}
      className={cn(
        'flex w-full gap-2.5 rounded-field text-left transition-colors',
        isSlim ? 'items-center px-2.5 py-1.75' : 'items-start px-3 py-2',
        'focus-visible:bg-surface-raised focus-visible:outline-none enabled:hover:bg-surface-raised',
        item.isStruck === true
          ? 'cursor-default opacity-60'
          : 'disabled:cursor-not-allowed disabled:opacity-50',
        item.tone === 'danger' ? 'text-danger' : 'text-foreground',
      )}
    >
      {item.isChosen === true ? (
        <span
          className={cn(
            'flex size-4 shrink-0 items-center justify-center text-primary',
            !isSlim && 'mt-0.5',
          )}
        >
          <CheckGlyph size={14} />
        </span>
      ) : item.icon === undefined ? null : (
        <AppIcon
          id={item.icon}
          size={16}
          className={cn(
            'shrink-0',
            !isSlim && 'mt-0.5',
            item.tone === 'danger'
              ? 'text-danger'
              : item.tone === 'warning'
                ? 'text-warning'
                : 'text-primary',
          )}
        />
      )}
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span
          className={cn(
            'text-ui',
            isSlim ? 'font-normal' : 'font-medium',
            item.isStruck === true && 'line-through',
          )}
        >
          {item.label}
        </span>
        {item.description === undefined ? null : (
          <span className="text-ui-sm text-foreground-subtle">{item.description}</span>
        )}
      </span>
      {item.shortcut === undefined ? null : (
        <span className="ml-auto shrink-0 pl-4">
          <Kbd>{item.shortcut}</Kbd>
        </span>
      )}
    </button>
  );
}

/** What a context menu needs. */
export type ContextMenuProps = {
  /** What the menu is for, announced to a screen reader. */
  readonly label: string;

  /** The choices, in order. */
  readonly items: readonly MenuItem[];

  /** One muted line on top: the name of what the menu acts on. */
  readonly heading?: string | undefined;

  /** Where it opens, in the viewport's pixels; null while it is shut. */
  readonly at: { readonly x: number; readonly y: number } | null;

  /** Called when it closes: a choice, Escape, a press outside. */
  readonly onClose: () => void;
};

/**
 * A menu opened at a point rather than under a button: what a right-click, Shift+F10 or the Menu
 * key opens over the thing under it.
 *
 * Portalled over everything and placed at the point, moved back inside the viewport when it would
 * leave it. Opening it focuses the first choice; arrows, Home and End move along, Enter chooses,
 * and Escape or a press anywhere else closes it and gives the focus back to what had it.
 *
 * @param props - See {@link ContextMenuProps}.
 * @returns The menu, or nothing while shut.
 */
export function ContextMenu(props: ContextMenuProps) {
  const { label, items, heading, at, onClose } = props;
  const listRef = useRef<HTMLDivElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const isOpen = at !== null;

  // Placed before the browser paints, kept inside the viewport by its own measured size.
  useLayoutEffect(() => {
    const element = listRef.current;

    if (at === null || element === null) {
      setPlace(null);

      return;
    }

    const box = element.getBoundingClientRect();

    setPlace({
      left: Math.max(
        VIEWPORT_MARGIN,
        Math.min(at.x, globalThis.innerWidth - box.width - VIEWPORT_MARGIN),
      ),
      top: Math.max(
        VIEWPORT_MARGIN,
        Math.min(at.y, globalThis.innerHeight - box.height - VIEWPORT_MARGIN),
      ),
    });
  }, [at]);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    listRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();

    /**
     * Closes the menu on a press outside it.
     *
     * @param event - The press.
     */
    const onPress = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || listRef.current?.contains(event.target) !== true) {
        onClose();
      }
    };

    document.addEventListener('pointerdown', onPress, true);

    return () => {
      document.removeEventListener('pointerdown', onPress, true);
    };
  }, [isOpen, onClose]);

  /** Closes the menu and gives the focus back to what had it. */
  const close = (): void => {
    onClose();
    before.current?.focus();
  };

  /**
   * Moves along the choices, or closes the menu.
   *
   * @param event - The key pressed inside the menu.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();

      return;
    }

    const choices = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? []),
    ];
    const current = choices.findIndex((choice) => choice === document.activeElement);
    const next =
      event.key === 'ArrowDown'
        ? (current + 1) % choices.length
        : event.key === 'ArrowUp'
          ? (current - 1 + choices.length) % choices.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? choices.length - 1
              : null;

    if (next !== null) {
      event.preventDefault();
      choices[next]?.focus();
    }
  };

  if (at === null) {
    return null;
  }

  return createPortal(
    <div
      ref={listRef}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
      /* eslint-disable-next-line react/forbid-dom-props -- the point it opens at, measured from
         the pointer or the focused element: a value no class can carry. */
      style={place ?? { left: at.x, top: at.y, visibility: 'hidden' }}
      className={cn('fixed z-50 flex min-w-59 animate-rise flex-col', MENU_SURFACE)}
    >
      {heading === undefined ? null : (
        <span className="max-w-65 truncate px-2.5 pt-1.5 pb-1 text-caption text-foreground-subtle">
          {heading}
        </span>
      )}
      <MenuRows items={items} onChoose={close} isSlim />
    </div>,
    document.body,
  );
}
