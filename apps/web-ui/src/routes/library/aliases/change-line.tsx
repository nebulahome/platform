/**
 * One line of a change to an alias's setup: its sign (+ added, - removed, ~ changed) in the
 * colour that says which, the setting's path, then what it was and what it is.
 */
import type { ReactNode } from 'react';

/** What the line needs. */
export type ChangeLineProps = {
  /** `+`, `-` or `~`. */
  readonly sign: string;

  /** The setting: `parts.brightness.entity`. */
  readonly path: string;

  /** The grid the line is laid out in. */
  readonly className: string;

  /** What it was and what it is, and anything after. */
  readonly children: ReactNode;
};

/**
 * Renders the line.
 *
 * @param props - See {@link ChangeLineProps}.
 * @returns The line.
 */
export function ChangeLine(props: ChangeLineProps) {
  const { sign, path, className, children } = props;

  return (
    <div className={className}>
      <span
        className={sign === '+' ? 'text-success' : sign === '-' ? 'text-danger' : 'text-warning'}
      >
        {sign}
      </span>
      <span className="truncate text-foreground-muted">{path}</span>
      {children}
    </div>
  );
}
