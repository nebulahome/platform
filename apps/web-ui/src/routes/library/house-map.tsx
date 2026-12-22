/**
 * The map the house is placed on.
 *
 * Leaflet, driven by hand inside effects: the map is an imperative thing with its own DOM, and an
 * effect that creates it on mount and removes it on unmount is the honest way to hold one
 * (RULES.md 15.2). Nothing else about it is React's business - the tiles it asks for, the click it
 * turns into a position, the marks it draws - so the only state here is what React draws round it:
 * whether the first tiles are in, and whether the zoom buttons can go further. The pin's house
 * glyph is the kit's icon, drawn hidden by React and copied into the pin Leaflet makes.
 *
 * The tiles come from the API, not from a tile server. A plain `<img>` cannot carry the
 * session's credential, so the layer below fetches each tile through the client and hands the
 * picture to the image as a blob. That is also what makes the map work with the internet away:
 * the API serves the buffer it keeps on disk around the house.
 *
 * Given a radius, the map draws the ring of the area the house covers. With `onRadiusChange` a handle
 * shows on the ring where the pointer comes near it, anywhere round it, and drags the radius to a
 * tenth of a metre (or steps it with the arrows when focused; always shown where there is no
 * hover). The pin drags too. Nothing flies the view on a release: the round buttons zoom and bring
 * the view back onto the house. `isStatic` is the house card's map: no dragging, zooming,
 * buttons or credit line (the dialog's map carries OpenStreetMap's credit). The map fades in once
 * its first tiles are in, house, ring and all, rather than the pin showing on an empty box.
 *
 * On the dark theme the tiles go through the night filter drawn below: the street map is light,
 * and the filter lays it out in the page's navy - the ground as dark as the card, the streets a
 * lighter navy, the words dim - keeping a little of its own blue and green for water and fields.
 * The wheel zooms smoothly (see `smoothWheelZoom`).
 *
 * The view moves only when the house does: the effects read its latitude and longitude, never the
 * position object, which is new on every render of the caller. Read as an object, every live
 * update of the page flew the map back onto the ring - the map shook, and undid a zoom.
 */
import L from 'leaflet';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  HOUSE_RADIUS_MAXIMUM,
  HOUSE_RADIUS_MINIMUM,
  HOUSE_RADIUS_STEP,
} from '@nebulahome/contracts';
import { AppIcon, cn, IconButton, isMotionReduced } from '@nebulahome/ui';

import { numberFormat } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import { apiBlob } from '@/lib/api-client';
import { smoothWheelZoom } from '@/routes/library/smooth-wheel-zoom';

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

  /**
   * Whether the view settles on the ring when the radius changes from outside the map - a slider
   * beside it. Never while its own handle sets it.
   */
  readonly fitsRadius?: boolean;

  /** Called when every tile in view was given up on and none ever came: there is no internet. */
  readonly onUnavailable?: () => void;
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

/** How far one arrow press moves the radius, in metres; ten times that with Shift. */
const RADIUS_KEY_STEP = 1;

/** How near the ring the pointer brings up the handle, in pixels. */
const RING_REACH = 12;

/** Nearer the house than this the pointer is on the pin, and the handle stays away, in pixels. */
const PIN_REACH = 18;

/** How long the map waits for its first tiles before it shows anyway, in ms (offline). */
const LOAD_FALLBACK_MS = 2500;

/** How long after a pin or the handle is let go a click on the map is the release, not a click. */
const RELEASE_CLICK_MS = 400;

/**
 * How far round the view the ring is drawn, in views: a ring cut at the edge of what was drawn
 * would show cut while the map zooms out, until it is drawn again.
 */
const RING_PADDING = 2;

/**
 * The night filter's tone, by how dark a spot of the street map is (0 the white of a street, 1
 * the black of a word, in twentieths): the blue of the page's navy at that spot. The white of the
 * streets turns lighter than the ground round them, which is what makes them read as streets.
 */
const NIGHT_BLUE = [
  0.26, 0.09, 0.1, 0.135, 0.165, 0.19, 0.21, 0.235, 0.26, 0.29, 0.32, 0.35, 0.38, 0.41, 0.44, 0.47,
  0.5, 0.52, 0.54, 0.56, 0.58,
];

/**
 * A channel of the night tone, as a share of its blue: the navy's in the dark, warmer towards the
 * words.
 *
 * @param dark - The share in the dark.
 * @param light - The share at the words.
 * @returns The channel's table, for `feFuncR` or `feFuncG`.
 */
function nightChannel(dark: number, light: number): string {
  const last = NIGHT_BLUE.length - 1;

  return NIGHT_BLUE.map((blue, index) =>
    (blue * (dark + ((light - dark) * index) / last)).toFixed(3),
  ).join(' ');
}

/**
 * How dark a spot is, for the tone: one minus a lightness that counts the yellow and orange of the
 * main roads as white as the side streets, so all the roads come out alike.
 */
const NIGHT_DARKNESS_ROW = '-1 -0.2 0.2 0 1';

/** The spot's own colour less its grey, about the middle: its hue, kept a little. */
const NIGHT_HUE_MATRIX =
  '0.7874 -0.7152 -0.0722 0 0.5 -0.2126 0.2848 -0.0722 0 0.5 -0.2126 -0.7152 0.9278 0 0.5 0 0 0 1 0';

/** How much of the street map's own hue the night keeps. */
const NIGHT_HUE_SHARE = 0.2;

/** How long the view takes to settle on the ring, in seconds. */
const REFIT_SECONDS = 0.38;

/** Metres in a degree of latitude. */
const METRES_PER_DEGREE = 111_320;

/** How long a radius set from outside stands still before the view settles on it, in ms. */
const RADIUS_SETTLE_MS = 160;

/** How long the radius stays shown after an arrow press, in ms. */
const KEY_TIP_MS = 1400;

/**
 * The deepest zoom the hub keeps round the house (the API's `TILE_ZOOM_MAXIMUM`): deeper, the
 * map enlarges these rather than fetch past the cache, so it stays quick and works offline.
 */
const CACHED_ZOOM_MAXIMUM = 17;

/** How close two positions may be and still be the same place: a tenth of a metre. */
const SAME_PLACE = 1e-6;

/**
 * How the view frames the ring, as the board does. In the dialog the ring is 1/2.7 of the map's
 * height across, so a margin of 0.13 of the height each side; on the card it fills the height and
 * the house stands at 59 % of the map's width (the card's words are on the left).
 *
 * @param map - The map, for its size.
 * @param isStatic - Whether it is the card's.
 * @returns Leaflet's fit options.
 */
function frameOf(map: L.Map, isStatic: boolean): L.FitBoundsOptions {
  const size = map.getSize();

  return isStatic
    ? { paddingTopLeft: [size.x * 0.18, 0], paddingBottomRight: [0, 0] }
    : { padding: [size.y * 0.13, size.y * 0.13] };
}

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
 * A radius to a tenth of a metre, as it is kept.
 *
 * @param metres - Any radius.
 * @returns It, to a tenth, in its range.
 */
function tenths(metres: number): number {
  // Divided, not multiplied by the step: 123 / 10 is 12.3, where 123 * 0.1 is 12.300000000000001.
  const perMetre = Math.round(1 / HOUSE_RADIUS_STEP);

  return clampRadius(Math.round(metres * perMetre) / perMetre);
}

/**
 * The radius a handle dragged so far from the house sets: in its range, to a tenth of a metre.
 *
 * @param metres - The handle's distance from the house.
 * @returns The radius.
 */
export function radiusFromDistance(metres: number): number {
  return tenths(metres);
}

/**
 * The radius one arrow press makes.
 *
 * @param radius - The radius now.
 * @param direction - 1 for larger, -1 for smaller.
 * @param isLarge - Shift is held: ten times as far.
 * @returns The radius, 1 m away (10 m with Shift), in its range.
 */
export function stepRadius(radius: number, direction: 1 | -1, isLarge = false): number {
  return tenths(radius + direction * RADIUS_KEY_STEP * (isLarge ? 10 : 1));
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
 * Where the ring is at an angle round the house: the handle's place.
 *
 * @param map - The map, for its pixels.
 * @param at - The house.
 * @param radius - The ring's radius, in metres.
 * @param angle - Round from the east, clockwise on the screen, in radians.
 * @returns The point.
 */
function ringPoint(map: L.Map, at: L.LatLng, radius: number, angle: number): L.LatLng {
  const centre = map.latLngToLayerPoint(at);
  const reach = map.latLngToLayerPoint(eastOf(at, radius)).x - centre.x;

  return map.layerPointToLatLng(
    L.point(centre.x + reach * Math.cos(angle), centre.y + reach * Math.sin(angle)),
  );
}

/**
 * Says a radius: "12.5 m".
 *
 * @param radius - In metres.
 * @returns The words.
 */
function radiusText(radius: number): string {
  return translate('library.houseMap.metres', '{{metres}} m', {
    metres: numberFormat({ maximumFractionDigits: 1 }).format(radius),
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
 * The map's round buttons at its top left: zoom in, zoom out and, a step apart, back onto the
 * house. Leaflet is told their presses and wheel are not the map's, so a click on one never
 * places the house.
 *
 * @param props - What the buttons do.
 * @param props.zoomEdge - Which way the zoom can go no further, if either.
 * @param props.canCentre - Whether there is a house to go back to.
 * @param props.onZoomIn - Zooms in.
 * @param props.onZoomOut - Zooms out.
 * @param props.onCentre - Brings the view back onto the house and its ring.
 * @returns The buttons.
 */
function MapButtons(props: {
  readonly zoomEdge: 'in' | 'out' | null;
  readonly canCentre: boolean;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onCentre: () => void;
}) {
  const { t } = useTranslation();
  const { zoomEdge, canCentre, onZoomIn, onZoomOut, onCentre } = props;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (box.current !== null) {
      L.DomEvent.disableClickPropagation(box.current);
      L.DomEvent.disableScrollPropagation(box.current);
    }
  }, []);

  const face = 'size-8.5 bg-surface/75 text-foreground backdrop-blur-sm';

  return (
    <div
      ref={box}
      className="house-map-controls absolute top-3 left-3 z-1000 flex flex-col gap-1.5"
    >
      <IconButton
        variant="raised"
        label={t('library.houseMap.zoomIn', 'Zoom in')}
        title={t('library.houseMap.zoomIn', 'Zoom in')}
        disabled={zoomEdge === 'in'}
        className={face}
        onClick={onZoomIn}
      >
        <AppIcon id="plus" size={16} />
      </IconButton>
      <IconButton
        variant="raised"
        label={t('library.houseMap.zoomOut', 'Zoom out')}
        title={t('library.houseMap.zoomOut', 'Zoom out')}
        disabled={zoomEdge === 'out'}
        className={face}
        onClick={onZoomOut}
      >
        <AppIcon id="minus" size={16} />
      </IconButton>
      {canCentre ? (
        <IconButton
          variant="raised"
          label={t('library.houseMap.centre', 'Back to the house')}
          title={t('library.houseMap.centre', 'Back to the house')}
          className={cn(face, 'mt-1.5')}
          onClick={onCentre}
        >
          <AppIcon id="locate-fixed" size={16} />
        </IconButton>
      ) : null}
    </div>
  );
}

/**
 * Renders the map.
 *
 * @param props - See {@link HouseMapProps}.
 * @returns The map's box.
 */
export function HouseMap(props: HouseMapProps) {
  const { t } = useTranslation();

  const {
    value,
    onChange,
    className,
    radius,
    onRadiusChange,
    isStatic = false,
    fitsRadius = false,
    onUnavailable,
  } = props;
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const mark = useRef<L.CircleMarker | null>(null);
  const pin = useRef<L.Marker | null>(null);
  const ring = useRef<L.Circle | null>(null);
  const handle = useRef<L.Marker | null>(null);
  const glyph = useRef<HTMLSpanElement>(null);
  // When a pin or the handle was last let go: the click the release makes is not a click.
  const releasedAt = useRef(Number.NEGATIVE_INFINITY);
  // The radius the map's own handle set last: the view does not settle on it.
  const ownRadius = useRef<number | null>(null);
  // Where round the ring the handle stands, in radians from the east.
  const handleAngle = useRef(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [zoomEdge, setZoomEdge] = useState<'in' | 'out' | null>(null);
  const nightId = `house-map-night-${useId().replace(/[^\w-]/gu, '')}`;
  const hasRing = radius !== undefined;
  const isPlaced = value !== null;

  // The latest values, for the listeners registered once.
  const latest = useRef({ onChange, onRadiusChange, onUnavailable, radius: radius ?? 0 });

  useEffect(() => {
    latest.current = { onChange, onRadiusChange, onUnavailable, radius: radius ?? 0 };
  }, [onChange, onRadiusChange, onUnavailable, radius]);

  /**
   * Settles the view on the ring, moving there unless motion is reduced or the map is the card's.
   *
   * @param isInstant - Jump there: the box was resized.
   */
  const refit = (isInstant = false): void => {
    const at = pin.current?.getLatLng();

    if (map.current === null || at === undefined) {
      return;
    }

    // From the house and the radius: the ring's own bounds need a map already in view.
    const bounds = at.toBounds(latest.current.radius * 2);

    if (isInstant || isStatic || isMotionReduced()) {
      map.current.fitBounds(bounds, frameOf(map.current, isStatic));
    } else {
      map.current.flyToBounds(bounds, {
        ...frameOf(map.current, isStatic),
        duration: REFIT_SECONDS,
      });
    }
  };

  // A ref, so the listeners registered once settle the view as it is drawn now.
  const refitRef = useRef<(isInstant?: boolean) => void>(refit);

  useEffect(() => {
    refitRef.current = refit;
  });

  useEffect(() => {
    const element = container.current;

    if (element === null) {
      return undefined;
    }

    // The night filter drawn below, for the tiles: the stylesheet applies it on the dark theme.
    element.style.setProperty('--house-map-night', `url("#${nightId}")`);

    const created = L.map(element, {
      attributionControl: !isStatic,
      // Quarter zooms (any zoom on the card), so the ring is framed as the board frames it.
      zoomSnap: isStatic ? 0 : 0.25,
      renderer: L.svg({ padding: RING_PADDING }),
      // The wheel zooms smoothly, below; the buttons are the page's own, drawn by React.
      scrollWheelZoom: false,
      zoomControl: false,
      ...(isStatic
        ? {
            dragging: false,
            doubleClickZoom: false,
            boxZoom: false,
            keyboard: false,
            touchZoom: false,
          }
        : {}),
    });

    // The map shows once its first tiles are in, or after a while without them.
    const fallback = window.setTimeout(() => {
      setIsLoaded(true);
    }, LOAD_FALLBACK_MS);

    let hasTile = false;

    new ApiTileLayer('', {
      attribution: translate(
        'library.houseMap.openstreetmapContributors',
        '© OpenStreetMap contributors',
      ),
      maxZoom: 19,
      maxNativeZoom: CACHED_ZOOM_MAXIMUM,
      // Tiles of the zooms passed through while zooming are not fetched; more are kept round the view.
      updateWhenZooming: false,
      keepBuffer: 4,
    })
      .on('tileload', () => {
        hasTile = true;
      })
      // Every tile in view has come, or has been given up on.
      .on('load', () => {
        window.clearTimeout(fallback);
        setIsLoaded(true);

        if (!hasTile) {
          latest.current.onUnavailable?.();
        }
      })
      .addTo(created);
    const stopWheel = isStatic ? null : smoothWheelZoom(created);

    // The zoom buttons go grey at the ends of the zoom.
    created.on('zoomend', () => {
      const zoom = created.getZoom();

      setZoomEdge(
        zoom >= created.getMaxZoom() ? 'in' : zoom <= created.getMinZoom() ? 'out' : null,
      );
    });

    if (!isStatic) {
      // OpenStreetMap's credit stays; Leaflet's own link and flag are not required.
      created.attributionControl.setPrefix(false);
      created.on('click', (event: L.LeafletMouseEvent) => {
        // Let go off the handle, the release lands on the map: it must not move the house.
        if (performance.now() - releasedAt.current < RELEASE_CLICK_MS) {
          return;
        }

        latest.current.onChange({
          latitude: round(event.latlng.lat),
          longitude: round(event.latlng.lng),
        });
      });
    }

    map.current = created;

    // The box changes size as a dialog grows into place: the map learns its size and settles again.
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            created.invalidateSize({ pan: false });
            refitRef.current(true);
          });

    observer?.observe(element);

    return () => {
      window.clearTimeout(fallback);
      observer?.disconnect();
      stopWheel?.();
      created.remove();
      map.current = null;
      mark.current = null;
      pin.current = null;
      ring.current = null;
      handle.current = null;
    };
  }, [isStatic, nightId]);

  const latitude = value?.latitude ?? null;
  const longitude = value?.longitude ?? null;

  useEffect(() => {
    const current = map.current;

    if (current === null) {
      return;
    }

    if (latitude === null || longitude === null) {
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
        mark.current = L.circleMarker([latitude, longitude], {
          radius: MARK_RADIUS,
          color: primaryColor(),
          weight: 3,
          fillOpacity: 0.35,
        });
        mark.current.addTo(current);
        current.setView([latitude, longitude], PLACED_ZOOM);
      } else {
        mark.current.setLatLng([latitude, longitude]);
        current.panTo([latitude, longitude]);
      }

      return;
    }

    const at = L.latLng(latitude, longitude);

    if (pin.current === null) {
      ring.current = L.circle(at, {
        radius: latest.current.radius,
        color: primaryColor(),
        weight: isStatic ? 1.2 : 1.5,
        opacity: isStatic ? 0.35 : 0.7,
        fillOpacity: isStatic ? 0.07 : 0.12,
        interactive: false,
      }).addTo(current);

      const made = L.marker(at, {
        icon: L.divIcon({
          className: 'house-map-pin',
          // The board's pin: a 10 px disc radius on the card, 12 px in the dialog.
          iconSize: isStatic ? [20, 20] : [24, 24],
          html: `<span class="house-map-pin-disc">${glyph.current?.innerHTML ?? ''}</span>`,
        }),
        draggable: !isStatic,
        keyboard: false,
        interactive: !isStatic,
      }).addTo(current);

      made.on('drag', () => {
        const moved = made.getLatLng();

        ring.current?.setLatLng(moved);
        handle.current?.setLatLng(
          ringPoint(current, moved, latest.current.radius, handleAngle.current),
        );
      });
      made.on('dragend', () => {
        const moved = made.getLatLng();

        // Left where it was dropped: the view stays put.
        releasedAt.current = performance.now();
        latest.current.onChange({ latitude: round(moved.lat), longitude: round(moved.lng) });
      });
      pin.current = made;

      // Drawn already settled on the ring.
      current.fitBounds(at.toBounds(latest.current.radius * 2), frameOf(current, isStatic));
    } else if (!pin.current.getLatLng().equals(at, SAME_PLACE)) {
      // Moved from outside (the boxes, a click; a pin dragged is already there). The view goes to
      // it only when it is out of sight - the card's always follows.
      pin.current.setLatLng(at);
      ring.current?.setLatLng(at);
      handle.current?.setLatLng(ringPoint(current, at, latest.current.radius, handleAngle.current));

      if (isStatic || !current.getBounds().contains(at)) {
        refitRef.current();
      }
    }
  }, [latitude, longitude, hasRing, isStatic]);

  // The ring follows the radius; the handle stays on its east edge.
  useEffect(() => {
    const at = pin.current?.getLatLng();

    if (radius === undefined || at === undefined) {
      return undefined;
    }

    ring.current?.setRadius(radius);

    if (map.current !== null) {
      handle.current?.setLatLng(ringPoint(map.current, at, radius, handleAngle.current));
    }

    handle.current?.setTooltipContent(radiusText(radius));

    const element = handle.current?.getElement();

    element?.setAttribute('aria-valuenow', String(radius));
    element?.setAttribute('aria-valuetext', radiusText(radius));

    // The card's map has no handle to let go of: it settles as the radius changes.
    if (isStatic) {
      refitRef.current();
    }

    if (!fitsRadius || radius === ownRadius.current) {
      return undefined;
    }

    const settle = window.setTimeout(() => {
      refitRef.current();
    }, RADIUS_SETTLE_MS);

    return () => {
      window.clearTimeout(settle);
    };
  }, [radius, isStatic, fitsRadius]);

  const canResize = onRadiusChange !== undefined && !isStatic;

  // The handle on the ring, while the radius can change: shown where the pointer comes near the
  // ring, wherever round it, or always where nothing hovers.
  useEffect(() => {
    const current = map.current;
    const house = pin.current;

    if (!canResize || current === null || house === null) {
      return undefined;
    }

    const isAlwaysShown = window.matchMedia('(hover: none)').matches;
    const made = L.marker(
      ringPoint(current, house.getLatLng(), latest.current.radius, handleAngle.current),
      {
        // A 32 px target round the 16 px disc, as the board's knob.
        icon: L.divIcon({ className: 'house-map-handle', iconSize: [32, 32] }),
        draggable: true,
        keyboard: false,
      },
    )
      .bindTooltip(radiusText(latest.current.radius), {
        direction: 'top',
        offset: [0, -8],
        opacity: 1,
        className: 'house-map-tip',
      })
      .addTo(current);
    const element = made.getElement();
    let isDragging = false;

    /**
     * Shows or hides the handle.
     *
     * @param isShown - Whether it shows.
     */
    const show = (isShown: boolean): void => {
      element?.classList.toggle('is-shown', isShown || isAlwaysShown);
    };

    show(false);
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

    let keyTimer = 0;

    /**
     * Brings the handle to the ring where the pointer is, when the pointer is near the ring.
     *
     * @param event - The pointer.
     */
    const onPointerMove = (event: PointerEvent): void => {
      if (isDragging || event.pointerType === 'touch') {
        return;
      }

      const at = house.getLatLng();
      const pointer = current.mouseEventToLayerPoint(event);
      const centre = current.latLngToLayerPoint(at);
      const reach = current.latLngToLayerPoint(eastOf(at, latest.current.radius)).x - centre.x;
      const distance = pointer.distanceTo(centre);
      const isNear = distance > PIN_REACH && Math.abs(distance - reach) <= RING_REACH;

      if (isNear) {
        handleAngle.current = Math.atan2(pointer.y - centre.y, pointer.x - centre.x);
        made.setLatLng(ringPoint(current, at, latest.current.radius, handleAngle.current));
      }

      show(isNear);
    };

    /** Hides the handle once the pointer has left the map, unless it is held. */
    const onPointerLeave = (): void => {
      if (!isDragging) {
        show(false);
      }
    };

    const box = current.getContainer();

    box.addEventListener('pointermove', onPointerMove);
    box.addEventListener('pointerleave', onPointerLeave);

    made.on('dragstart', () => {
      isDragging = true;
      window.clearTimeout(keyTimer);
      show(true);
    });
    made.on('drag', () => {
      const at = house.getLatLng();
      const next = radiusFromDistance(at.distanceTo(made.getLatLng()));
      const centre = current.latLngToLayerPoint(at);
      const held = current.latLngToLayerPoint(made.getLatLng());

      // The handle keeps to the ring, at the angle it is pulled to.
      handleAngle.current = Math.atan2(held.y - centre.y, held.x - centre.x);
      made.setLatLng(ringPoint(current, at, next, handleAngle.current));
      made.openTooltip();
      ownRadius.current = next;
      latest.current.onRadiusChange?.(next);
    });
    made.on('dragend', () => {
      // Let go, the view stays as it is: the round button brings it back onto the house.
      isDragging = false;
      releasedAt.current = performance.now();
      made.closeTooltip();
    });

    /**
     * Steps the radius with the arrows: a metre, ten with Shift.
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
      ownRadius.current = stepRadius(latest.current.radius, direction, event.shiftKey);
      latest.current.onRadiusChange?.(ownRadius.current);
      made.openTooltip();

      // The radius stays shown a moment after the last press.
      window.clearTimeout(keyTimer);
      keyTimer = window.setTimeout(() => {
        made.closeTooltip();
      }, KEY_TIP_MS);
    };

    element?.addEventListener('keydown', onKey);
    handle.current = made;

    return () => {
      window.clearTimeout(keyTimer);
      box.removeEventListener('pointermove', onPointerMove);
      box.removeEventListener('pointerleave', onPointerLeave);
      element?.removeEventListener('keydown', onKey);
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
      data-loading={isLoaded ? undefined : ''}
      className={cn(
        'house-map h-72 w-full overflow-hidden rounded-field border border-border bg-surface-raised',
        isStatic && 'house-map-static',
        className,
      )}
    >
      <span ref={glyph} hidden>
        <AppIcon id="house" size={14} />
      </span>
      {isStatic ? null : (
        <MapButtons
          zoomEdge={zoomEdge}
          canCentre={hasRing && isPlaced}
          onZoomIn={() => {
            map.current?.zoomIn();
          }}
          onZoomOut={() => {
            map.current?.zoomOut();
          }}
          onCentre={() => {
            refitRef.current();
          }}
        />
      )}
      {/* Not hidden: a filter in a hidden subtree draws nothing. */}
      <svg aria-hidden="true" className="pointer-events-none absolute size-0">
        <filter
          id={nightId}
          colorInterpolationFilters="sRGB"
          x="0"
          y="0"
          width="100%"
          height="100%"
        >
          <feColorMatrix
            in="SourceGraphic"
            type="matrix"
            result="darkness"
            values={`${NIGHT_DARKNESS_ROW} ${NIGHT_DARKNESS_ROW} ${NIGHT_DARKNESS_ROW} 0 0 0 1 0`}
          />
          <feComponentTransfer in="darkness" result="tone">
            <feFuncR type="table" tableValues={nightChannel(0.46, 0.7)} />
            <feFuncG type="table" tableValues={nightChannel(0.53, 0.74)} />
            <feFuncB type="table" tableValues={NIGHT_BLUE.join(' ')} />
          </feComponentTransfer>
          <feColorMatrix in="SourceGraphic" type="matrix" result="hue" values={NIGHT_HUE_MATRIX} />
          <feComposite
            in="tone"
            in2="hue"
            operator="arithmetic"
            k1={0}
            k2={1}
            k3={NIGHT_HUE_SHARE}
            k4={-NIGHT_HUE_SHARE / 2}
          />
        </filter>
      </svg>
    </div>
  );
}
