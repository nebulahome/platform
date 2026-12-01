/**
 * A device as a small tag: the first letter of the integration it comes from, then its name.
 */
import { cn } from '../lib/cn.js';

/** What the tag needs. */
export type DeviceTagProps = {
  /** The device's name. */
  readonly name: string;

  /** The integration's name; the device's own initial when absent. */
  readonly vendorName?: string | null | undefined;

  /** The caller's classes. */
  readonly className?: string;
};

/**
 * Renders the tag.
 *
 * @param props - See {@link DeviceTagProps}.
 * @returns The tag.
 */
export function DeviceTag(props: DeviceTagProps) {
  const letter = (props.vendorName ?? props.name).slice(0, 1).toUpperCase();

  return (
    <span
      className={cn(
        'inline-flex h-6.5 max-w-full min-w-0 items-center gap-1.5 rounded-pill border border-border-strong bg-surface pr-2.5 pl-1 text-ui-sm whitespace-nowrap text-foreground',
        props.className,
      )}
    >
      <span className="flex size-4.5 shrink-0 items-center justify-center rounded-chip bg-primary/16 font-mono text-micro text-primary">
        {letter}
      </span>
      <span className="truncate">{props.name}</span>
    </span>
  );
}
