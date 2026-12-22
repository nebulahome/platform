/**
 * A listing's logo in an install dialog: the Community Hub's, relayed by the API, or a monogram in
 * its colour.
 */
import { BrandMark } from '@/components/brand-mark';
import { catalogueLogoUrl } from '@/extensions/api';

/** What the logo needs. */
export type ListingLogoProps = {
  readonly listing: {
    readonly name: string;

    /** `#rrggbb`, the monogram's colour; null for the accent. */
    readonly color: string | null;

    /** The logo's SHA-256 at the Hub; null when it has none. */
    readonly logo: string | null;
  };

  /** The side of the square, in pixels. */
  readonly size: number;
};

/**
 * Renders a listing's logo.
 *
 * @param props - See {@link ListingLogoProps}.
 * @returns The logo.
 */
export function ListingLogo(props: ListingLogoProps) {
  const { listing, size } = props;

  return (
    <BrandMark
      name={listing.name}
      size={size}
      color={listing.color}
      logo={catalogueLogoUrl(listing.logo)}
    />
  );
}
