/**
 * An image entity's picture - a robot's map, drawn by its integration - as an address an `<img>`
 * can show.
 *
 * The entity's state says only which picture it is (`revision`); the bytes come from its image
 * endpoint, fetched with the session's credentials - an `<img>` cannot send them - and handed over
 * as an object URL, let go of once a newer one replaces it. A new revision is a new query, so the
 * picture follows the entity's live state without being asked on a timer.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { apiBlob } from '@/lib/api-client';

/** The keys pictures are cached under, each keyed further by the entity. */
export const PICTURE_QUERY_KEYS = {
  /** A camera's latest still. */
  cameraStill: ['camera-still'] as const,

  /** One revision of an image entity's picture, keyed further by the revision. */
  entityImage: ['entity-image'] as const,
};

/** An image entity's picture. */
export type EntityImage = {
  /** The picture's address, or null before there is one. */
  readonly address: string | null;

  /** Whether there is no picture because it could not be fetched. */
  readonly hasFailed: boolean;
};

/**
 * Fetches one revision of an image entity's picture.
 *
 * @param entityId - The entity.
 * @param revision - Which picture; null before the entity has one.
 * @param contentType - What it is, which the request accepts.
 * @returns See {@link EntityImage}.
 */
export function useEntityImage(
  entityId: string,
  revision: string | null,
  contentType: string,
): EntityImage {
  const picture = useQuery({
    queryKey: [...PICTURE_QUERY_KEYS.entityImage, entityId, revision],
    enabled: revision !== null,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,

    /**
     * Fetches the picture.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request.
     * @returns The picture.
     */
    queryFn: async ({ signal }) =>
      apiBlob(
        `/entities/${encodeURIComponent(entityId)}/image?revision=${encodeURIComponent(revision ?? '')}`,
        { signal, accept: contentType },
      ),

    /**
     * Keeps the last picture on screen while the next one loads, so a map redrawn every few
     * seconds does not blink.
     *
     * @param previous - The picture shown before.
     * @returns It, until the next one arrives.
     */
    placeholderData: (previous) => previous,
  });
  const address = useMemo(
    () => (picture.data === undefined ? null : URL.createObjectURL(picture.data)),
    [picture.data],
  );

  useEffect(
    () => (): void => {
      if (address !== null) {
        URL.revokeObjectURL(address);
      }
    },
    [address],
  );

  return { address, hasFailed: address === null && picture.isError };
}
