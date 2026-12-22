/**
 * What every closed block of an editor is, whatever it draws: a node on an automation's tree
 * (`BlockNode`), a cell of a scene's grid (`BlockCell`).
 *
 * One button that selects the block, with its context menu, the light and the flash of a test, the
 * dimming of a run drawn over it, and the pop of a block just put there. Its colour is `--lane`,
 * set by whoever draws it. Private to the kit.
 */
import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';

import { cn } from '../lib/cn.js';
import { playMotion } from '../lib/motion.js';

/** Where a block's context menu opens. */
export type BlockNodePoint = { readonly x: number; readonly y: number };

/** What a test, a run or an edit does to a block's look, the same on every closed block. */
export type BlockShellState = {
  /** Being tested: a light runs round its edge. */
  readonly testLight?: boolean;

  /**
   * A ring that flashes out from its edge, a new `key` for each: a test just finished (success,
   * danger), or the block was just pointed at (warning).
   */
  readonly flash?: { readonly tone: 'success' | 'danger' | 'warning'; readonly key: number } | null;

  /** In a run drawn over the editor: one that ran, or one the run never reached, dimmed. */
  readonly trace?: 'ran' | 'dimmed' | null;

  /** Just put there: it pops in. */
  readonly isBorn?: boolean;

  /** Opens its context menu at a point: a right-click, Shift+F10, the Menu key. */
  readonly onMenu?: (at: BlockNodePoint) => void;

  /** What a screen reader calls it: "Set entity: Hall light · turn on". */
  readonly label: string;
};

/** What the shell needs. */
export type BlockShellProps = BlockShellState & {
  /** Whether it is the one selected, whose panel is open. */
  readonly isSelected: boolean;

  /** Selects it. */
  readonly onSelect: (event: MouseEvent<HTMLButtonElement>) => void;

  /** Marks the styles read: `data-edited`, `data-far`. */
  readonly marks?: Readonly<Record<`data-${string}`, string | undefined>>;

  /** Its colour, when it is not a lane's: `{ '--lane': … }`. */
  readonly style?: CSSProperties;

  readonly className?: string;

  /** What it draws. */
  readonly children: ReactNode;
};

/** How long a failed block shakes. */
const SHAKE_MS = 420;

/**
 * Renders the shell.
 *
 * @param props - See {@link BlockShellProps}.
 * @returns The button.
 */
export function BlockShell(props: BlockShellProps) {
  const {
    testLight = false,
    flash = null,
    trace = null,
    isBorn = false,
    onMenu,
    label,
    isSelected,
    onSelect,
    marks,
    style,
    className,
    children,
  } = props;
  const element = useRef<HTMLButtonElement>(null);
  const flashKey = flash?.key;
  const flashTone = flash?.tone;

  useEffect(() => {
    if (flashTone === 'danger' && element.current !== null) {
      playMotion(
        element.current,
        [
          { translate: '0' },
          { translate: '-4px 0' },
          { translate: '4px 0' },
          { translate: '-3px 0' },
          { translate: '2px 0' },
          { translate: '0' },
        ],
        { duration: SHAKE_MS, easing: 'ease-out' },
      );
    }
  }, [flashKey, flashTone]);

  /**
   * Opens the menu from the keys, under the block.
   *
   * @param event - The key press.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (
      onMenu !== undefined &&
      ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu')
    ) {
      event.preventDefault();

      const box = event.currentTarget.getBoundingClientRect();

      onMenu({ x: box.left + 24, y: box.bottom - 6 });
    }
  };

  return (
    <button
      ref={element}
      type="button"
      aria-pressed={isSelected}
      aria-label={label}
      data-test-light={testLight ? '' : undefined}
      data-trace={trace ?? undefined}
      data-born={isBorn ? '' : undefined}
      {...marks}
      onClick={onSelect}
      onContextMenu={(event) => {
        if (onMenu !== undefined) {
          event.preventDefault();
          onMenu({ x: event.clientX, y: event.clientY });
        }
      }}
      onKeyDown={onKeyDown}
      /* eslint-disable-next-line react/forbid-dom-props -- a colour known only at run time (a lamp's own), handed on as `--lane`. */
      style={style}
      className={cn(
        'block-node relative flex items-center border text-left',
        'transition-[border-color,box-shadow,background-color,opacity] duration-150',
        className,
      )}
    >
      {children}
      {flash === null ? null : (
        <span
          key={flash.key}
          aria-hidden="true"
          data-tone={flash.tone}
          className="block-node-flash"
        />
      )}
    </button>
  );
}
