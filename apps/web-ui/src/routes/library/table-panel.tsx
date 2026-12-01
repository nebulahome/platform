/**
 * The frame of a library table - the devices, the automations, the scenes: a card with the
 * column headings in mono capitals, the rows, and the pages at the foot.
 */
import type { ReactNode } from 'react';

import { Card } from '@nebulahome/ui';

/** What the table needs. */
export type TablePanelProps = {
  /** The grid the headings and the rows share. */
  readonly columns: string;

  /** The heading cells. */
  readonly head: ReactNode;

  /** Shown in place of the rows when nothing matches the search and the filters. */
  readonly noMatches?: ReactNode;

  /** The rows. */
  readonly children: ReactNode;

  /** The foot: the pages. */
  readonly footer?: ReactNode;
};

/**
 * Renders the table.
 *
 * @param props - See {@link TablePanelProps}.
 * @returns The table.
 */
export function TablePanel(props: TablePanelProps) {
  const { columns, head, noMatches, children, footer } = props;

  return (
    <Card>
      <div
        role="row"
        className={`${columns} border-b border-border px-5 py-3 font-mono text-label text-foreground-subtle uppercase`}
      >
        {head}
      </div>
      {noMatches === undefined ? children : <div className="p-4">{noMatches}</div>}
      {footer}
    </Card>
  );
}
