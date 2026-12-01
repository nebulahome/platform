/**
 * A short list inside a dialog or a panel: a card's outline around rows split by lines - what a
 * removal takes with it, what reads an alias, the steps of a run.
 */
import type { ReactNode } from 'react';

import { cn } from '@nebulahome/ui';

/**
 * The outline.
 *
 * @param props - What it holds.
 * @param props.children - The rows.
 * @param props.isOrdered - Whether the order means something: a list of steps.
 * @returns The list.
 */
export function InsetList(props: { readonly children: ReactNode; readonly isOrdered?: boolean }) {
  const Element = props.isOrdered === true ? 'ol' : 'ul';

  return (
    <Element className="flex flex-col rounded-card border border-border">{props.children}</Element>
  );
}

/**
 * One row: its parts in a line.
 *
 * @param props - What it holds.
 * @param props.children - The row's parts.
 * @param props.className - Layout only: a row laid out as a grid of columns.
 * @returns The row.
 */
export function InsetRow(props: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <li
      className={cn(
        'flex items-center gap-3 border-t border-border px-3.5 py-2.5 first:border-t-0',
        props.className,
      )}
    >
      {props.children}
    </li>
  );
}
