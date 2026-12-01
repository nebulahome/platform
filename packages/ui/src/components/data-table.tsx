/**
 * A table on a card: mono capitals over its columns, rows split by lines, scrolled sideways when
 * the page is narrower than it. The rows are the caller's `<tr>`s, each starting its first cell
 * at `pl-5` as the first heading does.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { Card } from './card.js';

/** A column heading's cell: mono, upper case, subtle. */
const HEAD_CELL = 'py-3.5 pr-4 font-mono text-label font-normal text-foreground-subtle uppercase';

/** The narrowest each table may get before it scrolls. */
const MIN_WIDTH = { 200: 'min-w-200', 220: 'min-w-220' } as const;

/** What a table needs. */
export type DataTableProps = {
  /** The column headings, in order. */
  readonly headings: readonly string[];

  /** The rows: `<tr>`s. */
  readonly children: ReactNode;

  /** How narrow it may get, in steps of the spacing scale, before it scrolls sideways. */
  readonly minWidth?: keyof typeof MIN_WIDTH;
};

/**
 * Renders a table.
 *
 * @param props - See {@link DataTableProps}.
 * @returns The table.
 */
export function DataTable(props: DataTableProps) {
  const { headings, children, minWidth = 200 } = props;

  return (
    <Card className="overflow-x-auto">
      <table className={cn('w-full border-collapse text-left', MIN_WIDTH[minWidth])}>
        <thead>
          <tr className="border-b border-border">
            {headings.map((heading, index) => (
              <th key={heading} scope="col" className={cn(HEAD_CELL, index === 0 && 'pl-5')}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </Card>
  );
}
