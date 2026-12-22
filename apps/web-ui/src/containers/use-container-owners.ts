/**
 * Whose a container is, when an integration or a package runs it: the one it carries the logo and
 * the colour of. Read from the two lists the sidebar already holds.
 */
import type { ApiPackage, ContainerSummary, IntegrationVendorView } from '@nebulahome/contracts';

import { useInstalledPackages } from '@/extensions/use-packages';
import { useInstalledVendors } from '@/extensions/use-vendors';

/** What runs a container. */
export type ContainerOwner =
  | { readonly kind: 'vendor'; readonly vendor: IntegrationVendorView }
  | { readonly kind: 'package'; readonly found: ApiPackage };

/**
 * Reads what runs the containers.
 *
 * @returns What says it of one: null for a container of the owner's or of the platform, for one
 *   since let go of, and while the lists are read or when they may not be.
 */
export function useContainerOwners(): (
  container: Pick<ContainerSummary, 'managedBy'>,
) => ContainerOwner | null {
  const { vendors } = useInstalledVendors(true);
  const { packages } = useInstalledPackages();

  return ({ managedBy }) => {
    if (managedBy === null || managedBy.isReleased) {
      return null;
    }

    if (managedBy.ownerKind === 'package') {
      const found = packages.find((each) => each.id === managedBy.vendorId);

      return found === undefined ? null : { kind: 'package', found };
    }

    const vendor = vendors.find((each) => each.id === managedBy.vendorId);

    return vendor === undefined ? null : { kind: 'vendor', vendor };
  };
}
