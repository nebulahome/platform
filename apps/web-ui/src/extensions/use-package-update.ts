/**
 * Updating or reinstalling a package, from its page or from the install dialog: the request, then
 * the packages read again, since what runs just changed.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { InstalledPackage } from '@nebulahome/contracts';

import { PACKAGE_QUERY_KEYS, updatePackage } from '@/extensions/api';

/**
 * Updates a package to the newest release that fits, or to the rebuild in the local folder.
 *
 * @param packageId - The package.
 * @param onUpdated - Called once the new release is in.
 * @returns The mutation, given whether the owner trusts the publisher.
 */
export function usePackageUpdate(
  packageId: string,
  onUpdated: (updated: InstalledPackage) => void,
) {
  const queryClient = useQueryClient();

  return useMutation({
    /**
     * Updates it.
     *
     * @param trustPublisher - Whether the owner said they trust the publisher (§5.12).
     * @returns It, as it now is.
     */
    mutationFn: async (trustPublisher: boolean) => updatePackage(packageId, trustPublisher),

    onSuccess: onUpdated,

    /** Reads the packages again, whichever way it went: a failed update may have rolled back. */
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: PACKAGE_QUERY_KEYS.all });
    },
  });
}
