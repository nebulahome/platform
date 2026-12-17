/**
 * The map the house is placed on.
 *
 * Leaflet, driven by hand inside effects: the map is an imperative thing with its own DOM, and an
 * effect that creates it on mount and removes it on unmount is the honest way to hold one
 * (RULES.md 15.2). Nothing else about it is React's business - the tiles it asks for, the click it
 * turns into a position, the marks it draws - so nothing is state here. The pin's house glyph is
 * the kit's icon, drawn hidden by React and copied into the pin Leaflet makes.
 *
 * The tiles come from the API, not from a tile server. A plain `<img>` cannot carry the
 * session's credential, so the layer below fetches each tile through the client and hands the
 * picture to the image as a blob. That is also what makes the map work with the internet away:
 * the API serves the buffer it keeps on disk around the house.
 *
 * Given a radius, the map draws the ring of the area kept on the hub around the house, and with
 * `onRadiusChange` a handle on its east edge that drags (or steps with the arrows) the radius; the
 * pin drags too, and on release the view settles on the ring. `isStatic` is the house card's map:
 * no dragging, zooming or controls.
 */
import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { HOUSE_RADIUS_MAXIMUM, HOUSE_RADIUS_MINIMUM } from '@nebulahome/contracts';
import { AppIcon, cn, isMotionReduced } from '@nebulahome/ui';

import { numberFormat } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import { apiBlob } from '@/lib/api-client';

import 'leaflet/dist/leaflet.css';
import './house-map.css';

/** Where the house stands. */
export type HousePosition = {
  readonly latitude: number;
  readonly longitude: number;
};

/** What the map needs. */
export type HouseMapProps = {
  /** Where the house stands, or null while it has not been placed. */
  readonly value: HousePosition | null;

  /** Called with where the map was clicked, or where the pin was dropped. */
  readonly onChange: (position: HousePosition) => void;

  /** Anything extra for the map's box. */
  readonly className?: string;

  /** How far round the house its map is kept, in metres: draws the ring. */
  readonly radius?: number;

  /** Called with the radius as the handle on the ring sets it. */
  readonly onRadiusChange?: (radius: number) => void;

  /** The house card's map: no dragging, zooming or controls. */
  readonly isStatic?: boolean;
};

/** How close the map looks at a placed house. */
const PLACED_ZOOM = 16;

/** The whole world, for a house not yet placed. */
const WORLD_ZOOM = 2;

/** Where the world view is centred: mid-latitudes, where most houses are. */
const WORLD_CENTRE: [number, number] = [30, 10];

/** How many decimals a position keeps: six is a tenth of a metre. */
const POSITION_DECIMALS = 6;

/** How wide the mark on the house is, without a ring. */
const MARK_RADIUS = 9;

/** How far one arrow press moves the radius, in metres. */
const RADIUS_KEY_STEP = 25;

/** How long the view takes to settle on the ring, in seconds. */
const REFIT_SECONDS = 0.38;

/** Metres in a degree of latitude. */
const METRES_PER_DEGREE = 111_320;

/**
 * A tile layer whose tiles come through the API client, credential and all.
 */
class ApiTileLayer extends L.TileLayer {
  /**
   * Makes one tile: an image filled in once the picture has arrived.
   *
   * @param coords - Which tile.
   * @param done - Told when the picture is there, or why it is not.
   * @returns The image.
   */
  public override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = document.createElement('img');

    tile.alt = '';

    apiBlob(`/map/tiles/${String(coords.z)}/${String(coords.x)}/${String(coords.y)}`)
      .then((blob) => {
        const url = URL.createObjectURL(blob);

        tile.addEventListener('load', () => {
          URL.revokeObjectURL(url);
          done(undefined, tile);
        });
        tile.src = url;
      })
      .catch((error: unknown) => {
        done(error instanceof Error ? error : new Error(String(error)), tile);
      });

    return tile;
  }
}

/**
 * Rounds a coordinate to what is worth keeping.
 *
 * @param degrees - The coordinate.
 * @returns The coordinate, to a tenth of a metre.
 */
function round(degrees: number): number {
  return Number(degrees.toFixed(POSITION_DECIMALS));
}

/**
 * Holds a radius in its range.
 *
 * @param metres - Any radius.
 * @returns It, between the smallest and the largest.
 */
function clampRadius(metres: number): number {
  return Math.min(HOUSE_RADIUS_MAXIMUM, Math.max(HOUSE_RADIUS_MINIMUM, metres));
}

/**
 * The radius a handle dragged so far from the house sets: in its range, on 10 m steps.
 *
 * @param metres - The handle's distance from the house.
 * @returns The radius.
 */
export function radiusFromDistance(metres: number): number {
  return clampRadius(Math.round(metres / 10) * 10);
}

/**
 * The radius one arrow press makes.
 *
 * @param radius - The radius now.
 * @param direction - 1 for larger, -1 for smaller.
 * @returns The radius, 25 m away, in its range.
 */
export function stepRadius(radius: number, direction: 1 | -1): number {
  return clampRadius(radius + direction * RADIUS_KEY_STEP);
}

/**
 * Where the ring's east edge is.
 *
 * @param at - The house.
 * @param radius - The ring's radius, in metres.
 * @returns The point.
 */
function eastOf(at: L.LatLng, radius: number): L.LatLng {
  const cos = Math.cos((at.lat * Math.PI) / 180);

  return L.latLng(at.lat, at.lng + radius / (METRES_PER_DEGREE * Math.max(cos, 0.01)));
}

/**
 * Says a radius: "250 m".
 *
 * @param radius - In metres.
 * @returns The words.
 */
function radiusText(radius: number): string {
  return translate('library.houseMap.metres', '{{metres}} m', {
    metres: numberFormat().format(radius),
  });
}

/**
 * Reads the theme's primary colour, for what the map draws itself.
 *
 * @returns The colour, as CSS has it.
 */
function primaryColor(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim();
}

/**
 * Renders the map.
 *
 * @param props - See {@link HouseMapProps}.
 * @returns The map's box.
 */
export function HouseMap(props: HouseMapProps) {
  const { t } = useTranslation();

  const { value, onChange, className, radius, onRadiusChange, isStatic = false } = props;
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const mark = useRef<L.CircleMarker | null>(null);
  const pin = useRef<L.Marker | null>(null);
  const ring = useRef<L.Circle | null>(null);
  const handle = useRef<L.Marker | null>(null);
  const glyph = useRef<HTMLSpanElement>(null);
  const hasRing = radius !== undefined;
  const isPlaced = value !== null;

  // The latest values, for the listeners registered once.
  const latest = useRef({ onChange, onRadiusChange, radius: radius ?? 0 });

  useEffect(() => {
    latest.current = { onChange, onRadiusChange, radius: radius ?? 0 };
  }, [onChange, onRadiusChange, radius]);

  useEffect(() => {
    const element = container.current;

    if (element === null) {
      return undefined;
    }

    const created = L.map(element, {
      attributionControl: true,
      ...(isStatic
        ? {
            dragging: false,
            zoomControl: false,
            scrollWheelZoom: false,
            doubleClickZoom: false,
            boxZoom: false,
            keyboard: false,
            touchZoom: false,
          }
        : {}),
    });

    new ApiTileLayer('', {
      attribution: translate(
        'library.houseMap.openstreetmapContributors',
        '© OpenStreetMap contributors',
      ),
      maxZoom: 19,
    }).addTo(created);

    if (!isStatic) {
      created.on('click', (event: L.LeafletMouseEvent) => {
        latest.current.onChange({
          latitude: round(event.latlng.lat),
          longitude: round(event.latlng.lng),
        });
      });
    }

    map.current = created;

    return () => {
      created.remove();
      map.current = null;
      mark.current = null;
      pin.current = null;
      ring.current = null;
      handle.current = null;
    };
  }, [isStatic]);

  /** Settles the view on the ring, moving there unless motion is reduced. */
  const refit = (): void => {
    const at = pin.current?.getLatLng();

    if (map.current === null || at === undefined) {
      return;
    }

    // From the house and the radius: the ring's own bounds need a map already in view.
    const bounds = at.toBounds(latest.current.radius * 2);

    if (isMotionReduced()) {
      map.current.fitBounds(bounds);
    } else {
      map.current.flyToBounds(bounds, { duration: REFIT_SECONDS });
    }
  };

  // A ref, so the listeners registered once settle the view as it is drawn now.
  const refitRef = useRef(refit);

  useEffect(() => {
    refitRef.current = refit;
  });

  useEffect(() => {
    const current = map.current;

    if (current === null) {
      return;
    }

    if (value === null) {
      mark.current?.remove();
      mark.current = null;
      pin.current?.remove();
      pin.current = null;
      ring.current?.remove();
      ring.current = null;
      handle.current?.remove();
      handle.current = null;
      current.setView(WORLD_CENTRE, WORLD_ZOOM);

      return;
    }

    if (!hasRing) {
      // Without a ring, the plain mark of the house.
      if (mark.current === null) {
        mark.current = L.circleMarker([value.latitude, value.longitude], {
          radius: MARK_RADIUS,
          color: primaryColor(),
          weight: 3,
          fillOpacity: 0.35,
        });
        mark.current.addTo(current);
        current.setView([value.latitude, value.longitude], PLACED_ZOOM);
      } else {
        mark.current.setLatLng([value.latitude, value.longitude]);
        current.panTo([value.latitude, value.longitude]);
      }

      return;
    }

    const at = L.latLng(value.latitude, value.longitude);

    if (pin.current === null) {
      ring.current = L.circle(at, {
        radius: latest.current.radius,
        color: primaryColor(),
        weight: 1.5,
        fillOpacity: isStatic ? 0.07 : 0.12,
        interactive: false,
      }).addTo(current);

      const made = L.marker(at, {
        icon: L.divIcon({
          className: 'house-map-pin',
          iconSize: [24, 24],
          html: `<span class="house-map-pin-disc">${glyph.current?.innerHTML ?? ''}</span>`,
        }),
        draggable: !isStatic,
        keyboard: false,
        interactive: !isStatic,
      }).addTo(current);

      made.on('drag', () => {
        const moved = made.getLatLng();

        ring.current?.setLatLng(moved);
        handle.current?.setLatLng(eastOf(moved, latest.current.radius));
      });
      made.on('dragend', () => {
        const moved = made.getLatLng();

        latest.current.onChange({ latitude: round(moved.lat), longitude: round(moved.lng) });
        refitRef.current();
      });
      pin.current = made;

      // Drawn already settled on the ring.
      current.fitBounds(at.toBounds(latest.current.radius * 2));
    } else {
      pin.current.setLatLng(at);
      ring.current?.setLatLng(at);
      handle.current?.setLatLng(eastOf(at, latest.current.radius));
      refitRef.current();
    }
  }, [value, hasRing, isStatic]);

  // The ring follows the radius; the handle stays on its east edge.
  useEffect(() => {
    const at = pin.current?.getLatLng();

    if (radius === undefined || at === undefined) {
      return;
    }

    ring.current?.setRadius(radius);
    handle.current?.setLatLng(eastOf(at, radius));
    handle.current?.setTooltipContent(radiusText(radius));

    const element = handle.current?.getElement();

    element?.setAttribute('aria-valuenow', String(radius));
    element?.setAttribute('aria-valuetext', radiusText(radius));
  }, [radius]);

  const canResize = onRadiusChange !== undefined && !isStatic;

  // The handle on the ring, while the radius can change.
  useEffect(() => {
    const current = map.current;
    const house = pin.current;

    if (!canResize || current === null || house === null) {
      return undefined;
    }

    const made = L.marker(eastOf(house.getLatLng(), latest.current.radius), {
      icon: L.divIcon({ className: 'house-map-handle', iconSize: [16, 16] }),
      draggable: true,
      keyboard: false,
    })
      .bindTooltip(radiusText(latest.current.radius), {
        direction: 'top',
        offset: [0, -10],
        className: 'house-map-tip',
      })
      .addTo(current);
    const element = made.getElement();

    element?.setAttribute('tabindex', '0');
    element?.setAttribute('role', 'slider');
    element?.setAttribute(
      'aria-label',
      translate('library.houseMap.areaAround', 'Area around the house'),
    );
    element?.setAttribute('aria-valuemin', String(HOUSE_RADIUS_MINIMUM));
    element?.setAttribute('aria-valuemax', String(HOUSE_RADIUS_MAXIMUM));
    element?.setAttribute('aria-valuenow', String(latest.current.radius));
    element?.setAttribute('aria-valuetext', radiusText(latest.current.radius));

    made.on('drag', () => {
      const next = radiusFromDistance(house.getLatLng().distanceTo(made.getLatLng()));

      // The handle keeps to the ring's east edge whichever way it is pulled.
      made.setLatLng(eastOf(house.getLatLng(), next));
      made.openTooltip();
      latest.current.onRadiusChange?.(next);
    });
    made.on('dragend', () => {
      made.closeTooltip();
      refitRef.current();
    });

    /**
     * Steps the radius with the arrows.
     *
     * @param event - The key.
     */
    const onKey = (event: KeyboardEvent): void => {
      const direction =
        event.key === 'ArrowUp' || event.key === 'ArrowRight'
          ? 1
          : event.key === 'ArrowDown' || event.key === 'ArrowLeft'
            ? -1
            : 0;

      if (direction === 0) {
        return;
      }

      event.preventDefault();
      latest.current.onRadiusChange?.(stepRadius(latest.current.radius, direction));
      made.openTooltip();
    };

    /** Settles the view once the keys have done. */
    const onKeyUp = (): void => {
      refitRef.current();
    };

    element?.addEventListener('keydown', onKey);
    element?.addEventListener('keyup', onKeyUp);
    handle.current = made;

    return () => {
      element?.removeEventListener('keydown', onKey);
      element?.removeEventListener('keyup', onKeyUp);
      made.remove();
      handle.current = null;
    };
  }, [canResize, isPlaced, hasRing, isStatic]);

  return (
    <div
      ref={container}
      role="application"
      aria-label={t('library.houseMap.map', 'Map')}
      aria-hidden={isStatic || undefined}
      className={cn(
        'house-map h-72 w-full overflow-hidden rounded-field border border-border bg-surface-raised',
        isStatic && 'house-map-static',
        className,
      )}
    >
      <span ref={glyph} hidden>
        <AppIcon id="house" size={14} />
      </span>
    </div>
  );
}
