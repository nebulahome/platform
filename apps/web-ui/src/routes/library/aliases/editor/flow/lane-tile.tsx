/**
 * A glyph on a tile in the colour of what is drawn around it (`--lane`): the alias at the top of
 * its card, a value at the top of its panel.
 */
import type { ReactNode } from 'react';

/**
 * Renders the tile.
 *
 * @param props - What is on it.
 * @param props.children - The glyph.
 * @returns The tile.
 */
export function LaneTile(props: { readonly children: ReactNode }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-tile bg-[color-mix(in_srgb,var(--lane)_17%,var(--color-surface-raised))] text-[var(--lane)]">
      {props.children}
    </span>
  );
}
