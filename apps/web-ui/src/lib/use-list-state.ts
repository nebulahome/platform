/**
 * A list's search and filters, kept in the address.
 *
 * They used to live in the page's state, so opening an alias to change it and coming back lost
 * the search that found it, and a narrowed list could not be linked to. In the query string they
 * survive both: the back button returns to the list as it was left, and a link carries it.
 *
 * Each page describes its own filter with a {@link ListCodec}: how to read it from the query and
 * how to write it back, leaving out whatever is at its default so a list opened plain has a
 * plain address. Changes replace the entry rather than pushing one - typing a search is not
 * something the back button should step through a letter at a time.
 *
 * A list opened plain - from the menu, after a trip elsewhere - comes back as it was last left:
 * each list's filter is also kept in memory, by its path, and put back in the address. In memory
 * alone, never the browser's storage or a cookie, so a reload starts every list plain, and a
 * sign-out forgets them for whoever signs in next.
 */
import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router';

/** Where a paged list keeps its page: dropped whenever the filter changes. */
export const PAGE_PARAM = 'page';

/** How one page's filter lives in the address. */
export type ListCodec<TFilter> = {
  /**
   * Reads the filter from the query.
   *
   * @param params - The query as it stands.
   * @returns The filter, with defaults for what is absent or does not read.
   */
  readonly read: (params: URLSearchParams) => TFilter;

  /**
   * The filter as query entries, leaving out what is at its default.
   *
   * @param filter - The filter.
   * @returns The entries, by key.
   */
  readonly write: (filter: TFilter) => Readonly<Record<string, string>>;

  /** Every key the filter owns, so writing one filter clears what an older one left. */
  readonly keys: readonly string[];

  /** Those a list is not left with: what a link came for once, such as the lines of one request. */
  readonly momentary?: readonly string[];
};

/** The query each list was last left with, by its path and the keys its filter owns. */
const leftWith = new Map<string, string>();

/**
 * Forgets how every list was left: on sign-out.
 */
export function forgetListStates(): void {
  leftWith.clear();
}

/**
 * What of a query a list is left with.
 *
 * @param codec - How the page's filter lives in the query.
 * @param entries - The query's entries.
 * @returns The query to come back to.
 */
function habitOf(
  codec: Pick<ListCodec<unknown>, 'keys' | 'momentary'>,
  entries: readonly (readonly [string, string])[],
): string {
  return new URLSearchParams(
    entries
      .filter(([key]) => codec.keys.includes(key) && codec.momentary?.includes(key) !== true)
      .map(([key, value]) => [key, value]),
  ).toString();
}

/**
 * Reads and writes a list's filter through the address.
 *
 * @param codec - How the page's filter lives in the query.
 * @returns The filter, and the function that replaces it.
 */
export function useListState<TFilter>(
  codec: ListCodec<TFilter>,
): readonly [TFilter, (next: TFilter) => void] {
  const [params, setParams] = useSearchParams();
  const memoryKey = `${useLocation().pathname}?${codec.keys.join(',')}`;
  const isInAddress = codec.keys.some((key) => params.has(key));
  const left = leftWith.get(memoryKey);

  useEffect(() => {
    if (isInAddress) {
      // A link's filter is the one the list is left with.
      leftWith.set(memoryKey, habitOf(codec, [...params]));
    } else if (left !== undefined && left !== '') {
      setParams(
        (current) => {
          const updated = new URLSearchParams(current);

          for (const [key, value] of new URLSearchParams(left)) {
            updated.set(key, value);
          }

          return updated;
        },
        { replace: true },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as the list opens, or its address moves
  }, [memoryKey, isInAddress ? params.toString() : null]);

  /**
   * Replaces the filter in the address.
   *
   * @param next - The filter as it should stand.
   */
  const set = (next: TFilter): void => {
    leftWith.set(memoryKey, habitOf(codec, Object.entries(codec.write(next))));
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);

        for (const key of codec.keys) {
          updated.delete(key);
        }

        // A list narrowed another way starts again from its first page.
        updated.delete(PAGE_PARAM);

        for (const [key, value] of Object.entries(codec.write(next))) {
          updated.set(key, value);
        }

        return updated;
      },
      { replace: true },
    );
  };

  // Until the address has it back, the filter left is read from memory: no plain list flashes.
  return [codec.read(isInAddress || left === undefined ? params : new URLSearchParams(left)), set];
}

/**
 * Reads one of a fixed set of values from the query.
 *
 * @param params - The query.
 * @param key - The entry.
 * @param choices - The values it may hold.
 * @param fallback - What an absent or unknown value reads as.
 * @returns The value.
 */
export function readChoice<TValue extends string>(
  params: URLSearchParams,
  key: string,
  choices: readonly TValue[],
  fallback: TValue,
): TValue {
  const value = params.get(key);

  return choices.find((choice) => choice === value) ?? fallback;
}

/**
 * Query entries for the values that differ from their defaults.
 *
 * @param entries - Each key with its value and its default.
 * @returns The entries whose value is not the default.
 */
export function nonDefault(
  entries: Readonly<Record<string, readonly [value: string, fallback: string]>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entries).flatMap(([key, [value, fallback]]) =>
      value === fallback ? [] : [[key, value]],
    ),
  );
}
