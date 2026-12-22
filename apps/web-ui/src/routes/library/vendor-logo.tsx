/**
 * A vendor's logo, wherever one of its things is met: its card, its page, its devices, its windows.
 */
import type { IntegrationVendorView } from '@nebulahome/contracts';

import { BrandMark } from '@/components/brand-mark';

/** The colour a vendor without one of its own is drawn in: the accent. */
export const FALLBACK_COLOR = 'var(--color-primary)';

/** What the logo needs. */
type LogoProps = {
  readonly vendor: Pick<IntegrationVendorView, 'name' | 'logo' | 'color' | 'logoPadding'>;

  /** The side of the square, in pixels. */
  readonly size: number;
};

/**
 * The square that identifies a vendor at a glance: their logo, or a monogram in their colour.
 *
 * @param props - See {@link LogoProps}.
 * @returns The square.
 */
export function VendorLogo(props: LogoProps) {
  const { vendor, size } = props;

  return (
    <BrandMark
      name={vendor.name}
      size={size}
      color={vendor.color}
      logo={vendor.logo}
      padding={vendor.logoPadding}
    />
  );
}
