/**
 * What an install dialog of the Community Hub holds while it is open: what is typed, what the Hub
 * found, the item picked and what the Hub says of it beyond its row. One for integrations and
 * packages, which differ in whom they ask.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { HubDetail } from '@nebulahome/contracts';

import { useCatalogueSearch, type CatalogueSearchOptions } from '@/lib/use-catalogue-search';

import type { CatalogueListing } from './catalogue-listing';

/** What the dialog is of. */
export type CatalogueOptions<T extends CatalogueListing> = Pick<
  CatalogueSearchOptions<T>,
  'isOpen' | 'keyOf' | 'search'
> & {
  /** Where what the Hub says of one item is cached. */
  readonly detailKeyOf: (id: string) => readonly unknown[];

  /** Asks the Hub about one item. */
  readonly fetchDetail: (id: string, signal: AbortSignal) => Promise<HubDetail>;

  /** What the search starts with. */
  readonly initialSearch?: string | undefined;
};

/**
 * Searches the Hub and opens its items.
 *
 * @param options - See {@link CatalogueOptions}.
 * @returns The search, its results, and the item open.
 */
export function useCatalogue<T extends CatalogueListing>(options: CatalogueOptions<T>) {
  const { isOpen, keyOf, search: ask, detailKeyOf, fetchDetail, initialSearch = '' } = options;
  const [search, setSearch] = useState(initialSearch);
  const [picked, pick] = useState<T | null>(null);
  const results = useCatalogueSearch<T>({ text: search, isOpen, keyOf, search: ask });
  const detail = useQuery({
    queryKey: detailKeyOf(picked?.id ?? ''),
    enabled: picked !== null && picked.origin === 'hub',
    retry: false,
    staleTime: 60_000,

    /**
     * Asks the Hub what it says of the item.
     *
     * @param context - The abort signal.
     * @param context.signal - Cancels the request.
     * @returns What it says.
     */
    queryFn: async ({ signal }) => fetchDetail(picked?.id ?? '', signal),
  });

  return { search, setSearch, results, picked, pick, detail: detail.data };
}
