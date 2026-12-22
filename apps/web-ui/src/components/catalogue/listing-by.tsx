/**
 * Whose something in the Community Hub is: that the Hub's team publishes it, or that it is a file of
 * this machine, and who published it.
 */
import { useTranslation } from 'react-i18next';

import type { HubDetail } from '@nebulahome/contracts';
import { AppIcon } from '@nebulahome/ui';

import { publisherOf, type CatalogueListing } from './catalogue-listing';

/** What the line needs. */
export type ListingByProps = {
  readonly listing: CatalogueListing;

  /** What the Hub says of it beyond its row, once read. */
  readonly detail: HubDetail | undefined;
};

/**
 * Renders the line.
 *
 * @param props - See {@link ListingByProps}.
 * @returns The line's parts.
 */
export function ListingBy(props: ListingByProps) {
  const { t } = useTranslation();
  const { listing, detail } = props;
  const publisher = publisherOf(listing, detail);

  if (listing.origin === 'local') {
    return (
      <>
        <span className="inline-flex items-center gap-1 font-medium text-warning">
          <AppIcon id="hard-drive" size={14} />
          {t('catalogue.localFile', 'Local file')}
        </span>
        <span>{t('catalogue.fromThisMachine', 'from this machine')}</span>
      </>
    );
  }

  return (
    <>
      {listing.isOfficial ? (
        <span className="inline-flex items-center gap-1 font-medium text-primary">
          <AppIcon id="badge-check" size={15} />
          {t('catalogue.official', 'Official')}
        </span>
      ) : null}
      {publisher === null ? null : (
        <span>{t('catalogue.byOwner', 'by {{owner}}', { owner: publisher })}</span>
      )}
    </>
  );
}
