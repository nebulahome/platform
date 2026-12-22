/**
 * A line where a page's content would be, when there is nothing to show or when it cannot be read: a
 * dashed outline standing in for the rows, the way every other "nothing here yet" is drawn. While it
 * is read, it is `Loading`.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

/** What the placeholder needs. */
export type DetailPlaceholderProps = {
  /** The sentence. */
  readonly children: ReactNode;

  /** Whether it reports a failure. */
  readonly isProblem?: boolean;
};

/**
 * Renders the placeholder.
 *
 * @param props - See {@link DetailPlaceholderProps}.
 * @returns The placeholder.
 */
export function DetailPlaceholder(props: DetailPlaceholderProps) {
  const { children, isProblem = false } = props;

  return (
    <div
      role={isProblem ? 'alert' : 'status'}
      className="rounded-panel border border-dashed border-border-strong px-6 py-8 text-center"
    >
      <p
        className={cn(
          'mx-auto max-w-md text-ui',
          isProblem ? 'text-danger' : 'text-foreground-muted',
        )}
      >
        {children}
      </p>
    </div>
  );
}
