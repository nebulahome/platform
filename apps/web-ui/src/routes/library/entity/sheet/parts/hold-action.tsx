/**
 * A button held for a second before it acts, as the canvas draws the lock's and the restart's:
 * a fill grows across it while it is held, and letting go early does nothing. The time it takes
 * is written at its end, so nobody wonders why a press did nothing.
 */
import { useState, type ReactNode } from 'react';

import { AppIcon, cn, useHold, type UiIconId } from '@nebulahome/ui';

/** What the button needs. */
export type HoldActionProps = {
  /** What it says: "Hold to unlock". */
  readonly children: ReactNode;

  /** Its glyph. */
  readonly icon: UiIconId;

  /** Called once it has been held long enough. */
  readonly onConfirm: () => void;

  /** How long it must be held. */
  readonly durationMs?: number;

  /** Whether it is the main action, filled in a colour: a class, `bg-success text-canvas`. */
  readonly fill?: string;

  /** The colour it fills with while held, as a class: the thing's own colour now. */
  readonly progress?: string;

  /** Its height: 56 alone, 52 in a pair. */
  readonly size?: 'large' | 'medium';

  /** Whether it cannot be used now. */
  readonly disabled?: boolean;

  /** Whether its glyph stands over its words, as in a round button: a restart's. */
  readonly isStacked?: boolean;
};

/**
 * Renders the button.
 *
 * @param props - See {@link HoldActionProps}.
 * @returns The button.
 */
export function HoldAction(props: HoldActionProps) {
  const {
    children,
    icon,
    onConfirm,
    durationMs = 1000,
    fill,
    progress: progressColor = 'bg-warning/25',
    size = 'medium',
    disabled = false,
    isStacked = false,
  } = props;
  // How many times it went through: each one flashes the button once.
  const [confirmed, setConfirmed] = useState(0);
  const { progress, handlers } = useHold(durationMs, disabled, () => {
    setConfirmed((count) => count + 1);
    // A short buzz on a phone: the hold went through.
    if ('vibrate' in navigator) {
      navigator.vibrate(30);
    }

    onConfirm();
  });

  return (
    <button
      type="button"
      disabled={disabled}
      {...handlers}
      className={cn(
        'press relative inline-flex flex-1 cursor-pointer items-center justify-center gap-2 overflow-hidden border font-medium select-none',
        'transition-[scale,border-color] duration-200 ease-out disabled:cursor-not-allowed disabled:text-foreground-disabled',
        // Held, it sinks a little further for as long as it is held.
        progress > 0 && 'scale-[0.985] border-foreground-subtle',
        size === 'large' ? 'h-14 rounded-panel text-title' : 'h-13 rounded-card text-ui',
        fill ?? 'border-border-strong bg-surface-raised text-foreground',
        fill !== undefined && 'border-transparent',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 left-0',
          progressColor,
          // Filled frame by frame while held; let go, it drains back rather than vanishing.
          progress === 0 && 'transition-[width] duration-300 ease-out',
        )}
        // eslint-disable-next-line react/forbid-dom-props -- the fill is how long it has been held
        style={{ width: `${String(progress * 100)}%` }}
      >
        {progress > 0 ? (
          // A brighter edge where the fill is growing.
          <span className="absolute inset-y-0 right-0 w-8 bg-linear-to-r from-transparent to-white/22" />
        ) : null}
      </span>
      {confirmed === 0 ? null : (
        <span
          key={confirmed}
          aria-hidden="true"
          className={cn('entity-flash pointer-events-none absolute inset-0', progressColor)}
        />
      )}
      <span
        className={cn(
          'relative inline-flex items-center',
          isStacked ? 'flex-col gap-2 text-ui' : 'gap-2',
        )}
      >
        <AppIcon
          id={icon}
          size={isStacked ? 36 : 16}
          className={isStacked ? 'text-current' : undefined}
        />
        {children}
      </span>
    </button>
  );
}
