/**
 * The robot mower's garden, as the canvas draws it (`N-Entity-Modal-Mower`): the lawn, the part
 * mown so far while it works, the patio, two bushes, the dock and the mower where its activity
 * puts it. Its colours are the drawing's own (`art-*`), the same in both themes.
 */
import { useTranslation } from 'react-i18next';

import { cn } from '@nebulahome/ui';

/** Where the mower sits in the garden, by what it is doing. */
const MOWER_SPOTS: Readonly<Record<string, string>> = {
  mowing: 'top-20.25 left-46.25',
  paused: 'top-20.25 left-46.25',
  error: 'top-20.25 left-46.25',
  idle: 'top-20.25 left-46.25',
  returning: 'top-27.5 left-24',
  docked: 'top-39.25 left-5.75',
};

/** What the garden needs. */
export type GardenProps = {
  /** What the mower is doing: `mowing`, `paused`, `docked`… */
  readonly activity: string;
};

/**
 * The garden with the mower in it.
 *
 * @param props - See {@link GardenProps}.
 * @returns The picture.
 */
export function Garden(props: GardenProps) {
  const { t } = useTranslation();
  const { activity } = props;

  return (
    <div
      aria-hidden="true"
      className="relative h-44 overflow-hidden rounded-card bg-[repeating-linear-gradient(90deg,var(--color-art-grass)_0_22px,var(--color-art-grass-stripe)_22px_44px)] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]"
    >
      {activity === 'mowing' || activity === 'paused' ? (
        <span className="absolute inset-y-0 left-0 w-[54%] bg-[repeating-linear-gradient(90deg,var(--color-art-grass-mown)_0_22px,var(--color-art-grass-mown-stripe)_22px_44px)]" />
      ) : null}
      <span className="absolute top-0 right-0 h-13.5 w-21 rounded-bl-card bg-art-patio" />
      <span className="absolute top-5.5 left-5.5 size-10 rounded-full bg-[radial-gradient(circle_at_35%_35%,var(--color-art-bush),var(--color-art-bush-shade))]" />
      <span className="absolute right-9 bottom-6.5 size-7.5 rounded-full bg-[radial-gradient(circle_at_35%_35%,var(--color-art-bush),var(--color-art-bush-shade))]" />
      <span className="absolute bottom-3 left-3.5 h-5 rounded-[6px] bg-canvas/60 pr-2 pl-7.5 text-micro leading-5 text-foreground-muted">
        {t('entity.sheet.robot.dock', 'Dock')}
      </span>
      <span
        className={cn(
          'absolute size-5.5 rounded-chip border-3 bg-art-mower transition-[top,left] duration-700',
          activity === 'error'
            ? 'border-danger shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-danger)_30%,transparent)]'
            : 'border-success shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-success)_30%,transparent)]',
          MOWER_SPOTS[activity],
        )}
      />
    </div>
  );
}
