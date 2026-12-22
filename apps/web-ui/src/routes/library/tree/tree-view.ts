/**
 * Moving the view over an automation's tree: where it starts, fitting it, zooming, and bringing a
 * block into sight.
 *
 * React Flow pans and zooms; these say where to. The **free area** is the canvas less what covers
 * it: the rail at the left, the islands' row at the top, the panel at the right when it is open.
 * The view starts at 90 % with the tree's top just under the islands, centred in the free area; a
 * zoom button zooms round the free area's centre; Fit fits the tree in it, never past 100 %
 * (Appendix C §4.1).
 */
import { useReactFlow, useStoreApi } from '@xyflow/react';
import { useCallback, useMemo } from 'react';

import { useReducedMotion } from '@/lib/use-reduced-motion';

/** How far the view zooms out, in, where it starts, and how much a press zooms. */
export const ZOOM = { min: 0.2, max: 2, home: 0.9, step: 1.25 } as const;

/** Below this zoom the tree is seen from far: big words, no +. */
export const FAR_ZOOM = 0.5;

/** The panel's width with its margin, which the free area loses while it is open. */
export const PANEL_ROOM = 392;

/** The islands' row at the top. */
const TOP_ROOM = 72;

/** How much room a fitted tree keeps round it. */
const FIT_PADDING = 40;

/** How close to the free area's edge a revealed block may sit before the view moves. */
const REVEAL_MARGIN = 24;

/** How long a zoom button and a reveal take. */
export const VIEW_MS = { zoom: 320, reveal: 420 } as const;

/**
 * The view's easing: fast, then settling.
 *
 * @param t - From 0 to 1.
 * @returns How far along.
 */
function ease(t: number): number {
  return 1 - (1 - t) ** 4;
}

/** A box, in the tree's pixels or the canvas's. */
export type ViewBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** Whether the map shows, and what turns it on and off. */
export type TreeMapSwitch = { readonly isOn: boolean; readonly toggle: () => void };

/** What moves the view. */
export type TreeView = {
  /** The canvas less the rail, the islands' row and the open panel. */
  readonly area: () => ViewBox;

  /** Moves the view to a place and a zoom. */
  readonly goTo: (x: number, y: number, zoom: number, ms?: number) => void;

  /** The view as it starts: 90 %, the tree's top under the islands. */
  readonly home: (ms?: number) => void;

  /** The whole tree in the free area, at 100 % at most. */
  readonly fit: (ms?: number) => void;

  /** Zooms by a factor round the free area's centre. */
  readonly zoomBy: (factor: number) => void;

  /** Zooms to a level round the free area's centre. */
  readonly zoomTo: (zoom: number) => void;

  /**
   * Brings a box of the tree into the free area's middle, when it is not in the free area already
   * (or always, `isCentred`), at the zoom it has.
   */
  readonly reveal: (box: ViewBox, options?: { readonly isCentred?: boolean }) => void;
};

/**
 * Moves the view over a tree.
 *
 * @param bounds - The box round the tree.
 * @param isPanelOpen - Whether the panel covers the canvas's right.
 * @param panelWidth - Width of the right panel in pixels.
 * @returns What moves it.
 */
export function useTreeView(bounds: ViewBox, isPanelOpen: boolean, panelWidth = 360): TreeView {
  const flow = useReactFlow();
  const store = useStoreApi();
  const isReduced = useReducedMotion();
  const panelRoom = panelWidth + 32;

  const area = useCallback((): ViewBox => {
    const { width, height, domNode } = store.getState();
    const rail =
      domNode === null
        ? 0
        : Number.parseFloat(getComputedStyle(domNode).getPropertyValue('--rail-inset')) || 0;

    return {
      x: rail,
      y: TOP_ROOM,
      width: width - rail - (isPanelOpen ? panelRoom : 0),
      height: height - TOP_ROOM,
    };
  }, [store, isPanelOpen, panelRoom]);

  const goTo = useCallback(
    (x: number, y: number, zoom: number, ms: number = VIEW_MS.zoom): void => {
      void flow.setViewport({ x, y, zoom }, { duration: isReduced ? 0 : ms, ease });
    },
    [flow, isReduced],
  );

  return useMemo((): TreeView => {
    /**
     * Zooms to a level round a point of the canvas.
     *
     * @param zoom - The level.
     * @param sx - The point, across.
     * @param sy - The point, down.
     * @param ms - How long it takes.
     */
    const zoomAt = (zoom: number, sx: number, sy: number, ms: number): void => {
      const { x, y, zoom: k } = flow.getViewport();
      const next = Math.min(ZOOM.max, Math.max(ZOOM.min, zoom));
      const wx = (sx - x) / k;
      const wy = (sy - y) / k;

      goTo(sx - wx * next, sy - wy * next, next, ms);
    };

    /**
     * Zooms to a level round the free area's centre.
     *
     * @param zoom - The level.
     */
    const zoomTo = (zoom: number): void => {
      const free = area();

      zoomAt(zoom, free.x + free.width / 2, free.y + free.height / 2, VIEW_MS.zoom);
    };

    return {
      area,
      goTo,

      /**
       * The view as it starts.
       *
       * @param ms - How long it takes.
       */
      home: (ms = 0) => {
        const free = area();

        goTo(free.x + free.width / 2, free.y + 16 - bounds.y * ZOOM.home, ZOOM.home, ms);
      },
      /**
       * The whole tree in the free area.
       *
       * @param ms - How long it takes.
       */
      fit: (ms: number = VIEW_MS.zoom) => {
        const free = area();
        const zoom = Math.min(
          1,
          Math.max(
            ZOOM.min,
            Math.min(
              (free.width - FIT_PADDING * 2) / bounds.width,
              (free.height - FIT_PADDING * 2) / bounds.height,
            ),
          ),
        );

        goTo(
          free.x + (free.width - bounds.width * zoom) / 2 - bounds.x * zoom,
          free.y + (free.height - bounds.height * zoom) / 2 - bounds.y * zoom,
          zoom,
          ms,
        );
      },
      /**
       * Zooms by a factor.
       *
       * @param factor - How much.
       */
      zoomBy: (factor) => {
        zoomTo(flow.getViewport().zoom * factor);
      },
      zoomTo,
      /**
       * Brings a box into the free area.
       *
       * @param box - The box, in the tree's pixels.
       * @param options - Whether to centre it even when it is in sight.
       */
      reveal: (box, options = {}) => {
        const { x, y, zoom } = flow.getViewport();
        const free = area();
        const left = x + box.x * zoom;
        const top = y + box.y * zoom;
        const width = box.width * zoom;
        const height = box.height * zoom;

        if (
          options.isCentred !== true &&
          left >= free.x + REVEAL_MARGIN &&
          top >= free.y + REVEAL_MARGIN &&
          left + width <= free.x + free.width - REVEAL_MARGIN &&
          top + height <= free.y + free.height - REVEAL_MARGIN
        ) {
          return;
        }

        goTo(
          x + (free.x + free.width / 2 - (left + width / 2)),
          y + (free.y + free.height / 2 - (top + height / 2)),
          zoom,
          VIEW_MS.reveal,
        );
      },
    };
  }, [area, goTo, flow, bounds]);
}
