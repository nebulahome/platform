/**
 * The house's map, whose code is asked for a step ahead: its library is large, and nobody who only
 * signs in needs it.
 *
 * Not a `lazy` component, which shows its fallback for 300 ms even when the code is here already:
 * React holds every reveal back that long.
 */
import { useEffect, useState, type ComponentType } from 'react';

import type { HouseMapProps } from '@/routes/library/house-map';

/** The map's component, once its code is here. */
let Loaded: ComponentType<HouseMapProps> | null = null;

/** The one reading of the code. */
let loading: Promise<void> | null = null;

/**
 * Reads the map's code, once. A failure - the network - is tried again by whoever asks next.
 *
 * @returns Once it is here, or could not be had.
 */
export async function loadHouseMap(): Promise<void> {
  loading ??= import('@/routes/library/house-map').then(
    (module) => {
      Loaded = module.HouseMap;
    },
    () => {
      loading = null;
    },
  );

  return loading;
}

/**
 * Renders the map; its empty box while the code is on its way.
 *
 * @param props - See {@link HouseMapProps}.
 * @returns The map: at the first drawing, when its code was asked for ahead.
 */
export function ReadyMap(props: HouseMapProps) {
  const [isHere, setHere] = useState(Loaded !== null);

  useEffect(() => {
    if (!isHere) {
      void loadHouseMap().then(() => {
        setHere(Loaded !== null);
      });
    }
  }, [isHere]);

  return isHere && Loaded !== null ? (
    <Loaded {...props} />
  ) : (
    <div className={`${props.className ?? ''} border bg-surface-raised`} />
  );
}
