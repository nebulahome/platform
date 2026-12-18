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
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { GroupLabel } from './group-label.js';
import { IconButton } from './icon-button.js';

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
};

/**
 * Renders the panel.
 *
 * @param props - See {@link CanvasPanelProps}.
 * @returns The panel.
 */
export function CanvasPanel(props: CanvasPanelProps) {
  const { isOpen, label, head, children, foot, viewKey, className } = props;

  return (
    <aside
      aria-label={label}
      aria-hidden={!isOpen}
      inert={!isOpen}
      className={cn(
        'canvas-panel flex w-90 flex-col overflow-hidden rounded-[18px] border border-border-strong bg-surface',
        'shadow-[var(--shadow-dialog),var(--shadow-edge)]',
        isOpen ? 'canvas-panel-open' : undefined,
        className,
      )}
    >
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
