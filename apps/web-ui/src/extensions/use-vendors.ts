/**
 * The installed integrations, for whatever draws one of their cards: a dashboard card, the
 * dashboard editor's sizes and settings.
 *
 * The query the integrations pages read, so an install or an update reaches the cards with them.
 * Somebody whose role does not show integrations reads none, and a card says so.
 */
import { useQuery } from '@tanstack/react-query';

import type { IntegrationVendorView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';
import { fetchVendors, LIBRARY_QUERY_KEYS } from '@/library/api';

/** No integrations, the same each time, for the memos built on them. */
const NO_VENDORS: readonly IntegrationVendorView[] = [];

/** The installed integrations, as a component reads them. */
export type InstalledVendors = {
  /** The integrations; none while they are being read, unwanted, or not to be seen. */
  readonly vendors: readonly IntegrationVendorView[];

  /** Whether this person may see integrations at all. */
  readonly canRead: boolean;

  readonly isPending: boolean;
};

/**
 * Reads the installed integrations.
 *
 * @param isWanted - Whether they are needed at all: a dashboard without an integration's card
 *   does not read the catalogue, logos and all.
 * @returns Them, and whether they could be read.
 */
export function useInstalledVendors(isWanted: boolean): InstalledVendors {
  const canRead = useSession((state) => state.can('integration:read'));
  const query = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.vendors,
    enabled: canRead && isWanted,
    queryFn: signalled(fetchVendors),
  });

  return {
    vendors: query.data ?? NO_VENDORS,
    canRead,
    isPending: isWaiting(query),
  };
}
