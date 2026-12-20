/**
 * A glass bar floating over a canvas, holding the canvas's own controls.
 *
 * An automation's tree fills the page, so its controls float over it in islands: the way back
 * and the automation's name at the top left, its views and actions at the top right, the zoom at
 * the bottom left. Glass so the tree stays visible under them as it moves; one toolbar each, the
 * arrow keys moving between its controls.
 */
import type { KeyboardEvent, ReactNode, Ref } from 'react';

import { cn } from '../lib/cn.js';

/** What can take the focus inside an island. */
const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), [role="switch"]:not([aria-disabled="true"]), [tabindex="0"]';

/** What an island needs. */
export type IslandProps = {
  /** What its controls are for, announced as the toolbar's name. */
  readonly label: string;

  /** Its controls, with `IslandDivider`s between their groups. */
  readonly children: ReactNode;

  /** Where it floats: position classes only. */
  readonly className?: string;

  /** The element, for what measures or animates it. */
  readonly ref?: Ref<HTMLDivElement> | undefined;
};

/**
 * Moves the focus to the next or previous control of the island with the arrow keys.
 *
 * @param event - The key.
 */
function rove(event: KeyboardEvent<HTMLDivElement>): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
    return;
  }

  // A field keeps its own arrows, to move its caret.
  if (event.target instanceof HTMLInputElement && event.target.type !== 'checkbox') {
    return;
  }

  const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const at = controls.findIndex((control) => control.contains(event.target as Node));

  if (at < 0 || controls.length < 2) {
    return;
  }

  event.preventDefault();

  const step = event.key === 'ArrowRight' ? 1 : -1;

  controls[(at + step + controls.length) % controls.length]?.focus();
}

/**
 * Renders an island.
 *
 * @param props - See {@link IslandProps}.
 * @returns The island.
 */
export function Island(props: IslandProps) {
  const { label, children, className, ref } = props;

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      onKeyDown={rove}
      className={cn(
        'flex items-center gap-1 rounded-2xl border border-border-strong bg-glass p-1.75',
        'shadow-[var(--shadow-float),var(--shadow-edge)] backdrop-blur-[18px] backdrop-saturate-[1.3]',
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * The hairline between two groups of an island's controls.
 *
 * @returns The divider.
 */
export function IslandDivider() {
  return <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />;
}
