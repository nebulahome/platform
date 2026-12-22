/**
 * A block of a scene's grid: what one entity, or a room's lights, will be.
 *
 * The same closed block as a node on an automation's tree (`BlockShell`), drawn as a cell: a large
 * tile, the name first and how it will be under it, all in the block's own colour - an amber lamp's
 * cell is amber. A round mark on its corner chooses it together with others; it shows on hover, on
 * focus, and while some are being chosen. A block that stands for several entities has another edge
 * behind it. An amber dot after the name says it changed since the last save.
 */
import type { CSSProperties, MouseEvent, ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { BlockShell, type BlockShellState } from './block-shell.js';
import { CheckMark } from './check-mark.js';

/** What a cell needs. */
export type BlockCellProps = BlockShellState & {
  /** Its colour, a CSS colour or a token: `var(--color-cyan)`, `hsl(45 80% 60%)`. */
  readonly tint: string;

  /** Its tile, 38 pixels. */
  readonly glyph: ReactNode;

  /** What it is called. */
  readonly name: string;

  /** Whether the name is an address, written in mono. */
  readonly isNameMono?: boolean;

  /** How many things it stands for: "3 lights". */
  readonly count?: string | undefined;

  /** How it will be: "On · 40 % · Amber". */
  readonly words: string;

  /** One round `BlockStatus`, at its right. */
  readonly status?: ReactNode;

  /** Whether it stands for several things: another edge shows behind it. */
  readonly isGroup?: boolean;

  /** Whether it will be off: its words are plain. */
  readonly isMuted?: boolean;

  /** Whether something is wrong with it - what it names is not there, it did not answer: red. */
  readonly isWrong?: boolean;

  /** Changed since the last save. */
  readonly isEdited?: boolean;

  /** Whether its panel is open. */
  readonly isSelected?: boolean;

  /** Whether it is one of several chosen together. */
  readonly isPicked?: boolean;

  /** The round mark on its corner; none where choosing is not possible. */
  readonly pick?:
    | {
        /** What it does, to a screen reader: "Choose Floor lamp". */
        readonly label: string;

        /** Shown without a hover: while some are being chosen. */
        readonly isAlwaysShown: boolean;

        readonly onToggle: () => void;
      }
    | undefined;

  /** Opens it, or adds it to the others when Ctrl or Shift is held: the caller reads the event. */
  readonly onSelect: (event: MouseEvent<HTMLButtonElement>) => void;
};

/** The ring of a cell: its panel open, chosen with others, plain. */
const RING = {
  selected:
    'border-[var(--lane)] bg-[color-mix(in_srgb,var(--lane)_7%,var(--color-surface))] [--ring:0_0_0_4px_color-mix(in_srgb,var(--lane)_22%,transparent)]',
  picked:
    'border-primary bg-[color-mix(in_srgb,var(--color-primary)_7%,var(--color-surface))] [--ring:0_0_0_3px_color-mix(in_srgb,var(--color-primary)_20%,transparent)]',
  wrong:
    'border-danger/45 bg-surface hover:border-danger/70 [--ring:0_0_0_0_transparent] focus-visible:[--ring:var(--shadow-focus)]',
  plain:
    'border-border bg-surface hover:border-[color-mix(in_srgb,var(--lane)_45%,var(--color-border))] [--ring:0_0_0_0_transparent] focus-visible:[--ring:var(--shadow-focus)]',
} as const;

/**
 * Renders the cell.
 *
 * @param props - See {@link BlockCellProps}.
 * @returns The cell and its mark.
 */
export function BlockCell(props: BlockCellProps) {
  const {
    tint,
    glyph,
    name,
    isNameMono = false,
    count,
    words,
    status,
    isGroup = false,
    isMuted = false,
    isWrong = false,
    isEdited = false,
    isSelected = false,
    isPicked = false,
    pick,
    onSelect,
    ...shell
  } = props;
  const ring = isPicked ? 'picked' : isSelected ? 'selected' : isWrong ? 'wrong' : 'plain';
  const style: CSSProperties & Record<`--${string}`, string> = { '--lane': tint };

  return (
    <div className="group/cell relative">
      <BlockShell
        {...shell}
        isSelected={isSelected || isPicked}
        onSelect={onSelect}
        marks={{ 'data-edited': isEdited ? '' : undefined }}
        style={style}
        className={cn(
          'min-h-16 w-full gap-3 rounded-inner px-3 py-2.75 duration-260 focus-visible:outline-none max-sm:min-h-16.5 max-sm:select-none max-sm:[-webkit-touch-callout:none]',
          isGroup
            ? 'shadow-[0_4px_0_-1px_var(--color-canvas),0_5px_0_-1px_var(--color-border-strong),var(--ring)]'
            : 'shadow-(--ring)',
          RING[ring],
        )}
      >
        {glyph}
        <span className="flex min-w-0 grow flex-col items-start">
          <span className="flex w-full items-baseline gap-1.75">
            <span
              className={cn(
                // Whole while there is room: the count gives way first, and the dot keeps its own.
                'max-w-[calc(100%-0.875rem)] shrink-0 truncate font-medium',
                isNameMono ? 'font-mono text-mono-caption' : 'text-ui',
                isMuted ? 'text-foreground-muted' : 'text-foreground',
              )}
            >
              {name}
            </span>
            {count === undefined ? null : (
              <span className="min-w-0 truncate text-caption text-foreground-subtle tabular-nums">
                {count}
              </span>
            )}
            <span aria-hidden="true" className="block-cell-edited" />
          </span>
          <span
            className={cn(
              'w-full truncate text-[12.5px]/[1.45]',
              isWrong
                ? 'text-danger'
                : isMuted
                  ? 'text-foreground-subtle'
                  : 'text-[color-mix(in_srgb,var(--lane)_74%,var(--color-foreground))]',
            )}
          >
            {words}
          </span>
        </span>
        {status}
      </BlockShell>
      {pick === undefined ? null : (
        <button
          type="button"
          aria-label={pick.label}
          aria-pressed={isPicked}
          onClick={pick.onToggle}
          className={cn(
            // A finger's worth of room round a small mark, half out of the corner.
            'absolute -top-2.25 -right-2.25 z-4 flex size-6 items-center justify-center rounded-pill before:absolute before:-inset-1.75',
            'transition-[opacity,scale] duration-200 focus-visible:scale-100 focus-visible:opacity-100 focus-visible:shadow-focus focus-visible:outline-none',
            'group-hover/cell:scale-100 group-hover/cell:opacity-100',
            pick.isAlwaysShown || isPicked ? 'scale-100 opacity-100' : 'scale-70 opacity-0',
          )}
        >
          <CheckMark
            shape="round"
            state={isPicked}
            className={isPicked ? '' : 'border-foreground-subtle bg-surface-high'}
          />
        </button>
      )}
    </div>
  );
}
