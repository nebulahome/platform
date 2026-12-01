/**
 * What a media player shows when the source sends no picture, as the canvas draws it
 * (`N-Entity-Modal-Media`): a record's cover in warm colours for music, a dim screen for a
 * television. Their colours are the drawing's own (`art-*`), the same in both themes.
 */
import type { ReactNode } from 'react';

import { AppIcon, cn } from '@nebulahome/ui';

/** What the drawn cover needs. */
export type CoverArtProps = {
  /** Large in the middle, small beside the title. */
  readonly size: 'large' | 'small';
};

/**
 * A record's cover, drawn where the artwork would be.
 *
 * @param props - See {@link CoverArtProps}.
 * @returns The cover.
 */
export function CoverArt(props: CoverArtProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative block shrink-0 overflow-hidden rounded-inner bg-[radial-gradient(circle_at_30%_30%,var(--color-art-record-gold)_0%,var(--color-art-hue-rose)_35%,var(--color-art-record-violet)_70%,var(--color-art-shade)_100%)]',
        props.size === 'large'
          ? 'size-47 shadow-[0_30px_70px_-20px_color-mix(in_oklab,var(--color-media)_60%,transparent),0_0_0_1px_rgb(255_255_255/0.08)]'
          : 'size-24 shadow-[0_18px_40px_-14px_rgb(91_63_209/0.7)]',
      )}
    >
      <span className="absolute inset-0 bg-[repeating-radial-gradient(circle_at_70%_75%,rgb(255_255_255/0.06)_0_2px,transparent_2px_8px)]" />
      <span className="absolute inset-0 bg-linear-135 from-white/16 to-white/0 to-45%" />
    </span>
  );
}

/** What the drawn screen needs. */
export type TvScreenProps = {
  /** What it shows, large: the source or the television's name. */
  readonly title: ReactNode;

  /** The line under it. */
  readonly line: ReactNode;
};

/**
 * A television's screen with nothing on it from the source: its name and a line.
 *
 * @param props - See {@link TvScreenProps}.
 * @returns The screen.
 */
export function TvScreen(props: TvScreenProps) {
  return (
    <div className="relative h-42.5 overflow-hidden rounded-card border border-border-strong bg-[radial-gradient(80%_90%_at_30%_20%,rgb(167_139_250/0.35),transparent_60%),linear-gradient(160deg,var(--color-art-tv-top),var(--color-art-tv-bottom))]">
      <div className="absolute bottom-4 left-4.5 flex flex-col gap-1">
        <span className="text-[22px] font-medium tracking-[-0.02em]">{props.title}</span>
        <span className="text-caption text-foreground-muted">{props.line}</span>
      </div>
      <span className="absolute top-3.5 right-4 flex text-foreground-subtle">
        <AppIcon id="tv" size={26} />
      </span>
    </div>
  );
}
