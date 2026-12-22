/**
 * What an install dialog's search found, in the order it is of use: the files being tried on this
 * machine, what there is to install, and - small, at the foot - what the house has already. One
 * list for integrations and packages.
 *
 * The Hub out of reach is said above the files of this machine, which are listed still, or in the
 * list's place when there are none (`source-notice.tsx`).
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, FormMessage, GroupLabel, NoMatches } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { relativeTime } from '@/lib/format-time';
import { isHubSearched, type useCatalogueSearch } from '@/lib/use-catalogue-search';

import { publisherOf, releaseOf, type CatalogueListing } from './catalogue-listing';
import { CatalogueRow, Installs, Stars } from './catalogue-row';
import { ListingLogo } from './listing-logo';
import { SourceNotice } from './source-notice';

/** What a group of results needs. */
type GroupProps = {
  readonly label: string;

  /** At the end of the heading: how many, or what they are. */
  readonly aside: ReactNode;
  readonly children: ReactNode;
};

/**
 * Some of the results, under a heading that names them.
 *
 * @param props - See {@link GroupProps}.
 * @returns The group.
 */
export function CatalogueGroup(props: GroupProps) {
  const { label, aside, children } = props;

  return (
    <section aria-label={label}>
      <GroupLabel
        as="h3"
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-1 pb-2.5"
      >
        <span>{label}</span>
        <span className="font-sans text-caption tracking-normal normal-case tabular">{aside}</span>
      </GroupLabel>
      {children}
    </section>
  );
}

/** The frame of the full rows of a group. */
export const CATALOGUE_ROWS = 'overflow-hidden rounded-card border border-border';

/**
 * That a listing is a file of this machine, not a release.
 *
 * @returns The badge.
 */
function LocalBadge() {
  const { t } = useTranslation();

  return (
    <span className="shrink-0 rounded-chip border border-warning-line px-1.5 font-mono text-label text-warning uppercase">
      {t('catalogue.localFile', 'Local file')}
    </span>
  );
}

/**
 * What the Hub says of a listing, in a line.
 *
 * @param props - The listing.
 * @param props.listing - It.
 * @returns The facts.
 */
function Facts(props: { readonly listing: CatalogueListing }) {
  const { t } = useTranslation();
  const { listing } = props;
  const isLocal = listing.origin === 'local';
  const publisher = publisherOf(listing);
  const { version, publishedAt } = releaseOf(listing);

  return (
    <>
      {isLocal ? null : (
        <>
          <Stars count={listing.stars} />
          <Installs count={listing.downloads} />
        </>
      )}
      {version === null ? null : <span className="font-mono tabular">{version}</span>}
      {publishedAt === null ? null : <span>{relativeTime(publishedAt)}</span>}
      {isLocal ? (
        <span>{t('catalogue.beingTried', 'being tried on this machine')}</span>
      ) : publisher === null ? null : (
        <span>{t('catalogue.byOwner', 'by {{owner}}', { owner: publisher })}</span>
      )}
      {'internetRequired' in listing && listing.internetRequired === true ? (
        <span className="flex items-center gap-1 text-warning">
          <AppIcon id="globe" size={13} />
          {t('library.vendorCard.needsTheInternet', 'Needs the internet')}
        </span>
      ) : null}
      {'isBuiltIn' in listing && listing.isBuiltIn ? (
        <span>{t('library.vendor.inDevelopment', 'In development')}</span>
      ) : null}
    </>
  );
}

/**
 * How something the house has already stands: current, or with something newer.
 *
 * @param props - The listing.
 * @param props.listing - It.
 * @returns The words at the end of its row.
 */
function InstalledTrail(props: { readonly listing: CatalogueListing }) {
  const { t } = useTranslation();
  const { hasUpdate, hasNewBuild } = props.listing;

  return hasUpdate || hasNewBuild ? (
    <span className="flex shrink-0 items-center gap-1.5 text-caption font-medium text-primary">
      <AppIcon id="circle-arrow-up" size={14} />
      {hasUpdate ? t('catalogue.updateOut', 'Update out') : t('catalogue.newBuild', 'New build')}
    </span>
  ) : (
    <span
      role="img"
      aria-label={t('catalogue.installed', 'Installed')}
      title={t('catalogue.installed', 'Installed')}
      className="flex shrink-0 text-success"
    >
      <AppIcon id="check" size={15} />
    </span>
  );
}

/** What the list needs. */
export type CatalogueResultsProps<T extends CatalogueListing> = {
  readonly results: ReturnType<typeof useCatalogueSearch<T>>;

  /** What the files of this machine are under: "In the integrations folder". */
  readonly folderLabel: string;

  /** What is said when there is nothing at all to offer. */
  readonly emptyMessage: string;

  /** Clears the search. */
  readonly onClear: () => void;

  /** Opens an item's page. */
  readonly onPick: (listing: T) => void;
};

/**
 * Renders what was found.
 *
 * @param props - See {@link CatalogueResultsProps}.
 * @returns The results.
 */
export function CatalogueResults<T extends CatalogueListing>(props: CatalogueResultsProps<T>) {
  const { t } = useTranslation();
  const { results, folderLabel, emptyMessage, onClear, onPick } = props;
  const { items, query, hubNotice, error, isPending } = results;
  const official = t('catalogue.official', 'Official');
  // One that is installed is the house's already, wherever its next build comes from.
  const owned = items.filter((listing) => listing.installedVersion !== null);
  const local = items.filter((l) => l.installedVersion === null && l.origin === 'local');
  const fresh = items.filter((l) => l.installedVersion === null && l.origin === 'hub');

  /**
   * A full row for each of some listings.
   *
   * @param listings - The listings.
   * @returns The rows, in their frame.
   */
  const rowsOf = (listings: readonly T[]): ReactNode => (
    <ul className={CATALOGUE_ROWS}>
      {listings.map((listing) => (
        <CatalogueRow
          key={`${listing.origin}:${listing.id}`}
          logo={<ListingLogo listing={listing} size={48} />}
          name={listing.name}
          tint={listing.color}
          officialLabel={listing.isOfficial ? official : undefined}
          badge={listing.origin === 'local' ? <LocalBadge /> : undefined}
          description={listing.description}
          facts={<Facts listing={listing} />}
          onOpen={() => {
            onPick(listing);
          }}
        />
      ))}
    </ul>
  );

  return (
    <div aria-busy={results.isFetching} className="flex grow flex-col gap-7">
      {error === null ? null : <FormMessage>{toMessage(error)}</FormMessage>}

      {/* Nebula Home itself not answering says nothing of the Hub. */}
      {hubNotice === null || error !== null ? null : (
        <SourceNotice
          source="community-hub"
          notice={hubNotice}
          isOverList={items.length > 0}
          isAsking={results.isFetching}
          onRetry={results.retry}
        />
      )}

      {isPending && error === null ? (
        <p role="status" className="py-16 text-center text-ui text-foreground-subtle">
          {t('catalogue.askingTheHub', 'Asking the Hub…')}
        </p>
      ) : null}

      {!isPending && items.length === 0 && error === null && isHubSearched(hubNotice) ? (
        <NoMatches
          isInPanel
          query={query}
          {...(query === ''
            ? { message: emptyMessage }
            : {
                onClear,
                clearLabel: t('library.searchField.clearTheSearch', 'Clear the search'),
              })}
        />
      ) : null}

      {local.length === 0 ? null : (
        <CatalogueGroup
          label={folderLabel}
          aside={t('catalogue.notReleasedYet', 'not released yet')}
        >
          {rowsOf(local)}
        </CatalogueGroup>
      )}

      {fresh.length === 0 ? null : (
        <CatalogueGroup
          label={t('catalogue.toInstall', 'To install')}
          aside={`${String(fresh.length)}${results.hasMore ? '+' : ''}`}
        >
          {rowsOf(fresh)}
        </CatalogueGroup>
      )}

      {owned.length === 0 ? null : (
        <CatalogueGroup
          label={t('catalogue.alreadyInTheHouse', 'Already in the house')}
          aside={owned.length}
        >
          <ul className="grid gap-2 sm:grid-cols-2">
            {owned.map((listing) => (
              <CatalogueRow
                key={`${listing.origin}:${listing.id}`}
                size="compact"
                logo={<ListingLogo listing={listing} size={34} />}
                name={listing.name}
                tint={listing.color}
                facts={<span className="font-mono tabular">{listing.installedVersion}</span>}
                trail={<InstalledTrail listing={listing} />}
                onOpen={() => {
                  onPick(listing);
                }}
              />
            ))}
          </ul>
        </CatalogueGroup>
      )}

      {results.hasMore ? (
        <Button
          variant="ghost"
          className="self-center"
          isBusy={results.isLoadingMore}
          onClick={results.loadMore}
        >
          {t('catalogue.showMore', 'Show more')}
        </Button>
      ) : null}
    </div>
  );
}
