/**
 * Lightweight SSO status and queue-count hook for the Settings navigation tree.
 *
 * Mirrors `lib/use-rail-counts.ts`: enabled only for the `owner`, cached for a minute under
 * `SETTINGS_QUERY_KEYS.sso`, and refreshed immediately when a `people` live event or SSO
 * mutation invalidates that key.
 */
import { useQuery } from '@tanstack/react-query';

import { useSession } from '@/auth/session-store';
import { signalled } from '@/lib/signalled';
import type { SettingsNavBadge } from '@/routes/settings/settings-layout';
import { fetchSsoOverview, SETTINGS_QUERY_KEYS } from '@/settings/api';

/** How long the navigation summary stays fresh before re-fetching. */
const PENDING_STALE_MS = 60_000;

/** Summary values derived from `GET /sso` for the Settings chrome. */
export type PendingCountSummary = {
  /** Total pending approvals plus conflicts awaiting owner triage. */
  readonly pendingCount: number;

  /** Conflicting identities awaiting explicit link or account creation. */
  readonly conflictCount: number;

  /** Previously linked identities waiting to be relinked after a provider switch. */
  readonly relinkCount: number;

  /** True when an enabled SSO provider is currently unreachable. */
  readonly isUnreachable: boolean;

  /** Pre-built badge map consumable directly by {@link SettingsLayout}. */
  readonly badges: Readonly<Record<string, SettingsNavBadge>>;
};

/**
 * Reads SSO overview counts for the Settings tree when the signed-in person is the owner.
 *
 * @returns See {@link PendingCountSummary}.
 */
export function usePendingCount(): PendingCountSummary {
  const isOwner = useSession((state) => state.user?.role === 'owner');
  const query = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    enabled: isOwner,
    staleTime: PENDING_STALE_MS,
    queryFn: signalled(fetchSsoOverview),
  });

  if (!isOwner || query.data === undefined) {
    return {
      pendingCount: 0,
      conflictCount: 0,
      relinkCount: 0,
      isUnreachable: false,
      badges: {},
    };
  }

  const { counts, provider } = query.data;
  const pendingCount = counts.pending + counts.conflicts;
  const conflictCount = counts.conflicts;
  const relinkCount = counts.relink;
  const isUnreachable = provider?.isEnabled === true && !provider.health.isReachable;
  const badges: Record<string, SettingsNavBadge> = {};

  if (pendingCount > 0) {
    badges['/settings/people/users'] = {
      count: pendingCount,
      tone: conflictCount > 0 ? 'warning' : 'accent',
    };
  }

  if (isUnreachable) {
    badges['/settings/people/sso'] = {
      isDot: true,
      tone: 'danger',
    };
  }

  return {
    pendingCount,
    conflictCount,
    relinkCount,
    isUnreachable,
    badges,
  };
}
