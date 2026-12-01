/**
 * One row of the alias editor: a narrow label column on the left, the row's fields on the right.
 */
import type { ReactNode } from 'react';

/**
 * Renders the row.
 *
 * @param props - The row.
 * @param props.label - What it is.
 * @param props.children - Its fields.
 * @returns The row.
 */
export function Field(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-3">
      <span className="pt-1.5 text-caption text-foreground-subtle">{props.label}</span>
      <div className="flex min-w-0 flex-col gap-1.5">{props.children}</div>
    </div>
  );
}
