/**
 * The house at the top of the Areas page: its name, where it stands and the state of the map kept
 * around it, how many floors, rooms and placed devices it has, and - when some devices are in no
 * room - a pill that opens them. Behind the words the map itself, the house's pin and the ring of
 * the map kept on the hub, fading in from the left (from the top on a phone).
 */
import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { HOUSE_RADIUS_DEFAULT, type AreaView, type TileCacheStatus } from '@nebulahome/contracts';
import { AppIcon, Button, Card, cn } from '@nebulahome/ui';

import { HouseMap } from '@/routes/library/house-map';

/** What the card needs. */
export type HouseCardProps = {
  readonly house: AreaView;
  readonly floorCount: number;
  readonly roomCount: number;

  /** How many devices are in a room. */
  readonly placedCount: number;

  /** How many devices are in none. */
  readonly looseCount: number;

  /** How much of the map around the house is on disk; undefined while unread. */
  readonly tiles: TileCacheStatus | undefined;

  /** Whether the map around the house is being fetched right now. */
  readonly isCaching: boolean;

  /** Whether the house can be changed. */
  readonly canEdit: boolean;

  /** Opens the House dialog, out of the button. */
  readonly onEdit: (origin: HTMLElement) => void;

  /** Opens the devices without a room, out of the pill. */
  readonly onLoose: (origin: HTMLElement) => void;
};

/**
 * Does nothing: the card's map is not to be clicked.
 */
function stayPut(): void {
  // The card's map is a picture of where the house stands.
}

/**
 * Renders the card.
 *
 * @param props - See {@link HouseCardProps}.
 * @returns The card.
 */
export function HouseCard(props: HouseCardProps) {
  const { t } = useTranslation();

  const {
    house,
    floorCount,
    roomCount,
    placedCount,
    looseCount,
    tiles,
    isCaching,
    canEdit,
    onEdit,
    onLoose,
  } = props;
  const position =
    house.latitude === null || house.longitude === null
      ? null
      : { latitude: house.latitude, longitude: house.longitude };
  const isSaving = isCaching || (tiles !== undefined && tiles.cached < tiles.total);

  /**
   * One figure of the stats: the number large, then its words.
   *
   * @param count - The number.
   * @param words - What it counts, in the number's plural.
   * @returns The stat.
   */
  const stat = (count: number, words: string) => (
    <span>
      <b className="mr-1.25 text-title font-semibold text-foreground tabular max-sm:text-subhead">
        {count}
      </b>
      {words}
    </span>
  );

  return (
    <Card as="section" radius="panel" className="relative overflow-hidden" aria-label={house.name}>
      {position === null ? null : (
        <div
          aria-hidden="true"
          className="absolute inset-y-0 right-0 left-[30%] [mask-image:linear-gradient(90deg,transparent,#000_42%)] max-sm:relative max-sm:inset-auto max-sm:h-29 max-sm:[mask-image:linear-gradient(180deg,#000_45%,transparent)]"
        >
          <HouseMap
            value={position}
            onChange={stayPut}
            radius={house.radius ?? HOUSE_RADIUS_DEFAULT}
            isStatic
            className="h-full rounded-none border-0"
          />
        </div>
      )}

      <div
        className={cn(
          'relative flex flex-col px-6 py-5.5 max-sm:px-4 max-sm:pb-4.5',
          position !== null && 'max-sm:-mt-8.5 max-sm:pt-0',
        )}
      >
        <h2 className="pr-36 text-headline-sm font-semibold text-foreground max-sm:pr-0">
          {house.name}
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-ui-sm text-foreground-muted">
          <AppIcon id="map-pin" size={14} />
          {position === null ? (
            t('library.housePanel.notPlaced', 'Not placed')
          ) : (
            <>
              <span className="font-mono">
                {position.latitude.toFixed(4)}, {position.longitude.toFixed(4)}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'ml-2.5 size-1.75 rounded-full',
                  isSaving ? 'animate-blink bg-warning' : 'bg-success',
                )}
              />
              {isSaving
                ? t('library.areas.mapSaving', 'Saving the map for offline use…')
                : t('library.areas.mapSaved', 'Map saved for offline use')}
            </>
          )}
        </p>

        {floorCount === 0 ? null : (
          <div className="mt-4 flex flex-wrap items-center gap-x-5.5 gap-y-2 text-ui text-foreground-muted max-sm:gap-x-4 max-sm:gap-y-1.5">
            {stat(
              floorCount,
              t('library.areas.floorWords', {
                count: floorCount,
                defaultValue_one: 'floor',
                defaultValue_other: 'floors',
              }),
            )}
            {stat(
              roomCount,
              t('library.areas.roomWords', {
                count: roomCount,
                defaultValue_one: 'room',
                defaultValue_other: 'rooms',
              }),
            )}
            {stat(
              placedCount,
              t('library.areas.placedWords', {
                count: placedCount,
                defaultValue_one: 'device in rooms',
                defaultValue_other: 'devices in rooms',
              }),
            )}
            {looseCount === 0 ? null : (
              <button
                type="button"
                onClick={(event: MouseEvent<HTMLButtonElement>) => {
                  onLoose(event.currentTarget);
                }}
                className="press flex h-8.5 items-center gap-1 rounded-pill border border-warning/30 bg-warning/9 pr-2 pl-3 text-ui text-warning transition-colors duration-120 hover:border-warning/45 hover:bg-warning/16"
              >
                <b className="text-subhead font-semibold tabular">{looseCount}</b>
                {t('library.areas.withoutRoom', 'without a room')}
                <AppIcon id="chevron-right" size={16} />
              </button>
            )}
          </div>
        )}
      </div>

      {canEdit ? (
        <Button
          variant="ghost"
          size="compact"
          onClick={(event) => {
            onEdit(event.currentTarget);
          }}
          className="absolute top-4.5 right-4.5 bg-surface/60 backdrop-blur-sm max-sm:top-3 max-sm:right-3"
        >
          <AppIcon id={position === null ? 'map-pin' : 'pencil'} size={14} />
          {position === null
            ? t('library.areas.placeHouse', 'Place the house')
            : t('library.areas.editHouse', 'Edit house')}
        </Button>
      ) : null}
    </Card>
  );
}
