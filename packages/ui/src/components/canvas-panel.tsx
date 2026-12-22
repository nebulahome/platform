/**
 * The panel over a canvas: at its right edge on a wide screen. Not modal: the canvas stays usable.
 *
 * An automation's tree keeps the page; what is open of it - a block, the automation's details, its
 * history - slides in over the tree's right edge in one panel, and slides out again. One at a
 * time: what it shows changes in place, the new content rising in as the old goes; the same view
 * drawn again keeps where it was scrolled to.
 *
 * Its head names what it shows, its body scrolls, its foot holds what is done to it. Its sections
 * are titled in small capitals beside a square in the lane's colour.
 */
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';

import { cn } from '../lib/cn.js';
import { isMotionReduced, playMotion } from '../lib/motion.js';
import { useIsPhone } from '../lib/phone.js';

import { AppIcon } from './app-icon.js';
import { GroupLabel } from './group-label.js';
import { IconButton } from './icon-button.js';

/** Drag-resizing bounds and callbacks for a {@link CanvasPanel}. */
export type CanvasPanelResize = {
  /** Narrowest width in pixels. */
  readonly min: number;

  /** Widest width in pixels. */
  readonly max: number;

  /** Called with the clamped width as the panel is resized. */
  readonly onChange: (width: number) => void;

  /** Called when a pointer drag begins (`true`) or ends (`false`). */
  readonly onDraggingChange?: (isDragging: boolean) => void;

  /** Accessible label for the resize separator. */
  readonly label?: string;
};

/** How far the resize handle keeps from the panel's rounded corners. */
const RESIZE_MIN_CANVAS_ROOM = 280;

/** How much one arrow press resizes the panel. */
const RESIZE_KEY_STEP = 16;

/** The panel on a phone: a sheet from the bottom, half the page tall or nearly all of it. */
export type CanvasPanelSheet = {
  /** Closes the panel: the handle dragged down. */
  readonly onClose: () => void;

  /** What the handle says while the sheet is half the page, and while it is tall. */
  readonly growLabel: string;
  readonly shrinkLabel: string;
};

/** How tall the sheet opens, a CSS length: what is under it keeps this much room. */
export const SHEET_HEIGHT = '52dvh';

/** How far the handle is dragged for the sheet to grow, shrink or close. */
const SHEET_DRAG = 56;

/** Less than this and the handle was pressed, not dragged. */
const SHEET_SLOP = 6;

/** What the panel needs. */
export type CanvasPanelProps = {
  /** Whether it is in; out, it slides off the canvas's edge. */
  readonly isOpen: boolean;

  /** What it shows, announced as the region's name. */
  readonly label: string;

  /** Its head: a `CanvasPanelHead`. */
  readonly head: ReactNode;

  /** Its body, which scrolls. */
  readonly children: ReactNode;

  /** What sits under the body: what is done to what it shows. */
  readonly foot?: ReactNode;

  /**
   * Which view it shows: a new one rises in over the last, and starts at its top; the same one
   * drawn again keeps its place.
   */
  readonly viewKey?: string;

  /**
   * How a new view takes the place of the last: it rises in (the default), or the last dissolves
   * over it and nothing moves, for a panel whose views are much alike.
   */
  readonly swap?: 'rise' | 'dissolve';

  /** Where it sits over the canvas: position classes only. */
  readonly className?: string;

  /** Its colour (`--lane`), when no class can carry it: a lamp's own. */
  readonly tint?: string;

  /** Optional explicit width in pixels; defaults to the kit width (`w-90`). */
  readonly width?: number;

  /** Optional left-edge resize handle configuration. */
  readonly resize?: CanvasPanelResize;

  /** Makes it a sheet from the bottom on a phone, which its width and resizing do not touch. */
  readonly sheet?: CanvasPanelSheet;
};

/** How long the last view takes to dissolve, and a bar to glide to its new value. */
const DISSOLVE_MS = 320;
const GLIDE_MS = 520;

/** Which view each picture was taken of. */
const PICTURED = new WeakMap<HTMLElement, HTMLElement>();

/**
 * Leaves a picture of a view over the one that takes its place, and fades it away. A copy, not the
 * view itself: what is going can no longer change, nor be reached.
 *
 * @param view - The view that is going, still in the page.
 */
function dissolve(view: HTMLElement): void {
  if (isMotionReduced() || typeof view.animate !== 'function' || view.parentElement === null) {
    return;
  }

  const picture = view.cloneNode(true) as HTMLElement;
  const scrolled = view.querySelector('[data-panel-body]')?.scrollTop ?? 0;

  picture.inert = true;
  picture.setAttribute('aria-hidden', 'true');
  picture.dataset['leaving'] = '';
  picture.classList.add('canvas-panel-leaving');

  for (const named of picture.querySelectorAll('[id]')) {
    named.removeAttribute('id');
  }

  PICTURED.set(picture, view);
  view.parentElement.append(picture);

  const body = picture.querySelector('[data-panel-body]');

  if (body !== null) {
    body.scrollTop = scrolled;
  }

  const fade = playMotion(picture, [{ opacity: 1 }, { opacity: 0 }], {
    duration: DISSOLVE_MS,
    easing: 'ease',
    fill: 'forwards',
  });

  if (fade === null) {
    picture.remove();
  } else {
    fade.addEventListener('finish', () => {
      picture.remove();
    });
  }
}

/**
 * The picture the last view left, the older ones and any of the view itself taken away: in
 * development React puts every view in twice, and takes a picture of it in between.
 *
 * @param view - The view just put in.
 * @returns The picture, when there is one.
 */
function lastPicture(view: HTMLElement): HTMLElement | undefined {
  const pictures = [
    ...(view.parentElement?.querySelectorAll<HTMLElement>(':scope > [data-leaving]') ?? []),
  ];
  const last = pictures.findLast((picture) => PICTURED.get(picture) !== view);

  for (const picture of pictures) {
    if (picture !== last) {
      picture.remove();
    }
  }

  return last;
}

/**
 * Moves each bar of a new view from where the same bar stood in the last.
 *
 * @param view - The view just put in.
 */
function glideBars(view: HTMLElement): void {
  const last = lastPicture(view);

  if (last === undefined) {
    return;
  }

  const before = new Map(
    [...last.querySelectorAll<HTMLElement>('[data-glide]')].map((bar) => [
      bar.dataset['glide'],
      bar.style.getPropertyValue('--slider-at'),
    ]),
  );

  for (const bar of view.querySelectorAll<HTMLElement>('[data-glide]')) {
    const from = before.get(bar.dataset['glide']);

    if (from !== undefined && from !== '') {
      playMotion(
        bar,
        [{ '--slider-at': from }, { '--slider-at': bar.style.getPropertyValue('--slider-at') }],
        { duration: GLIDE_MS, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    }
  }
}

/**
 * One view of the panel, mounted anew for each `viewKey`.
 *
 * @param props - What it holds.
 * @param props.swap - How it comes in, or goes.
 * @param props.isOpen - Whether the panel is in: out of sight, nothing dissolves.
 * @param props.children - Its head, body and foot.
 * @returns The view.
 */
function PanelView(props: {
  readonly swap: 'rise' | 'dissolve';
  readonly isOpen: boolean;
  readonly children: ReactNode;
}) {
  const { swap, isOpen, children } = props;
  const isDissolving = swap === 'dissolve' && isOpen;
  const element = useRef<HTMLDivElement>(null);
  const isLive = useRef(isDissolving);

  // Read when it goes, by which time a panel that closed has said so.
  useLayoutEffect(() => {
    isLive.current = isDissolving;
  }, [isDissolving]);

  useLayoutEffect(() => {
    const view = element.current;

    if (view === null) {
      return undefined;
    }

    glideBars(view);

    return () => {
      if (isLive.current) {
        dissolve(view);
      }
    };
  }, []);

  return (
    <div
      ref={element}
      className={cn('flex min-h-0 grow flex-col', swap === 'rise' && 'canvas-panel-view')}
    >
      {children}
    </div>
  );
}

/**
 * The handle at the top of the sheet: pressed, the sheet grows or shrinks; dragged, it follows.
 *
 * @param props - What it says and does.
 * @param props.label - What a press does.
 * @param props.isTall - Whether the sheet is tall now.
 * @param props.onPull - Called as it is dragged, with how far: down is positive.
 * @param props.onRelease - Called when let go, with how far; 0 for a press from the keys.
 * @returns The handle.
 */
function SheetHandle(props: {
  readonly label: string;
  readonly isTall: boolean;
  readonly onPull: (by: number) => void;
  readonly onRelease: (by: number) => void;
}) {
  const { label, isTall, onPull, onRelease } = props;
  const from = useRef<number | null>(null);

  /**
   * Lets the handle go.
   *
   * @param event - The pointer.
   */
  const release = (event: PointerEvent<HTMLButtonElement>): void => {
    if (from.current !== null) {
      const by = event.type === 'pointercancel' ? SHEET_SLOP : event.clientY - from.current;

      from.current = null;
      onRelease(by);
    }
  };

  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={isTall}
      className="absolute inset-x-0 top-0 z-10 flex h-7 touch-none justify-center pt-2 focus-visible:outline-none [&:focus-visible>span]:bg-primary"
      onPointerDown={(event) => {
        from.current = event.clientY;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (from.current !== null) {
          onPull(event.clientY - from.current);
        }
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onRelease(0);
        }
      }}
    >
      <span aria-hidden="true" className="h-1.25 w-10 rounded-pill bg-foreground-subtle" />
    </button>
  );
}

/**
 * Renders the panel.
 *
 * @param props - See {@link CanvasPanelProps}.
 * @returns The panel.
 */
export function CanvasPanel(props: CanvasPanelProps) {
  const {
    isOpen,
    label,
    head,
    children,
    foot,
    viewKey,
    className,
    width,
    resize,
    swap = 'rise',
    tint,
    sheet,
  } = props;
  const isPhone = useIsPhone();
  const isSheet = sheet !== undefined && isPhone;
  const [isTall, setTall] = useState(false);

  // How far the sheet's handle is from where it was taken: down is positive.
  const [pull, setPull] = useState(0);
  const style: CSSProperties & Record<`--${string}`, string> = {
    ...(isSheet
      ? {
          height: `calc(${isTall ? '100% - 56px' : SHEET_HEIGHT} + ${String(Math.max(0, -pull))}px)`,
          '--sheet-pull': `${String(Math.max(0, pull))}px`,
        }
      : width === undefined
        ? {}
        : { width }),
    ...(tint === undefined ? {} : { '--lane': tint }),
  };
  const [isDragging, setDragging] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);

  // What opened it, or what it shows now, has the focus back when it closes with the focus inside:
  // what cannot be reached any more would drop it to the top of the page.
  useLayoutEffect(() => {
    const { activeElement } = document;
    const isInside = panel.current?.contains(activeElement) === true;

    if (isOpen && !isInside) {
      opener.current = activeElement;
    } else if (!isOpen && isInside && opener.current instanceof HTMLElement) {
      opener.current.focus({ preventScroll: true });
    }
  }, [isOpen, viewKey]);

  // The next time it opens, it opens half the page tall.
  if (!isOpen && isTall) {
    setTall(false);
  }
  const dragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);

  /**
   * Clamps a candidate panel width to the configured bounds and available viewport room.
   *
   * @param next - Desired width in pixels.
   * @returns Clamped integer width.
   */
  const clampWidth = (next: number): number => {
    if (resize === undefined) {
      return next;
    }

    const viewportLimit =
      typeof globalThis.window === 'undefined'
        ? resize.max
        : Math.max(resize.min, globalThis.innerWidth - RESIZE_MIN_CANVAS_ROOM);
    const effectiveMax = Math.min(resize.max, viewportLimit);

    return Math.round(Math.min(effectiveMax, Math.max(resize.min, next)));
  };

  /**
   * Starts a pointer resize gesture from the left edge handle.
   *
   * @param event - Pointer down event.
   */
  const onResizeStart = (event: PointerEvent<HTMLDivElement>): void => {
    if (resize === undefined || event.button !== 0) {
      return;
    }

    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const measuredWidth = event.currentTarget.parentElement?.getBoundingClientRect().width;
    const startWidth =
      width ?? (measuredWidth !== undefined && measuredWidth > 0 ? measuredWidth : resize.min);

    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth };
    setDragging(true);
    resize.onDraggingChange?.(true);
  };

  /**
   * Updates panel width while dragging.
   *
   * @param event - Pointer move event.
   */
  const onResizeMove = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;

    if (resize === undefined || drag?.pointerId !== event.pointerId) {
      return;
    }

    // Anchored to the right edge: dragging left widens the panel.
    resize.onChange(clampWidth(drag.startWidth + (drag.startX - event.clientX)));
  };

  /**
   * Ends an active pointer resize gesture.
   *
   * @param event - Pointer up, cancel, or lost-capture event.
   */
  const onResizeEnd = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;

    if (resize === undefined || drag?.pointerId !== event.pointerId) {
      return;
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    dragRef.current = null;
    setDragging(false);
    resize.onDraggingChange?.(false);
  };

  /**
   * Handles keyboard resizing on the separator.
   *
   * @param event - Keyboard event.
   */
  const onResizeKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (resize === undefined) {
      return;
    }

    const current = width ?? resize.min;

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      resize.onChange(clampWidth(current + RESIZE_KEY_STEP));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      resize.onChange(clampWidth(current - RESIZE_KEY_STEP));
    } else if (event.key === 'Home') {
      event.preventDefault();
      resize.onChange(resize.min);
    }
  };

  return (
    <aside
      ref={panel}
      aria-label={label}
      aria-hidden={!isOpen}
      inert={!isOpen}
      /* eslint-disable-next-line react/forbid-dom-props -- dynamic user-resized width, and a colour known only at run time. */
      style={style}
      className={cn(
        'canvas-panel flex flex-col border border-border-strong bg-surface',
        isSheet ? 'canvas-panel-sheet rounded-t-[22px] border-b-0' : 'rounded-[18px]',
        width === undefined && !isSheet ? 'w-90' : undefined,
        'shadow-[var(--shadow-dialog),var(--shadow-edge)]',
        isOpen ? 'canvas-panel-open' : undefined,
        isDragging || pull !== 0 ? 'transition-none!' : undefined,
        className,
      )}
    >
      {isSheet ? (
        <SheetHandle
          label={isTall ? sheet.shrinkLabel : sheet.growLabel}
          isTall={isTall}
          onPull={setPull}
          onRelease={(by) => {
            setPull(0);

            if (Math.abs(by) < SHEET_SLOP) {
              setTall(!isTall);
            } else if (by < -SHEET_DRAG) {
              setTall(true);
            } else if (by > SHEET_DRAG) {
              if (isTall) {
                setTall(false);
              } else {
                sheet.onClose();
              }
            }
          }}
        />
      ) : null}
      {resize === undefined || isSheet ? null : (
        /* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- WAI-ARIA window splitter uses a focusable separator with arrow-key and pointer resizing. */
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={resize.label ?? label}
          aria-valuemin={resize.min}
          aria-valuemax={resize.max}
          aria-valuenow={Math.round(width ?? resize.min)}
          tabIndex={isOpen ? 0 : -1}
          onPointerDown={onResizeStart}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
          onLostPointerCapture={onResizeEnd}
          onDoubleClick={() => {
            resize.onChange(resize.min);
          }}
          onKeyDown={onResizeKeyDown}
          className="group absolute inset-y-3 left-0 z-20 flex w-2 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center rounded-full focus-visible:outline-none"
        >
          {/* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
          <span
            aria-hidden="true"
            className={cn(
              'h-full w-0.5 rounded-full transition-colors',
              isDragging
                ? 'bg-primary/60'
                : 'bg-transparent group-hover:bg-foreground-subtle/40 group-focus-visible:bg-primary',
            )}
          />
        </div>
      )}
      <div
        className={cn(
          'relative flex min-h-0 grow flex-col overflow-hidden rounded-[inherit]',
          isSheet && 'pt-3',
        )}
      >
        <PanelView key={viewKey} swap={swap} isOpen={isOpen}>
          {head}
          {/* The scrollbar's room is kept whether or not one is drawn: what the panel holds does not
              narrow, and slide, the moment it grows taller than the panel. */}
          <div
            data-panel-body=""
            className="min-h-0 grow scrollbar-stable overflow-y-auto overscroll-contain"
          >
            {children}
          </div>
          {foot === undefined ? null : (
            <div className="flex shrink-0 items-center gap-2 border-t border-border px-4 py-3">
              {foot}
            </div>
          )}
        </PanelView>
      </div>
    </aside>
  );
}

/** What the panel's head needs. */
export type CanvasPanelHeadProps = {
  /** The glyph of what it shows: a `BlockGlyph` for a block. */
  readonly glyph?: ReactNode;

  /** What kind of thing it is, over its name: SET ENTITY. */
  readonly kind?: string;

  /** Its name, up to two lines. */
  readonly title: ReactNode;

  /** Closes the panel. */
  readonly onClose: () => void;

  /** What the close button says: "Close (Esc)". */
  readonly closeLabel: string;

  /** A control before the close button, for what the panel shows: History's period. */
  readonly aside?: ReactNode;

  /** `large`: a bigger name, over a wash of the lane's colour that fades into the panel. */
  readonly size?: 'medium' | 'large';
};

/**
 * The panel's head: a glyph, the kind over the name, and the close button.
 *
 * @param props - See {@link CanvasPanelHeadProps}.
 * @returns The head.
 */
export function CanvasPanelHead(props: CanvasPanelHeadProps) {
  const { glyph, kind, title, onClose, closeLabel, aside, size = 'medium' } = props;
  const isLarge = size === 'large';

  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-3',
        isLarge ? 'pt-4 pr-2.5 pb-2.5 pl-4' : 'pt-3.5 pr-3 pb-3 pl-4.5',
      )}
    >
      {isLarge ? (
        // Under all the panel holds, over its own ground.
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-36 rounded-t-[inherit] bg-[linear-gradient(180deg,color-mix(in_srgb,var(--lane)_17%,transparent),transparent)] transition-colors"
        />
      ) : null}
      {glyph}
      <div className="flex min-w-0 grow flex-col gap-0.5">
        {kind === undefined ? null : (
          <GroupLabel tone="lane" className="font-sans font-medium tracking-[0.04em]">
            {kind}
          </GroupLabel>
        )}
        <h2
          className={cn(
            'line-clamp-2 font-medium text-foreground',
            isLarge
              ? 'text-[17px]/[1.35] tracking-[-0.015em]'
              : kind === undefined
                ? 'text-subhead'
                : 'text-[15px]/[1.35] tracking-[-0.01em]',
          )}
        >
          {title}
        </h2>
      </div>
      {aside}
      <IconButton label={closeLabel} onClick={onClose}>
        <AppIcon id="x" size={16} />
      </IconButton>
    </div>
  );
}

/** What a section of the panel needs. */
export type CanvasPanelSectionProps = {
  /** Its title, in small capitals; left out for a section that needs none. */
  readonly title?: string;

  /** Something at the title's right: "3 of 20". */
  readonly aside?: ReactNode;

  /** A plain line under its fields, for what they cannot say themselves. */
  readonly note?: ReactNode;

  /**
   * Its title in small capitals with the lane's mark and a hairline over it (`ruled`, the default),
   * or a quiet title over a box of rows, which has edges of its own (`plain`).
   */
  readonly look?: 'ruled' | 'plain';

  /** Its fields. */
  readonly children: ReactNode;
};

/**
 * One titled section of the panel's body, a hairline above it unless it is the first or follows
 * the now card.
 *
 * @param props - See {@link CanvasPanelSectionProps}.
 * @returns The section.
 */
export function CanvasPanelSection(props: CanvasPanelSectionProps) {
  const { title, aside, note, look = 'ruled', children } = props;

  if (look === 'plain') {
    return (
      // The panel keeps the scrollbar's room at its right: the box stands as far from one edge as
      // from the other.
      <section
        aria-label={title}
        className="flex flex-col gap-2 pt-1 pr-[calc(0.875rem-var(--scrollbar-size))] pb-4.5 pl-3.5"
      >
        {title === undefined ? null : (
          <h3 className="flex items-center gap-2 px-1 text-ui-sm font-medium text-foreground-muted">
            {title}
            {aside === undefined ? null : (
              <span className="ml-auto font-normal text-foreground-subtle">{aside}</span>
            )}
          </h3>
        )}
        {children}
        {note === undefined ? null : (
          <p className="px-1 text-[12.5px]/[1.45] text-foreground-subtle">{note}</p>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 border-t border-border px-4.5 pt-4 pb-4.5 first:border-t-0 [.now-card+&]:border-t-0 [.now-card+&]:pt-1.5"
    >
      {title === undefined ? null : (
        <h3 className="flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.08em] text-foreground-muted uppercase">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-[2px] bg-[var(--lane)]" />
          {title}
          {aside === undefined ? null : (
            <span className="ml-auto font-sans tracking-[0.02em] text-foreground-subtle normal-case">
              {aside}
            </span>
          )}
        </h3>
      )}
      {children}
      {note === undefined ? null : (
        <p className="-mt-1 text-[12.5px]/[1.45] text-foreground-subtle">{note}</p>
      )}
    </section>
  );
}
