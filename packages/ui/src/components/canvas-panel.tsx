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
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

import { cn } from '../lib/cn.js';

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

  /** Where it sits over the canvas: position classes only. */
  readonly className?: string;

  /** Optional explicit width in pixels; defaults to the kit width (`w-90`). */
  readonly width?: number;

  /** Optional left-edge resize handle configuration. */
  readonly resize?: CanvasPanelResize;
};

/**
 * Renders the panel.
 *
 * @param props - See {@link CanvasPanelProps}.
 * @returns The panel.
 */
export function CanvasPanel(props: CanvasPanelProps) {
  const { isOpen, label, head, children, foot, viewKey, className, width, resize } = props;
  const [isDragging, setDragging] = useState(false);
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
      aria-label={label}
      aria-hidden={!isOpen}
      inert={!isOpen}
      /* eslint-disable-next-line react/forbid-dom-props -- dynamic user-resized width. */
      style={width === undefined ? undefined : { width }}
      className={cn(
        'canvas-panel flex flex-col rounded-[18px] border border-border-strong bg-surface',
        width === undefined ? 'w-90' : undefined,
        'shadow-[var(--shadow-dialog),var(--shadow-edge)]',
        isOpen ? 'canvas-panel-open' : undefined,
        isDragging ? 'transition-none!' : undefined,
        className,
      )}
    >
      {resize === undefined ? null : (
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
      <div className="flex min-h-0 grow flex-col overflow-hidden rounded-[inherit]">
        <div key={viewKey} className="canvas-panel-view flex min-h-0 grow flex-col">
          {head}
          {/* The scrollbar's room is kept whether or not one is drawn: what the panel holds does not
              narrow, and slide, the moment it grows taller than the panel. */}
          <div className="min-h-0 grow scrollbar-stable overflow-y-auto overscroll-contain">
            {children}
          </div>
          {foot === undefined ? null : (
            <div className="flex shrink-0 items-center gap-2 border-t border-border px-4 py-3">
              {foot}
            </div>
          )}
        </div>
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
};

/**
 * The panel's head: a glyph, the kind over the name, and the close button.
 *
 * @param props - See {@link CanvasPanelHeadProps}.
 * @returns The head.
 */
export function CanvasPanelHead(props: CanvasPanelHeadProps) {
  const { glyph, kind, title, onClose, closeLabel, aside } = props;

  return (
    <div className="flex shrink-0 items-center gap-3 pt-3.5 pr-3 pb-3 pl-4.5">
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
            kind === undefined ? 'text-subhead' : 'text-[15px]/[1.35] tracking-[-0.01em]',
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
  const { title, aside, note, children } = props;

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
