/**
 * A framed line that opens to show more: why a backup failed, the change as a device reported it.
 *
 * The line is a button with a chevron that turns as it opens; what it shows slides open under a
 * rule inside the same frame (`Collapse`). Closed by default; it keeps no state of its own beyond
 * whether it is open.
 */
import { useId, useState, type ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { Collapse } from './collapse.js';

/** What the fold needs. */
export type DisclosureProps = {
  /** The line that opens it. */
  readonly label: ReactNode;

  /** What it shows when open. */
  readonly children: ReactNode;

  /** Whether it starts open; closed when absent. */
  readonly isDefaultOpen?: boolean;

  /** Layout only. */
  readonly className?: string;
};

/**
 * Renders the fold.
 *
 * @param props - See {@link DisclosureProps}.
 * @returns The fold.
 */
export function Disclosure(props: DisclosureProps) {
  const { label, children, isDefaultOpen = false, className } = props;
  const [isOpen, setOpen] = useState(isDefaultOpen);
  const id = useId();

  return (
    <div className={cn('rounded-field border border-border', className)}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => {
          setOpen((open) => !open);
        }}
        className="flex w-full cursor-pointer items-center gap-1.5 rounded-field px-3 py-2 text-left text-caption text-foreground-muted hover:text-foreground focus-visible:-outline-offset-2"
      >
        <AppIcon
          id="chevron-right"
          size={14}
          className={cn(
            'shrink-0 transition-transform duration-200 motion-reduce:transition-none',
            isOpen && 'rotate-90',
          )}
        />
        {label}
      </button>
      <Collapse isOpen={isOpen} id={id}>
        <div className="border-t border-border px-3 py-2.5">{children}</div>
      </Collapse>
    </div>
  );
}
