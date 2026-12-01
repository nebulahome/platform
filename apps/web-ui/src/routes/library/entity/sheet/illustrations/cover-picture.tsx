/**
 * The picture of what a cover covers, as the canvas draws it (`N-Entity-Modal-Cover`): a window
 * with its blind or its slats, curtains drawn from the sides, a garage door - and the light it
 * lets in. Its colours are the drawing's own (`art-*`), the same in both themes.
 */
import { cn } from '@nebulahome/ui';

/** The device classes drawn as a door rather than a window. */
const DOORS = new Set(['garage', 'gate', 'door']);

/** What the picture needs. */
export type CoverPictureProps = {
  /** How open it is, 0 to 100. */
  readonly position: number;

  /** The slats' angle in degrees, when it tilts. */
  readonly tilt: number | null;

  /** Its device class. */
  readonly deviceClass: string | null;

  /** Whether it tilts only, with no position. */
  readonly isTiltOnly: boolean;
};

/**
 * The picture of what the cover covers.
 *
 * @param props - See {@link CoverPictureProps}.
 * @returns The picture.
 */
export function CoverPicture(props: CoverPictureProps) {
  const { position, tilt, deviceClass, isTiltOnly } = props;
  const closed = 100 - position;
  const isDoor = DOORS.has(deviceClass ?? '');
  const isCurtain = deviceClass === 'curtain';
  // How far the slats let light through, from shut (0) to edge on (1).
  const slats = tilt === null ? 0 : Math.min(82, tilt) / 90;
  // How much light comes through: the part uncovered, and between the slats of the part covered.
  const light = isTiltOnly ? slats : position / 100 + (closed / 100) * slats * 0.7;
  // The light it lets into the room glows round it, from where it comes in: under the blind or
  // the door, between the curtains, or the whole window through open slats.
  const glow = (
    <span
      aria-hidden="true"
      className={cn(
        'entity-track pointer-events-none absolute rounded-[32px] blur-xl',
        isDoor ? 'bg-lamp' : 'bg-art-sunset',
        isCurtain ? '-inset-y-2' : '-inset-x-2 -bottom-3',
      )}
      // eslint-disable-next-line react/forbid-dom-props -- the glow is where the light comes in, as strong as it is
      style={
        isCurtain
          ? {
              left: `${String(closed / 2)}%`,
              right: `${String(closed / 2)}%`,
              opacity: 0.03 + light * 0.18,
            }
          : {
              top: `${String(isTiltOnly ? 0 : closed * (1 - slats))}%`,
              opacity: 0.03 + light * 0.18,
            }
      }
    />
  );

  if (isDoor) {
    return (
      <div className="relative shrink-0">
        {glow}
        <div
          aria-hidden="true"
          className="relative h-58 w-42 overflow-hidden rounded-card border-3 border-art-frame bg-linear-to-b from-art-block to-art-deep shadow-[0_18px_40px_-18px_rgb(0_0_0/0.8)]"
        >
          <span className="absolute inset-x-3.5 top-6.5 bottom-0 bg-linear-to-b from-art-garage via-art-garage-glow via-78% to-art-garage-floor" />
          <span className="absolute inset-x-8.5 bottom-2.5 h-6.5 rounded-t-field rounded-b-[4px] bg-art-car" />
          <span
            className="entity-track absolute inset-x-3.5 top-6.5 bg-[repeating-linear-gradient(180deg,var(--color-art-slat-edge)_0_2px,var(--color-art-steel)_2px_22px,var(--color-art-slat-groove)_22px_24px)] shadow-[0_8px_16px_rgb(0_0_0/0.5)]"
            // eslint-disable-next-line react/forbid-dom-props -- the door comes down as far as it is closed
            style={{ height: `calc(${String(closed)}% - ${String((closed / 100) * 26)}px)` }}
          />
          <span className="absolute inset-x-2 top-4 h-2.5 rounded-[4px] bg-art-frame" />
        </div>
      </div>
    );
  }

  return (
    <div className="relative shrink-0">
      {glow}
      <div
        aria-hidden="true"
        className="relative h-58 w-42 overflow-hidden rounded-card border-3 border-art-frame bg-linear-to-b from-art-sky via-art-dusk via-48% to-art-sunset shadow-[0_18px_40px_-18px_rgb(0_0_0/0.8),inset_0_0_0_1px_rgb(255_255_255/0.05)]"
      >
        <span className="absolute top-[72%] left-[60%] size-9 rounded-full bg-[radial-gradient(circle,rgb(255_224_168/0.7)_0%,rgb(255_179_107/0.18)_45%,rgb(255_179_107/0)_70%)]" />
        <span className="absolute inset-x-[-10%] -bottom-4 h-11 rounded-t-[50%] bg-art-hill" />
        {deviceClass === 'curtain' ? (
          <>
            {(['left-0', 'right-0'] as const).map((side) => (
              <span
                key={side}
                className={cn(
                  'entity-track absolute inset-y-0 bg-[repeating-linear-gradient(90deg,var(--color-art-curtain)_0_8px,var(--color-art-curtain-fold)_8px_16px)]',
                  side,
                  side === 'left-0'
                    ? 'shadow-[6px_0_12px_rgb(0_0_0/0.4)]'
                    : 'shadow-[-6px_0_12px_rgb(0_0_0/0.4)]',
                )}
                // eslint-disable-next-line react/forbid-dom-props -- each half covers half of what is closed
                style={{ width: `${String(closed / 2)}%` }}
              />
            ))}
            <span className="absolute inset-x-0 top-0 h-1.5 bg-art-frame" />
          </>
        ) : isTiltOnly ? (
          [...Array.from({ length: 12 }).keys()].map((index) => (
            <span
              key={index}
              className="entity-track absolute inset-x-1.5 h-2.25 rounded-[2px] bg-linear-to-b from-art-slat-face to-art-slat shadow-[0_3px_4px_rgb(0_0_0/0.35)]"
              // eslint-disable-next-line react/forbid-dom-props -- the slats turn to the cover's angle
              style={{
                top: `${String(8 + index * 18)}px`,
                transform: `perspective(200px) rotateX(${String(tilt ?? 0)}deg)`,
              }}
            />
          ))
        ) : (
          <>
            <span className="absolute inset-y-0 left-1/2 -ml-px w-0.5 bg-[rgb(12_14_25/0.5)]" />
            <span className="absolute inset-x-0 top-1/2 -mt-px h-0.5 bg-[rgb(12_14_25/0.5)]" />
            <div
              className={cn(
                'entity-track absolute inset-x-0 top-0 overflow-hidden',
                tilt === null
                  ? 'bg-[repeating-linear-gradient(180deg,var(--color-art-slat-edge)_0_2px,var(--color-art-slat)_2px_10px,var(--color-art-shade)_10px_12px)] shadow-[0_6px_14px_rgb(0_0_0/0.45)]'
                  : 'shadow-[0_6px_14px_rgb(0_0_0/0.3)]',
              )}
              // eslint-disable-next-line react/forbid-dom-props -- the blind comes down as far as it is closed
              style={{ height: `${String(closed)}%` }}
            >
              {tilt === null
                ? null
                : // The slats, turned to the tilt: flat and shut at 0°, edge on and letting the sky
                  // through towards 90°.
                  [...Array.from({ length: 20 }).keys()].map((index) => (
                    <span
                      key={index}
                      className="entity-track absolute inset-x-0 h-2.75 bg-linear-to-b from-art-slat-face to-art-slat-back shadow-[0_2px_3px_rgb(0_0_0/0.35)]"
                      // eslint-disable-next-line react/forbid-dom-props -- each slat at the cover's angle
                      style={{
                        top: `${String(index * 12)}px`,
                        transform: `perspective(240px) rotateX(${String(Math.min(82, tilt))}deg)`,
                      }}
                    />
                  ))}
            </div>
            <div
              className="entity-track absolute -inset-x-0.5 h-2 rounded-[3px] bg-linear-to-b from-art-rail to-art-steel shadow-[0_3px_8px_rgb(0_0_0/0.5)]"
              // eslint-disable-next-line react/forbid-dom-props -- the bar at the foot of the blind
              style={{ top: `calc(${String(closed)}% - 4px)` }}
            />
          </>
        )}
      </div>
    </div>
  );
}
