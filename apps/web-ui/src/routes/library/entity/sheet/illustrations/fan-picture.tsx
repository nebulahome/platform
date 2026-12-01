/**
 * The fan, drawn as the canvas draws it (`N-Entity-Fan-*`): the blades turn with its speed, blur
 * when it is fast, turn the other way in reverse, and the head swings while it oscillates. Its
 * colours are the drawing's own (`art-*`), the same in both themes.
 */
import { cn } from '@nebulahome/ui';

/** What the picture needs. */
export type FanPictureProps = {
  /** Whether it turns. */
  readonly isOn: boolean;

  /** How fast, 0 to 1; a fan with no speeds turns at a middle pace. */
  readonly speed: number;

  /** Whether its head swings. */
  readonly isOscillating: boolean;

  /** Whether the blades turn the other way. */
  readonly isReverse: boolean;
};

/**
 * The fan, drawn: its stand, its head, its blades turning at its speed.
 *
 * @param props - See {@link FanPictureProps}.
 * @returns The picture.
 */
export function FanPicture(props: FanPictureProps) {
  const { isOn, speed, isOscillating, isReverse } = props;
  const turn = Math.max(0.12, 1.5 - 1.38 * speed);

  return (
    <div
      aria-hidden="true"
      className="relative h-59 overflow-hidden rounded-panel border border-border-strong bg-linear-to-b from-art-deep to-art-fan-floor"
    >
      <span
        className="absolute inset-0 bg-[radial-gradient(80%_70%_at_50%_40%,color-mix(in_oklab,var(--color-cyan)_18%,transparent),transparent_70%)] transition-opacity duration-700"
        // eslint-disable-next-line react/forbid-dom-props -- the glow grows with the speed
        style={{ opacity: isOn ? 0.33 + 0.67 * speed : 0 }}
      />
      <span className="absolute top-42.5 left-[calc(50%-7px)] h-11.5 w-3.5 rounded-[4px] bg-linear-to-r from-border-strong via-art-fan-stand to-border-strong" />
      <span className="absolute top-52 left-[calc(50%-58px)] h-4 w-29 rounded-[50%] bg-[radial-gradient(ellipse_at_50%_30%,var(--color-art-steel),var(--color-art-shade))]" />
      <div className="absolute top-3.5 left-[calc(50%-88px)] size-44 [perspective:700px]">
        <div
          className={cn(
            'relative size-44 [transform-style:preserve-3d]',
            isOn && isOscillating && 'entity-yaw',
          )}
        >
          <span
            className={cn(
              'absolute inset-0 rounded-full bg-[radial-gradient(circle,var(--color-art-fan-head)_0%,var(--color-art-fan-head-edge)_70%)]',
              isOn
                ? 'shadow-[inset_0_0_0_4px_var(--color-art-frame),inset_0_0_0_6px_var(--color-art-shade),0_18px_40px_-16px_color-mix(in_oklab,var(--color-cyan)_35%,transparent)]'
                : 'shadow-[inset_0_0_0_4px_var(--color-art-frame),inset_0_0_0_6px_var(--color-art-shade)]',
            )}
          />
          <div
            // Always turning, held still while off: switched on, the blades go on from where
            // they stopped instead of jumping back to the start.
            className="entity-fan absolute inset-1 overflow-hidden rounded-full transition-[filter] duration-700"
            // eslint-disable-next-line react/forbid-dom-props -- the blades turn and blur with the speed
            style={{
              ['--spin' as string]: `${turn.toFixed(2)}s`,
              animationDirection: isReverse ? 'reverse' : 'normal',
              animationPlayState: isOn ? 'running' : 'paused',
              filter: `blur(${isOn ? (speed * 1.4).toFixed(2) : '0'}px)`,
            }}
          >
            {[8, 98, 188, 278].map((angle) => (
              <span
                key={angle}
                className={cn(
                  'absolute top-2 left-15.25 h-19 w-11.5 origin-bottom rounded-[50%_50%_42%_42%/64%_64%_36%_36%]',
                  isOn ? '' : 'bg-linear-to-b from-art-steel to-art-slate',
                )}
                // eslint-disable-next-line react/forbid-dom-props -- each blade at its own angle, lit as fast as it turns
                style={{
                  transform: `rotate(${String(angle)}deg) skewX(-10deg)`,
                  ...(isOn
                    ? {
                        background: `linear-gradient(180deg, color-mix(in oklab, var(--color-cyan) ${String(Math.round((0.7 - 0.25 * speed) * 100))}%, transparent), color-mix(in oklab, var(--color-cyan) 12%, transparent))`,
                      }
                    : {}),
                }}
              />
            ))}
          </div>
          <span className="absolute inset-1.5 rounded-full bg-[repeating-radial-gradient(circle_at_center,transparent_0_12px,rgb(190_200_255/0.1)_12px_13.5px),repeating-conic-gradient(from_0deg,rgb(190_200_255/0.09)_0deg_1.4deg,transparent_1.4deg_22.5deg)]" />
          <span className="absolute top-17.5 left-17.5 size-9 rounded-full bg-[radial-gradient(circle_at_40%_35%,var(--color-art-steel),var(--color-art-fan-hub))] shadow-[0_2px_6px_rgb(0_0_0/0.5)]" />
          <span
            className={cn(
              'absolute top-21 left-21 size-2 rounded-full transition-colors duration-500',
              isOn ? 'bg-cyan shadow-[0_0_8px_var(--color-cyan)]' : 'bg-art-steel',
            )}
          />
        </div>
      </div>
    </div>
  );
}
