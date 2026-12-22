/**
 * Where the house is: a town looked up, the pin put on the roof, how far round it the house
 * reaches, and the coordinates for who knows them. Whichever is changed, the others follow.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { HOUSE_RADIUS_MAXIMUM, HOUSE_RADIUS_MINIMUM } from '@nebulahome/contracts';
import { Disclosure, Slider, TextField } from '@nebulahome/ui';

import { fetchSetupTowns } from '@/auth/api';
import { Combobox } from '@/components/combobox';
import { HomeLocationPreview } from '@/components/home-location-preview';
import { numberFormat } from '@/i18n/formatters';
import { parsePosition, positionText, type HousePosition } from '@/lib/house-position';
import { signalled } from '@/lib/signalled';
import { useDebounced } from '@/lib/use-debounced';
import { edit, useFirstRun } from '@/routes/first-run/store';

// The map's library is large, and nobody who only signs in needs it.
const HouseMap = lazy(async () =>
  import('@/routes/library/house-map').then((module) => ({ default: module.HouseMap })),
);

/** How long the typing of a town pauses before it is looked for, in milliseconds. */
const TYPED_MS = 150;

/** How long the house stands still before its town is asked, in milliseconds. */
const MOVED_MS = 300;

/** The fewest letters a town is looked for by. */
const SHORTEST_SEARCH = 2;

/** How many decimals the folded line shows of a coordinate: ten metres. */
const SHOWN_DECIMALS = 4;

/** The box of the map, whatever draws in it. */
const MAP_BOX = 'h-56 rounded-inner border-border-strong';

/**
 * Keeps Enter in a field half way through from making the house where it still is.
 *
 * @param event - The key pressed.
 */
function holdEnter(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault();
  }
}

/**
 * Puts the house somewhere, by the map or the coordinates: its town is asked after.
 *
 * @param position - Where.
 */
function moveTo(position: HousePosition): void {
  edit({ position, isTownStale: true });
}

/**
 * Renders the town's field: the towns called as typed, and the one the house stands in.
 *
 * @returns The field.
 */
export function TownField() {
  const { t } = useTranslation();
  const { town, position, isTownStale } = useFirstRun((state) => state.draft);
  const [typed, setTyped] = useState<string | null>(null);
  const words = (typed ?? '').trim();
  const settled = useDebounced(words, TYPED_MS);
  const isSearching = words.length >= SHORTEST_SEARCH;
  const found = useQuery({
    queryKey: ['setup', 'towns', settled],
    enabled: isSearching && settled.length >= SHORTEST_SEARCH,
    queryFn: signalled(async (signal) => fetchSetupTowns({ q: settled }, signal)),
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const towns = isSearching ? (found.data ?? []) : [];

  // The town the house was moved to. Asked by position, so an answer about an earlier one, however
  // late, is never taken for this one's.
  const spot = useDebounced(position, MOVED_MS);
  const near = useQuery({
    queryKey: ['setup', 'town-at', spot?.latitude, spot?.longitude],
    enabled: isTownStale && spot !== null,
    queryFn: signalled(async (signal) =>
      spot === null
        ? []
        : fetchSetupTowns({ latitude: spot.latitude, longitude: spot.longitude }, signal),
    ),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const towned = near.data;

  useEffect(() => {
    if (isTownStale && spot === position && towned !== undefined) {
      edit({ town: towned[0]?.name ?? '', isTownStale: false });
    }
  }, [isTownStale, spot, position, towned]);

  return (
    // Left without picking one, the field says again where the house is.
    <div
      role="presentation"
      onKeyDown={typed === null ? undefined : holdEnter}
      onBlur={() => {
        setTyped(null);
      }}
    >
      <Combobox
        label={t('firstRun.home.town', 'Town')}
        placeholder={t('firstRun.home.townPlaceholder', 'Search')}
        listTitle={t('firstRun.home.towns', 'Towns')}
        value={typed ?? town}
        onChange={setTyped}
        options={towns.map((each) => ({
          id: `${each.name} ${each.province}`,
          label: each.name,
          detail: `${each.province} · ${each.region}`,
        }))}
        emptyText={
          isSearching && settled === words && found.isSuccess && !found.isPlaceholderData
            ? t('firstRun.home.noTown', 'No such town: click on the map')
            : undefined
        }
        onPick={(option) => {
          const picked = towns.find((each) => `${each.name} ${each.province}` === option.id);

          if (picked !== undefined) {
            edit({
              position: { latitude: picked.latitude, longitude: picked.longitude },
              town: picked.name,
              isTownStale: false,
            });
          }

          setTyped(null);
        }}
      />
    </div>
  );
}

/**
 * Renders the street map with the house on it; without internet, the drawing that needs none.
 *
 * @returns The map.
 */
export function PlaceMap() {
  const { position, radius, timeZone } = useFirstRun((state) => state.draft);
  const isMapAway = useFirstRun((state) => state.isMapAway);

  if (isMapAway) {
    return <HomeLocationPreview position={position} timeZone={timeZone} />;
  }

  return (
    // Leaflet stacks its panes high: they stay under the town's list.
    <div className="isolate">
      <Suspense fallback={<div className={`${MAP_BOX} border bg-surface-raised`} />}>
        <HouseMap
          value={position}
          radius={radius}
          fitsRadius
          className={MAP_BOX}
          onChange={moveTo}
          onRadiusChange={(next) => {
            edit({ radius: next });
          }}
          onUnavailable={() => {
            useFirstRun.setState({ isMapAway: true });
          }}
        />
      </Suspense>
    </div>
  );
}

/**
 * Renders how far round it the house reaches: by the metre here, finer on the map's ring.
 *
 * @returns The slider.
 */
export function RadiusSlider() {
  const { t } = useTranslation();
  const { position, radius } = useFirstRun((state) => state.draft);

  return (
    <Slider
      label={t('firstRun.home.radius', 'Radius of the house')}
      min={HOUSE_RADIUS_MINIMUM}
      max={HOUSE_RADIUS_MAXIMUM}
      value={radius}
      disabled={position === null}
      display={t('library.houseMap.metres', '{{metres}} m', {
        metres: numberFormat({ maximumFractionDigits: 1 }).format(radius),
      })}
      onChange={(next) => {
        edit({ radius: next });
      }}
    />
  );
}

/**
 * Renders the coordinates, folded: closed they are read on its line, open they are typed.
 *
 * @returns The fold.
 */
export function Coordinates() {
  const { t } = useTranslation();
  const position = useFirstRun((state) => state.draft.position);
  const [typed, setTyped] = useState<{ latitude: string; longitude: string } | null>(null);
  const shown = typed ?? {
    latitude: positionText(position?.latitude ?? null),
    longitude: positionText(position?.longitude ?? null),
  };
  /**
   * Reads two boxes, whichever sign the decimals are written with.
   *
   * @param boxes - What they say.
   * @returns The position, none, or what is wrong.
   */
  const read = (boxes: typeof shown): ReturnType<typeof parsePosition> =>
    parsePosition(boxes.latitude.replace(',', '.'), boxes.longitude.replace(',', '.'));
  const parsed = read(shown);
  /**
   * Keeps what is typed, and moves the house there once it is a position.
   *
   * @param next - What the boxes say.
   */
  const change = (next: typeof shown): void => {
    const now = read(next);

    setTyped(next);

    if ('position' in now && now.position !== null) {
      moveTo(now.position);
    }
  };

  return (
    <Disclosure
      label={
        <span className="flex grow items-center justify-between gap-3">
          <span>{t('firstRun.home.coordinates', 'Coordinates')}</span>
          {position === null ? null : (
            <span className="pr-1 font-mono text-mono-caption text-foreground-subtle">
              {`${position.latitude.toFixed(SHOWN_DECIMALS)}, ${position.longitude.toFixed(SHOWN_DECIMALS)}`}
            </span>
          )}
        </span>
      }
    >
      <div
        className="grid grid-cols-2 items-start gap-5 pt-0.5 pb-1"
        onKeyDown={'problem' in parsed ? holdEnter : undefined}
        onBlur={() => {
          // A position that reads well is the house's own from here on.
          if ('position' in parsed && parsed.position !== null) {
            setTyped(null);
          }
        }}
      >
        <TextField
          label={t('firstRun.home.latitude', 'Latitude')}
          inputMode="decimal"
          autoComplete="off"
          className="font-mono"
          placeholder="45.4642"
          value={shown.latitude}
          error={
            'problem' in parsed && shown.latitude !== '' && shown.longitude !== ''
              ? parsed.problem
              : undefined
          }
          onChange={(event) => {
            change({ ...shown, latitude: event.target.value });
          }}
        />
        <TextField
          label={t('firstRun.home.longitude', 'Longitude')}
          inputMode="decimal"
          autoComplete="off"
          className="font-mono"
          placeholder="9.1900"
          value={shown.longitude}
          onChange={(event) => {
            change({ ...shown, longitude: event.target.value });
          }}
        />
      </div>
    </Disclosure>
  );
}
