/**
 * Marks the network maps share: the server at the middle of a map, lit in its broker's colour
 * with a halo round it, and the small router badge on a device that routes for the others.
 */
import { AppIcon, cn } from '@nebulahome/ui';

import { BROKER_GLYPHS } from '@/routes/library/brokers-page';

/** The light and the halo of each map's middle, in its broker's colour. */
const HUB_LIGHTS = {
  thread:
    'thread-glow shadow-[0_0_0_10px_color-mix(in_oklab,var(--color-thread)_7%,transparent),0_0_60px_color-mix(in_oklab,var(--color-thread)_25%,transparent)]',
  bluetooth:
    'bluetooth-glow shadow-[0_0_0_10px_color-mix(in_oklab,var(--color-bluetooth)_7%,transparent),0_0_60px_color-mix(in_oklab,var(--color-bluetooth)_25%,transparent)]',
} as const;

/**
 * The server at the middle of a map: its broker's mark in a 72px square, lit from its corner, a
 * halo round it.
 *
 * @param props - Whose map it is.
 * @param props.broker - The broker.
 * @returns The mark.
 */
export function MapHub(props: { readonly broker: keyof typeof HUB_LIGHTS }) {
  const Glyph = BROKER_GLYPHS[props.broker];

  return (
    <span
      className={cn(
        'flex size-18 items-center justify-center rounded-panel border border-border-strong bg-surface-raised',
        HUB_LIGHTS[props.broker],
      )}
    >
      <Glyph width={32} height={32} />
    </span>
  );
}

/**
 * The badge on a device's circle, bottom right, saying it routes for the others: a Thread router
 * or leader.
 *
 * @returns The badge.
 */
export function MapRouterBadge() {
  return (
    <span className="absolute -right-1.5 -bottom-1 flex size-5 items-center justify-center rounded-chip border-[1.5px] border-thread/80 bg-surface text-thread">
      <AppIcon id="router" size={11} />
    </span>
  );
}
