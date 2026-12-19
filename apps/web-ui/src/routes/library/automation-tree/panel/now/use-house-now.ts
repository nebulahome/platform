/**
 * The house as the Now cards read it: its live readings, the moment it is - kept fresh every half
 * minute - its clock's zone and where it stands, and the sun's day there.
 */
import { useEffect, useState } from 'react';

import {
  nextSunEvent,
  sunPosition,
  type GeoPosition,
  type SunEventSpec,
} from '@nebulahome/contracts';

import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { clockOf, type HouseNow } from '@/routes/library/automation-tree/panel/now/condition-now';

/** How often the moment is read again. */
const TICK_MS = 30_000;

/**
 * The house now, kept fresh.
 *
 * @returns What the house says now.
 */
export function useHouseNow(): HouseNow {
  const house = useEditorHouse();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, TICK_MS);

    return () => {
      clearInterval(timer);
    };
  }, []);

  return {
    stateOf: house.stateOf,
    membersOf: house.membersOf,
    now,
    timeZone: house.timeZone,
    position: house.position,
  };
}

/**
 * A moment as hours past midnight on the house's clock.
 *
 * @param at - The moment.
 * @param timeZone - The house's zone.
 * @returns The hours.
 */
export function hoursOf(at: Date, timeZone: string): number {
  return clockOf(at, timeZone).minutes / 60;
}

/**
 * The start of the house's day a moment falls in.
 *
 * @param now - The moment.
 * @param timeZone - The house's zone.
 * @returns Midnight before it, on the house's clock.
 */
export function startOfHouseDay(now: Date, timeZone: string): Date {
  return new Date(
    now.getTime() - clockOf(now, timeZone).minutes * 60_000 - now.getSeconds() * 1000,
  );
}

/**
 * When a moment of the sun next comes after midnight today, as hours on the house's clock.
 *
 * @param spec - The moment.
 * @param position - Where the house stands.
 * @param now - The moment it is.
 * @param timeZone - The house's zone.
 * @returns The hours, or null when it does not come today.
 */
export function sunHourToday(
  spec: SunEventSpec,
  position: GeoPosition,
  now: Date,
  timeZone: string,
): number | null {
  const start = startOfHouseDay(now, timeZone);
  const at = nextSunEvent(spec, position, start);

  return at === null || at.getTime() - start.getTime() >= 86_400_000 ? null : hoursOf(at, timeZone);
}

/** The sun's day: when it rises and sets, in hours, and how high it climbs. */
export type SunDay = { readonly rise: number; readonly set: number; readonly peak: number };

/**
 * The sun's day where the house stands.
 *
 * @param position - Where the house stands.
 * @param now - The moment it is.
 * @param timeZone - The house's zone.
 * @returns The day, or null where the sun does not both rise and set today.
 */
export function sunDayOf(position: GeoPosition, now: Date, timeZone: string): SunDay | null {
  const rise = sunHourToday({ event: 'sunrise' }, position, now, timeZone);
  const set = sunHourToday({ event: 'sunset' }, position, now, timeZone);
  const noon = nextSunEvent({ event: 'solar_noon' }, position, startOfHouseDay(now, timeZone));

  if (rise === null || set === null || noon === null) {
    return null;
  }

  return { rise, set, peak: sunPosition(noon, position).elevation };
}
