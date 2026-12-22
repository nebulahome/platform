/**
 * One row inside a {@link Panel}.
 *
 * A title, an optional line saying what it does or what it costs, and a control on the right.
 * Anything that opens - a form, a list of recovery codes, a secret shown once - goes in
 * `children` and spans the whole width, because those are never a control on a right-hand edge.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { IconButton } from './icon-button.js';

/** What one row needs. */
export type PanelRowProps = {
  /** What the setting is; a bar (`isBar`) says it itself. */
  readonly title?: ReactNode;

  /** A line under it saying what it does, or what it costs. */
  readonly note?: ReactNode;

  /** The control, on the right. */
  readonly control?: ReactNode;

  /**
   * Content below the title and the control, spanning the whole width.
   *
   * For the rows that open into something: a form, a list of recovery codes, a secret.
   */
  readonly children?: ReactNode;

  /**
   * On a page (the default), or in an editor's narrow panel: a lower row, its icon first, with no
   * rule over the first of a box.
   */
  readonly size?: 'page' | 'panel';

  /** In a panel: its `children` are a `Slider` as a row, in place of the title and the control. */
  readonly isBar?: boolean;

  /** Its glyph, before the title, in the panel's colour. */
  readonly icon?: ReactNode;

  /** Takes the row away: a cross at its end. */
  readonly onRemove?: (() => void) | undefined;

  /** What the cross says: "Leave the brightness as it is". */
  readonly removeLabel?: string;

  /** Anything extra for the outer element. */
  readonly className?: string;
};

/**
 * Renders one row.
 *
 * @param props - See {@link PanelRowProps}.
 * @returns The row.
 */
export function PanelRow(props: PanelRowProps) {
  const {
    title,
    note,
    control,
    children,
    size = 'page',
    isBar = false,
    icon,
    onRemove,
    removeLabel,
    className,
  } = props;

  if (size === 'panel') {
    const cross =
      onRemove === undefined ? null : (
        <IconButton label={removeLabel ?? ''} size="small" className="-mr-1" onClick={onRemove}>
          <AppIcon id="x" size={13} />
        </IconButton>
      );

    if (isBar) {
      return (
        <div
          className={cn(
            'flex items-center gap-1.5 border-t border-border py-1.25 pr-2.5 pl-1.25 first:border-t-0',
            className,
          )}
        >
          <div className="min-w-0 grow">{children}</div>
          {cross}
        </div>
      );
    }

    return (
      <div className={cn('border-t border-border first:border-t-0', className)}>
        <div className="flex min-h-12 items-center gap-3 py-1.5 pr-2.5 pl-3.5">
          {icon === undefined ? null : (
            <span className="flex shrink-0 text-[var(--lane,var(--color-foreground-muted))] [&>svg]:size-4">
              {icon}
            </span>
          )}
          <div className="flex min-w-0 shrink flex-col">
            <span className="text-ui text-foreground">{title}</span>
            {note === undefined ? null : (
              <span className="text-caption text-foreground-subtle">{note}</span>
            )}
          </div>
          <div className="flex min-w-0 grow items-center justify-end gap-1.5">
            {control}
            {cross}
          </div>
        </div>
        {children === undefined ? null : <div className="px-2.5 pb-2.5">{children}</div>}
      </div>
    );
  }

  // Each row draws the line above it: the panel's head has no divider of its own, so the first
  // row's line is what sets the title apart from the rows.
  return (
    <div className={cn('border-t border-border px-5.5 py-3.5', className)}>
      <div className="flex items-center gap-4">
        <div className="flex min-w-0 grow flex-col gap-0.5">
          <span className="text-title font-medium text-foreground">{title}</span>
          {note === undefined ? null : (
            <span className="text-ui-sm text-foreground-subtle">{note}</span>
          )}
        </div>

        {control}
      </div>

      {children === undefined ? null : <div className="mt-3.5">{children}</div>}
    </div>
  );
}
