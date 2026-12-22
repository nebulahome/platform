/**
 * One package in the grid, the way an integration is one in its own: who it is, where it stands,
 * and what it adds to the house.
 *
 * The same tile as a vendor's, so the two sections read alike. What is a package's own is the
 * state - a package is a process, and whether it runs is the first thing to know - and the strip: a
 * page, cards for the dashboards, devices. Only what it has, and nothing of what it might have.
 */
import { useTranslation } from 'react-i18next';

import type { ApiPackage, PackageCategory, PackageState } from '@nebulahome/contracts';
import { AppIcon, TileChip, TileFact, type PillTone, type UiIconId } from '@nebulahome/ui';

import { BrandMark } from '@/components/brand-mark';
import { BrandTile } from '@/components/brand-tile';
import { packageLogoUrl } from '@/extensions/api';
import { defineMessage, type Message, text } from '@/i18n/messages';

/** What each state reads as, and its colour. */
export const PACKAGE_STATE_OF: Readonly<
  Record<PackageState, { readonly label: Message; readonly tone: PillTone }>
> = {
  installed: {
    label: defineMessage('packages.packageTile.installed', 'Installed'),
    tone: 'neutral',
  },
  starting: { label: defineMessage('packages.packageTile.starting', 'Starting'), tone: 'accent' },
  running: { label: defineMessage('packages.packageTile.running', 'Running'), tone: 'success' },
  stopped: { label: defineMessage('packages.packageTile.stopped', 'Stopped'), tone: 'neutral' },
  failed: { label: defineMessage('packages.packageTile.failed', 'Failed'), tone: 'danger' },
  disabled: { label: defineMessage('packages.packageTile.disabled', 'Disabled'), tone: 'neutral' },
  'waiting-dependency': {
    label: defineMessage('packages.packageTile.waiting', 'Waiting'),
    tone: 'warning',
  },
};

/** What each category reads as. */
export const PACKAGE_CATEGORY_LABELS: Readonly<Record<PackageCategory, Message>> = {
  protocol: defineMessage('packages.category.protocol', 'Protocol'),
  media: defineMessage('packages.category.media', 'Media'),
  security: defineMessage('packages.category.security', 'Security'),
  energy: defineMessage('packages.category.energy', 'Energy'),
  climate: defineMessage('packages.category.climate', 'Climate'),
  visualisation: defineMessage('packages.category.visualisation', 'Visualisation'),
  automation: defineMessage('packages.category.automation', 'Automation'),
  other: defineMessage('packages.category.other', 'Other'),
};

/**
 * The square that names a package: its logo, or a monogram in its colour.
 *
 * @param props - The package, and the side of the square.
 * @param props.found - The package.
 * @param props.size - The side, in pixels.
 * @returns The square.
 */
export function PackageLogo(props: {
  readonly found: Pick<ApiPackage, 'id' | 'name' | 'color' | 'hasLogo'>;
  readonly size: number;
}) {
  const { found, size } = props;

  return (
    <BrandMark name={found.name} size={size} color={found.color} logo={packageLogoUrl(found)} />
  );
}

/** What the tile needs. */
export type PackageTileProps = {
  readonly found: ApiPackage;

  /** The newer release the index offers, when it does. */
  readonly update?: string | undefined;
};

/**
 * Renders one package's tile. The whole tile is the link to the package's page.
 *
 * @param props - See {@link PackageTileProps}.
 * @returns The tile.
 */
export function PackageTile(props: PackageTileProps) {
  const { t } = useTranslation();

  const { found, update } = props;
  const state = PACKAGE_STATE_OF[found.state];
  const cards = found.ui?.cards.length ?? 0;
  const adds: readonly {
    readonly icon: UiIconId;
    readonly title: string;
    readonly count: number;
  }[] = [
    {
      icon: 'app-window',
      title: t('packages.packageTile.aPage', 'A page of its own'),
      count: found.ui?.page === true ? 1 : 0,
    },
    {
      icon: 'layout-grid',
      title: t('packages.packageTile.cards', {
        count: cards,
        defaultValue_one: '{{count}} card for the dashboards',
        defaultValue_other: '{{count}} cards for the dashboards',
      }),
      count: cards,
    },
    {
      icon: 'cpu',
      title: t('packages.packageTile.devices', {
        count: found.deviceCount,
        defaultValue_one: '{{count}} device',
        defaultValue_other: '{{count}} devices',
      }),
      count: found.deviceCount,
    },
  ];

  return (
    <BrandTile
      name={found.name}
      to={`/packages/${encodeURIComponent(found.id)}`}
      mark={<PackageLogo found={found} size={40} />}
      tint={found.color}
      standing={{
        tone: state.tone,
        label: text(state.label),
        isBusy: found.state === 'starting',
        detail: text(PACKAGE_CATEGORY_LABELS[found.category]),
      }}
      phoneKeeps="label"
      facts={
        update === undefined ? undefined : (
          <TileFact
            icon="circle-arrow-up"
            tone="primary"
            title={t('packages.packageTile.versionUpdateIsOut', 'Version {{update}} is out', {
              update,
            })}
          />
        )
      }
      strip={adds
        .filter((add) => add.count > 0)
        .map((add) => (
          <TileChip key={add.icon} icon={<AppIcon id={add.icon} size={15} />} title={add.title}>
            {add.count > 1 ? add.count : undefined}
          </TileChip>
        ))}
      isIdle={found.state !== 'running'}
    />
  );
}
