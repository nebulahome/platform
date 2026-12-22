/**
 * A block of a flow, standing on its own between two wires: what a value of an alias comes from,
 * or what it does.
 *
 * A plate and not a `BlockNode` because it may hold two buttons: the block itself, which opens it,
 * and under it the line that says what is wrong, with what puts it right. The block is the shell
 * every closed block is (`BlockShell`): its light, its flash, its menu. Its colour is `--lane`.
 */
import type { CSSProperties, ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { AppIcon, type AppIconProps } from './app-icon.js';
import { BlockShell, type BlockShellState } from './block-shell.js';

/** What is wrong with a block, said on it. */
export type BlockIssue = {
  readonly tone: 'danger' | 'warning';

  /** In a few words: "Not in this house". */
  readonly text: string;

  /** The whole of it, on hover. */
  readonly note?: string;

  /** What puts it right: "Choose". */
  readonly action?: { readonly label: string; readonly onPress: () => void };
};

/** What a plate needs. */
export type BlockPlateProps = Omit<BlockShellState, 'trace'> & {
  /** Its colour, handed on as `--lane`. */
  readonly tint: string;

  /** What the block shows: a `PlateHead` or `PlateLines`. */
  readonly children: ReactNode;

  /** Opens it. */
  readonly onSelect: () => void;

  /** Whether it is the one open. */
  readonly isSelected?: boolean;

  readonly issue?: BlockIssue | null;

  /** A second edge under it: several things as one. */
  readonly isStacked?: boolean;

  /** On the path of what is chosen: softly in the colour of `lit`. */
  readonly lit?: string | null;

  /** Kept, but doing nothing. */
  readonly isDisabled?: boolean;

  /** Marks the element a motion looks for: `data-…`. */
  readonly marks?: Readonly<Record<`data-${string}`, string | undefined>>;
};

/** The heights a plate is made of, for what lays plates out before they are drawn. */
export const PLATE_HEIGHTS = {
  /** A plate with a `PlateHead`, its edges included. */
  head: 56,

  /** What is wrong with it. */
  issue: 38,

  /** One line of `PlateLines`, and what is around them, edges included. */
  line: 26,
  around: 18,
} as const;

/**
 * Renders the plate.
 *
 * @param props - See {@link BlockPlateProps}.
 * @returns The block, and what is wrong with it.
 */
export function BlockPlate(props: BlockPlateProps) {
  const {
    tint,
    children,
    onSelect,
    isSelected = false,
    issue = null,
    isStacked = false,
    lit = null,
    isDisabled = false,
    marks,
    ...shell
  } = props;
  const style: CSSProperties & Record<`--${string}`, string> = {
    '--lane': tint,
    ...(lit === null ? {} : { '--lit': lit }),
  };

  return (
    <div
      {...marks}
      data-lit={lit === null ? undefined : ''}
      data-issue={issue?.tone}
      data-stacked={isStacked ? '' : undefined}
      /* eslint-disable-next-line react/forbid-dom-props -- colours known only at run time (what the value is, a lamp's own), handed on as properties. */
      style={style}
      className="block-plate"
    >
      <BlockShell
        {...shell}
        isSelected={isSelected}
        onSelect={onSelect}
        className={cn(
          'w-full rounded-[13px] border-transparent focus-visible:shadow-focus focus-visible:outline-none',
          isDisabled && 'opacity-55',
        )}
      >
        {children}
      </BlockShell>
      {issue === null ? null : (
        <div className="block-plate-issue" title={issue.note ?? issue.text}>
          <AppIcon id="triangle-alert" size={14} />
          <span className="min-w-0 grow truncate">{issue.text}</span>
          {issue.action === undefined ? null : (
            <button type="button" className="block-plate-fix" onClick={issue.action.onPress}>
              {issue.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The face of a block that is one thing: what it is in small capitals, a word on it, and its name.
 *
 * @param props - Its glyph and its words.
 * @param props.icon - Its glyph.
 * @param props.kicker - What it is: "Input".
 * @param props.note - A word on it: "Several devices".
 * @param props.title - Its name.
 * @param props.isMono - Whether the name is code: a formula, a function.
 * @returns The face.
 */
export function PlateHead(props: {
  readonly icon: AppIconProps['id'];
  readonly kicker: string;
  readonly note: string;
  readonly title: string;
  readonly isMono?: boolean;
}) {
  const { icon, kicker, note, title, isMono = false } = props;

  return (
    <span className="flex h-13.5 w-full min-w-0 items-center gap-2.5 px-2.5">
      <span className="flex size-7.5 shrink-0 items-center justify-center rounded-tile bg-surface-raised text-[var(--lane)]">
        <AppIcon id={icon} size={15} />
      </span>
      <span className="flex min-w-0 grow flex-col">
        <span className="truncate text-caption text-foreground-subtle">
          <span className="mr-1.5 text-micro font-medium tracking-[0.04em] text-[var(--lane)] uppercase">
            {kicker}
          </span>
          {note}
        </span>
        <span
          className={cn('truncate text-foreground', isMono ? 'font-mono text-ui-sm' : 'text-ui')}
        >
          {title}
        </span>
      </span>
    </span>
  );
}

/** One line of a block that is a small sequence. */
export type PlateLine = {
  readonly icon: AppIconProps['id'];

  /** Its colour: a lane's, or `muted` for what is only said. */
  readonly tone: 'when' | 'if' | 'then' | 'control' | 'muted';
  readonly text: string;

  /** Whether it is skipped. */
  readonly isDisabled?: boolean;
};

/**
 * The face of a block that is a sequence: what starts it, what it checks, what it does, a line
 * each, joined by a thread.
 *
 * @param props - The lines.
 * @param props.lines - From the first to the last.
 * @param props.status - A mark at the end of the first: how it went the last time.
 * @returns The face.
 */
export function PlateLines(props: {
  readonly lines: readonly PlateLine[];
  readonly status?: ReactNode;
}) {
  const { lines, status } = props;

  return (
    <span className="flex w-full min-w-0 flex-col py-2 pr-3 pl-2.25">
      {lines.map((line, index) => (
        // The lines are redrawn whole: what one says is all there is of it.
        // eslint-disable-next-line react/no-array-index-key
        <span key={index} data-tone={line.tone} className="block-plate-line">
          <span className="block-plate-dot">
            <AppIcon id={line.icon} size={13} />
          </span>
          <span
            className={cn(
              'min-w-0 grow truncate',
              line.isDisabled === true && 'text-foreground-subtle',
            )}
          >
            {line.text}
          </span>
          {index === 0 ? status : null}
        </span>
      ))}
    </span>
  );
}
