/**
 * A small mono count beside a name, and a chip naming what something can do.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { Chip } from './chip.js';

/** What the count needs. */
export type CountTagProps = {
  /** What it says: "12 buttons", "2 of 12". */
  readonly children: ReactNode;

  /** Lit when it counts a list narrowed by a search or a filter. */
  readonly isLit?: boolean;
};

/**
 * A small mono count beside a name: "12 buttons". Lit (`isLit`) when it counts a list narrowed by
 * a search or a filter: "2 of 12".
 *
 * @param props - See {@link CountTagProps}.
 * @returns The tag.
 */
export function CountTag(props: CountTagProps) {
  return (
    <span
      className={cn(
        'rounded-pill px-2 py-px font-mono text-mono-caption whitespace-nowrap tabular transition-colors duration-200',
        props.isLit === true
          ? 'bg-primary/15 text-primary'
          : 'bg-surface-raised text-foreground-muted',
      )}
    >
      {props.children}
    </span>
  );
}

/** What the capability chip needs. */
export type CapabilityChipProps = {
  /** What it says. */
  readonly children: ReactNode;
};

/**
 * A chip naming what something can do: IR, RF 433, Receives, Listens only.
 *
 * @param props - See {@link CapabilityChipProps}.
 * @returns The chip.
 */
export function CapabilityChip(props: CapabilityChipProps) {
  return <Chip>{props.children}</Chip>;
}
