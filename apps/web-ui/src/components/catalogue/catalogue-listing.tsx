/**
 * What a listing of the Community Hub says of itself, an integration's and a package's alike: who
 * publishes it, its figures, and the facts of its page.
 */
import type { ReactNode } from 'react';

import type { HubDetail, IntegrationListing, PackageListing } from '@nebulahome/contracts';
import { AppIcon } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { shortCount } from '@/lib/format-count';
import { relativeTime } from '@/lib/format-time';

/** One result of a search of the Hub, or a file of the local folder beside it. */
export type CatalogueListing = IntegrationListing | PackageListing;

/** One fact of an item's page: a label and its value, with a line under it when there is more. */
export type CatalogueFact = {
  readonly label: string;
  readonly value: ReactNode;
  readonly note?: string | undefined;
};

/**
 * Who publishes something.
 *
 * @param listing - The listing.
 * @param detail - What the Hub says beyond it, once read.
 * @returns The owner of its repository; null for a file of this machine, or when nothing says.
 */
export function publisherOf(listing: CatalogueListing, detail?: HubDetail): string | null {
  return listing.origin === 'local'
    ? null
    : (detail?.owner ?? listing.repository?.split('/')[0] ?? null);
}

/**
 * The release a listing is about: the one that would be installed, or the newest when none fits.
 *
 * @param listing - The listing.
 * @param detail - What the Hub says beyond it, once read.
 * @returns Its version, and when it was published.
 */
export function releaseOf(
  listing: CatalogueListing,
  detail?: HubDetail,
): { readonly version: string | null; readonly publishedAt: Date | null } {
  return {
    version: listing.latest?.version ?? listing.newestVersion ?? detail?.version ?? null,
    publishedAt: listing.latest?.publishedAt ?? detail?.publishedAt ?? null,
  };
}

/**
 * The facts every item's page has: its stars, its installs, its version and since when.
 *
 * @param listing - The listing.
 * @param detail - What the Hub says beyond it, once read.
 * @returns The facts, in the order they are read.
 */
export function listingFactsOf(
  listing: CatalogueListing,
  detail: HubDetail | undefined,
): CatalogueFact[] {
  const { version, publishedAt } = releaseOf(listing, detail);

  return [
    ...(listing.origin === 'hub'
      ? [
          {
            label: translate('catalogue.starsLabel', 'Stars'),
            value: (
              <>
                <AppIcon id="star" size={13} className="text-lamp" />
                {shortCount(listing.stars)}
              </>
            ),
          },
          {
            label: translate('catalogue.installsLabel', 'Installs'),
            value: shortCount(listing.downloads),
          },
        ]
      : []),
    ...(version === null
      ? []
      : [
          {
            label: translate('catalogue.version', 'Version'),
            value: <span className="font-mono text-mono-caption">{version}</span>,
            note:
              listing.installedVersion !== null && listing.installedVersion !== version
                ? translate('catalogue.versionInstalled', '{{version}} is installed', {
                    version: listing.installedVersion,
                  })
                : publishedAt === null
                  ? undefined
                  : relativeTime(publishedAt),
          },
        ]),
  ];
}
