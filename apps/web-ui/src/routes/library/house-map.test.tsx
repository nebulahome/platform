/**
 * The map the house is placed on.
 *
 * Leaflet is stood in for - it draws on a canvas jsdom does not have - and what is checked is
 * the glue: a click on the map becomes a position, a position becomes a mark, and the map is
 * taken down with the component.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HouseMap, radiusFromDistance, stepRadius } from './house-map';

/** The handlers the fake map was given, by event. */
const handlers = new Map<string, (event: { latlng: { lat: number; lng: number } }) => void>();

/** The handlers the tile layer was given, by event. */
const tiles = vi.hoisted(() => new Map<string, () => void>());

const fakeMap = {
  setView: vi.fn(),
  on: vi.fn((event: string, handler: (event: { latlng: { lat: number; lng: number } }) => void) => {
    handlers.set(event, handler);
  }),
  remove: vi.fn(),
  addLayer: vi.fn(),
  getZoom: vi.fn(() => 2),
  panTo: vi.fn(),
  fitBounds: vi.fn(),
  flyToBounds: vi.fn(),
  invalidateSize: vi.fn(),
  getSize: vi.fn(() => ({ x: 512, y: 256 })),
  getContainer: vi.fn(() => document.createElement('div')),
  getBounds: vi.fn(() => ({ contains: () => false })),
  getMinZoom: vi.fn(() => 0),
  getMaxZoom: vi.fn(() => 19),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  latLngToLayerPoint: vi.fn((at: { lat: number; lng: number }) => ({
    x: at.lng * 1e5,
    y: -at.lat * 1e5,
  })),
  layerPointToLatLng: vi.fn((at: { x: number; y: number }) => ({
    lat: -at.y / 1e5,
    lng: at.x / 1e5,
  })),
  attributionControl: { setPrefix: vi.fn() },
};

/** A point, as Leaflet's `latLng` makes one. */
type FakePoint = {
  lat: number;
  lng: number;
  distanceTo: () => number;
  toBounds: () => string;
  equals: (other: { lat: number; lng: number }) => boolean;
};

/**
 * A point.
 *
 * @param lat - Its latitude.
 * @param lng - Its longitude.
 * @returns The point.
 */
function point(lat: number, lng: number): FakePoint {
  return {
    lat,
    lng,
    distanceTo: () => 0,
    toBounds: () => 'bounds',
    equals: (other) => Math.abs(other.lat - lat) < 1e-6 && Math.abs(other.lng - lng) < 1e-6,
  };
}

/** The markers made for a ring: the pin, then the handle, each with an element of its own. */
const markers: {
  element: HTMLElement;
  handlers: Map<string, () => void>;
  at: FakePoint;
}[] = [];

const fakeCircle = {
  addTo: vi.fn(function addTo(this: unknown) {
    return this;
  }),
  setLatLng: vi.fn(),
  setRadius: vi.fn(),
  remove: vi.fn(),
};

const fakeMarker = {
  addTo: vi.fn(),
  setLatLng: vi.fn(),
  remove: vi.fn(),
};

vi.mock('leaflet', () => {
  /** Stands in for Leaflet's tile layer class, which the map subclasses. */
  class TileLayer {
    /**
     * Adds the layer to a map.
     *
     * @returns The layer.
     */
    public addTo(): this {
      return this;
    }

    /**
     * Listens to the layer.
     *
     * @param event - What it says.
     * @param handler - Who hears it.
     * @returns The layer.
     */
    public on(event: string, handler: () => void): this {
      tiles.set(event, handler);

      return this;
    }
  }

  return {
    default: {
      map: vi.fn(() => fakeMap),
      circleMarker: vi.fn(() => fakeMarker),
      svg: vi.fn(() => ({})),
      DomEvent: { disableClickPropagation: vi.fn(), disableScrollPropagation: vi.fn() },
      point: vi.fn((x: number, y: number) => ({ x, y })),
      latLng: vi.fn((lat: number, lng: number) => point(lat, lng)),
      circle: vi.fn(() => fakeCircle),
      divIcon: vi.fn((options: unknown) => options),
      marker: vi.fn((at: FakePoint) => {
        const made = {
          element: document.createElement('div'),
          handlers: new Map<string, () => void>(),
          at,
        };
        const api = {
          addTo: () => api,
          bindTooltip: () => api,
          on: (event: string, handler: () => void) => {
            made.handlers.set(event, handler);

            return api;
          },
          getElement: () => made.element,
          getLatLng: () => made.at,
          setLatLng: (next: FakePoint) => {
            made.at = next;
          },
          setTooltipContent: vi.fn(),
          openTooltip: vi.fn(),
          closeTooltip: vi.fn(),
          remove: vi.fn(),
        };

        markers.push(made);

        return api;
      }),
      TileLayer,
    },
  };
});

beforeEach(() => {
  handlers.clear();
  markers.length = 0;
  vi.clearAllMocks();
});

describe('HouseMap', () => {
  it('turns a click on the map into a position, rounded to a metre or so', () => {
    const onChange = vi.fn();

    render(<HouseMap value={null} onChange={onChange} />);

    handlers.get('click')?.({ latlng: { lat: 45.46421234567, lng: 9.19000987654 } });

    expect(onChange).toHaveBeenCalledWith({ latitude: 45.464212, longitude: 9.19001 });
  });

  it('marks the house where it stands, and looks at it', () => {
    render(<HouseMap value={{ latitude: 45.4642, longitude: 9.19 }} onChange={vi.fn()} />);

    expect(fakeMarker.addTo).toHaveBeenCalledWith(fakeMap);
    expect(fakeMap.setView).toHaveBeenCalledWith([45.4642, 9.19], expect.any(Number));
  });

  it('shows the whole world while the house is not placed', () => {
    render(<HouseMap value={null} onChange={vi.fn()} />);

    expect(fakeMarker.addTo).not.toHaveBeenCalled();
    expect(fakeMap.setView).toHaveBeenCalledWith(expect.anything(), 2);
  });

  it('takes the map down with the component', () => {
    const { unmount } = render(<HouseMap value={null} onChange={vi.fn()} />);

    unmount();

    expect(fakeMap.remove).toHaveBeenCalledOnce();
  });

  it('draws the ring and settles on it, and steps the radius by a metre with the arrows', () => {
    const onRadiusChange = vi.fn();

    render(
      <HouseMap
        value={{ latitude: 45.3452, longitude: 10.7368 }}
        onChange={vi.fn()}
        radius={100}
        onRadiusChange={onRadiusChange}
      />,
    );

    expect(fakeMap.fitBounds).toHaveBeenCalledWith('bounds', { padding: [33.28, 33.28] });

    const knob = markers[1]?.element;

    expect(knob?.getAttribute('role')).toBe('slider');
    expect(knob?.getAttribute('aria-valuenow')).toBe('100');

    fireEvent.keyDown(knob!, { key: 'ArrowRight' });
    expect(onRadiusChange).toHaveBeenLastCalledWith(101);

    fireEvent.keyDown(knob!, { key: 'ArrowDown' });
    expect(onRadiusChange).toHaveBeenLastCalledWith(99);

    fireEvent.keyDown(knob!, { key: 'ArrowUp', shiftKey: true });
    expect(onRadiusChange).toHaveBeenLastCalledWith(110);
  });

  it('takes the click a release off the handle makes for no click on the map', () => {
    const onChange = vi.fn();

    render(
      <HouseMap
        value={{ latitude: 45.3452, longitude: 10.7368 }}
        onChange={onChange}
        radius={100}
        onRadiusChange={vi.fn()}
      />,
    );

    markers[1]?.handlers.get('dragend')?.();
    handlers.get('click')?.({ latlng: { lat: 45.36, lng: 10.75 } });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the view where it is when the caller draws the same place again', () => {
    const { rerender } = render(
      <HouseMap
        value={{ latitude: 45.3452, longitude: 10.7368 }}
        onChange={vi.fn()}
        radius={100}
      />,
    );

    // A live update of the page: a new position object, the same place, a new radius.
    rerender(
      <HouseMap
        value={{ latitude: 45.3452, longitude: 10.7368 }}
        onChange={vi.fn()}
        radius={150}
      />,
    );

    expect(fakeMap.flyToBounds).not.toHaveBeenCalled();
    expect(fakeCircle.setRadius).toHaveBeenLastCalledWith(150);

    rerender(
      <HouseMap value={{ latitude: 45.35, longitude: 10.74 }} onChange={vi.fn()} radius={150} />,
    );

    expect(fakeMap.flyToBounds).toHaveBeenCalledOnce();
  });

  it('zooms with its own buttons, and brings the view back onto the house', () => {
    render(
      <HouseMap
        value={{ latitude: 45.3452, longitude: 10.7368 }}
        onChange={vi.fn()}
        radius={100}
        onRadiusChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to the house' }));

    expect(fakeMap.zoomIn).toHaveBeenCalledOnce();
    expect(fakeMap.zoomOut).toHaveBeenCalledOnce();
    expect(fakeMap.flyToBounds).toHaveBeenCalledOnce();
  });

  it('settles on a radius set beside it, not on the one its own handle sets', () => {
    vi.useFakeTimers();

    const onRadiusChange = vi.fn();
    /**
     * The map with a radius a slider beside it sets too.
     *
     * @param radius - The radius.
     * @returns The map.
     */
    const withRadius = (radius: number): ReactElement => (
      <HouseMap
        value={{ latitude: 45.3452, longitude: 10.7368 }}
        onChange={vi.fn()}
        radius={radius}
        fitsRadius
        onRadiusChange={onRadiusChange}
      />
    );
    const { rerender } = render(withRadius(100));

    vi.advanceTimersByTime(1000);
    fakeMap.flyToBounds.mockClear();

    fireEvent.keyDown(markers[1]!.element, { key: 'ArrowRight' });
    rerender(withRadius(101));
    vi.advanceTimersByTime(1000);
    expect(fakeMap.flyToBounds).not.toHaveBeenCalled();

    // A slider dragged: the view settles once, when it stands still.
    rerender(withRadius(120));
    rerender(withRadius(140));
    vi.advanceTimersByTime(1000);
    expect(fakeMap.flyToBounds).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('says when no tile could be had, and not when one came', () => {
    const onUnavailable = vi.fn();

    render(<HouseMap value={null} onChange={vi.fn()} onUnavailable={onUnavailable} />);
    act(() => {
      tiles.get('tileload')?.();
      tiles.get('load')?.();
    });
    expect(onUnavailable).not.toHaveBeenCalled();

    render(<HouseMap value={null} onChange={vi.fn()} onUnavailable={onUnavailable} />);
    act(() => {
      tiles.get('load')?.();
    });
    expect(onUnavailable).toHaveBeenCalledOnce();
  });

  it('draws no handle on a static map', () => {
    render(
      <HouseMap
        value={{ latitude: 45.3452, longitude: 10.7368 }}
        onChange={vi.fn()}
        radius={100}
        isStatic
      />,
    );

    expect(markers).toHaveLength(1);
  });
});

describe('the radius', () => {
  it('follows the handle to a tenth of a metre, within 10 m and 200 m', () => {
    expect(radiusFromDistance(52.44)).toBe(52.4);
    expect(radiusFromDistance(12.25)).toBe(12.3);
    expect(radiusFromDistance(3)).toBe(10);
    expect(radiusFromDistance(9000)).toBe(200);
  });

  it('steps a metre at a time, ten with Shift, within its range', () => {
    expect(stepRadius(50, 1)).toBe(51);
    expect(stepRadius(11.3, 1)).toBe(12.3);
    expect(stepRadius(10.5, -1)).toBe(10);
    expect(stepRadius(195, 1, true)).toBe(200);
  });
});
