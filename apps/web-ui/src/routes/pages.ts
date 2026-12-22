/**
 * Which pages an address opens, asked before it is opened: their code can then be here first.
 *
 * Answered from the routes the app draws, as the router ranks them, so there is no second list of
 * addresses to keep in step.
 */
import { isValidElement, type ReactNode } from 'react';
import { createRoutesFromElements, matchRoutes, type RouteObject } from 'react-router';

import { useSession } from '@/auth/session-store';
import type { Loadable } from '@/lib/loadable';
import { preloadEntityDialog } from '@/routes/library/entity/entity-dialog-host';
import { ENTITY_PARAM } from '@/routes/library/entity/entity-path';

/** The app's routes as they are drawn, and as the router reads them once somebody has asked. */
let drawn: ReactNode = null;
let routes: RouteObject[] | null = null;

/**
 * Takes note of the app's routes.
 *
 * @param elements - The `Route` elements.
 */
export function knowPages(elements: ReactNode): void {
  drawn = elements;
  routes = null;
}

/**
 * Finds the pages read apart in what a route draws, through what guards them.
 *
 * @param node - What is drawn.
 * @returns The pages, but not those behind a permission the person does not have.
 */
function pagesIn(node: ReactNode): readonly Loadable<object>[] {
  if (Array.isArray(node)) {
    return node.flatMap((each: ReactNode) => pagesIn(each));
  }

  if (!isValidElement<{ readonly children?: ReactNode; readonly permission?: string }>(node)) {
    return [];
  }

  const { children, permission } = node.props;

  if (permission !== undefined && !useSession.getState().can(permission)) {
    return [];
  }

  return [
    ...(typeof node.type !== 'string' && 'preload' in node.type
      ? [node.type as unknown as Loadable<object>]
      : []),
    ...pagesIn(children),
  ];
}

/**
 * Reads the code of what an address opens: its page, the frame around it, the entity's dialog.
 *
 * @param place - The address: `/devices/abc`, `/devices?entity=light.lamp`.
 * @returns Once it is here, or could not be had.
 */
export async function preloadPlace(place: string): Promise<void> {
  const { pathname, searchParams } = new URL(place, window.location.origin);

  routes ??= createRoutesFromElements(drawn);

  await Promise.all([
    ...(matchRoutes(routes, pathname) ?? [])
      .flatMap(({ route }) => pagesIn(route.element))
      .map(async (page) => page.preload()),
    ...(searchParams.has(ENTITY_PARAM) ? [preloadEntityDialog()] : []),
  ]);
}
