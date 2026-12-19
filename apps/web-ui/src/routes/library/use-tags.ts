/**
 * The tags, read once and shared by every field and page that shows them.
 *
 * Three places show tags - the device dialog, the entity dialog and the tags page - and each
 * of them can make one. One hook, so the read is cached under one key and a tag made in a
 * dialog is on the page behind it without a reload.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { TagCreate, TagView } from '@nebulahome/contracts';

import { signalled } from '@/lib/signalled';
import { createTag, fetchTags, LIBRARY_QUERY_KEYS } from '@/library/api';

/** What a consumer gets. */
export type Tags = {
  /** Every tag, alphabetically; empty until read. */
  readonly tags: readonly TagView[];

  /** Whether the first read is still in flight. */
  readonly isPending: boolean;

  /** Why the tags could not be read, when they could not. */
  readonly error: unknown;

  /**
   * Makes a tag.
   *
   * @param request - Its name, colour and perhaps icon.
   * @returns The tag, once the server has it and every list has read it.
   */
  readonly create: (request: TagCreate) => Promise<TagView>;
};

/**
 * Reads the tags, and makes one on request.
 *
 * @returns See {@link Tags}.
 */
export function useTags(): Tags {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.tags,
    queryFn: signalled(fetchTags),
    staleTime: 30_000,
  });

  const creation = useMutation({
    /**
     * Makes a tag.
     *
     * @param request - Its name, colour and perhaps icon.
     * @returns The tag.
     */
    mutationFn: async (request: TagCreate) => createTag(request),

    /** Reads the tags again, so every list that shows them has the new one. */
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.tags });
    },
  });

  return {
    tags: query.data ?? [],
    isPending: query.isPending,
    error: query.error,

    /**
     * Makes a tag.
     *
     * @param request - Its name, colour and perhaps icon.
     * @returns The tag, once every list has read it.
     */
    create: async (request) => creation.mutateAsync(request),
  };
}
