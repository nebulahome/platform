/**
 * The arrow of a command under way: a button pressed, a device that has not answered yet, a step
 * being done. For content being read it is `Loading`, the mark, instead (RULES.md 15.8).
 *
 * In the colour of the text it stands in, which on a card or a lamp says something of its own.
 */
import { cn } from '../lib/cn.js';

import { AppIcon, type AppIconProps } from './app-icon.js';

/** What the arrow needs. */
export type SpinnerProps = Pick<AppIconProps, 'strokeWidth' | 'className'> & {
  /** Edge length in pixels. */
  readonly size?: number;

  /** What is under way, for a screen reader, when nothing beside it says so. */
  readonly label?: string;
};

/**
 * Renders the arrow.
 *
 * @param props - See {@link SpinnerProps}.
 * @returns The arrow, turning.
 */
export function Spinner(props: SpinnerProps) {
  const { size = 14, label, className, ...rest } = props;
  const arrow = (
    <AppIcon
      id="loader-circle"
      size={size}
      className={cn('shrink-0 animate-orbit', className)}
      {...rest}
    />
  );

  return label === undefined ? (
    arrow
  ) : (
    <span role="status" aria-label={label} className="inline-flex shrink-0">
      {arrow}
    </span>
  );
}
