/**
 * The integrations: the vendors the house talks to, and what each one has brought in.
 *
 * Its own section, apart from the packages. A package is a process the platform supervises; an
 * integration is a connector to a company - Shelly, Bambu Lab - and the person on this page is
 * thinking in those terms, not in processes. So no Running pill: a connector is always on, and
 * the only things worth a mark are which wire it speaks over and whether it needs the internet.
 *
 * One card per vendor the hub has loaded, in a grid, narrowed from the header. Opening a card
 * gives the vendor its own page: who it is, what it needs, every device added under it, and the
 * devices of theirs the hub found on the network and nobody has added. A card says how many were
 * found, so the page worth opening is visible from here. What a vendor is still missing - its
 * account, its settings, its first device - is given from its card, in a dialog over this page.
 * Looking for a vendor's devices now, rather than at the hub's next pass, is on that vendor's page.
 *
 * **Install** opens the Community Hub's integrations - and the local integrations folder's - for
 * whoever may install them (`integration:install`), and sends the owner to the vendor's page once
 * the hub runs it, which is where its devices are added.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { DeviceView } from '@nebulahome/contracts';
import {
  AddTile,
  AppIcon,
  Button,
  EmptyState,
  GROUP_TILE_GRID,
  NoMatches,
  type UiIconId,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { DOCS_LINKS } from '@/lib/docs-links';
import { signalled } from '@/lib/signalled';
import { useAddressOnce } from '@/lib/use-address-once';
import { useListState } from '@/lib/use-list-state';
import { usePulse } from '@/lib/use-pulse';
import { fetchDevices, fetchDiscovered, fetchVendors, LIBRARY_QUERY_KEYS } from '@/library/api';
import {
  countStatuses,
  isNarrowing,
  matchesVendorFilter,
  OPEN_VENDOR_FILTER,
  sortVendors,
  VENDOR_FILTER_CODEC,
  WIRES,
  wiresOf,
} from '@/library/vendor-filters';
import { nextStepOf, type VendorStep } from '@/library/vendor-status';
import { useDevicesByOwner } from '@/routes/library/device-members';
import { InstallIntegrationsDialog } from '@/routes/library/install-integrations-dialog';
import { IntegrationFilter } from '@/routes/library/integration-filter';
import { LibraryPage } from '@/routes/library/library-page';
import { VendorCard } from '@/routes/library/vendor-card';
import { VendorStepDialog } from '@/routes/library/vendor-step-dialog';
import { SearchWithInstall } from '@/routes/packages/catalogue-tools';

/** What there is to add, drawn in the last tile's empty slots: the kinds of thing, not brands. */
const BROWSE_GLYPHS: readonly UiIconId[] = ['lightbulb', 'plug', 'thermometer', 'speaker', 'cctv'];

/** No devices, the same each time. */
const NO_DEVICES: readonly DeviceView[] = [];

/** A step open over the page: of which vendor, and how many devices it had before. */
type OpenStep = {
  readonly vendorId: string;
  readonly step: VendorStep;
  readonly deviceCount: number;
};

/**
 * Renders the integrations page.
 *
 * @returns The page.
 */
export function IntegrationsPage() {
  const { t } = useTranslation();

  const can = useSession((state) => state.can);
  const canInstall = can('integration:install');
  const canSeeDevices = can('device:read');
  const rights = { canConfigure: can('integration:configure'), canWrite: can('device:write') };
  const navigate = useNavigate();
  const [isInstalling, setInstalling] = useState(false);
  const [hubSearch, setHubSearch] = useState('');
  const [filter, setFilter] = useListState(VENDOR_FILTER_CODEC);
  const [opened, setOpened] = useState<OpenStep | null>(null);
  const [pulsed, pulse] = usePulse();

  // The command palette's "Search the Hub" (`?hub=<words>`): the install dialog, searching them.
  useAddressOnce('hub', true, (value) => {
    if (canInstall) {
      setHubSearch(value);
      setInstalling(true);
    }
  });

  const vendors = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.vendors,
    queryFn: signalled(fetchVendors),
  });

  const discovered = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.discovered,
    enabled: canSeeDevices,
    queryFn: signalled(fetchDiscovered),
  });

  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    enabled: canSeeDevices,
    queryFn: signalled(fetchDevices),
  });
  const { devicesBy, icons } = useDevicesByOwner(devices.data, (device) => device.vendorId);

  // The platform's own Matter vendor is the Brokers page's, not an integration anybody installed.
  // The devices are read again as soon as one is added, the vendors' counts of them a while later.
  const all = (vendors.data ?? [])
    .filter((vendor) => vendor.origin !== 'platform')
    .map((vendor) =>
      devices.data === undefined
        ? vendor
        : { ...vendor, deviceCount: devicesBy.get(vendor.id)?.length ?? 0 },
    );

  // What the hub found and nobody has added yet, nor said they do not want.
  const foundBy = new Map<string, number>();

  for (const device of discovered.data ?? []) {
    if (!device.isDismissed && all.some((vendor) => vendor.id === device.vendorId)) {
      foundBy.set(device.vendorId, (foundBy.get(device.vendorId) ?? 0) + 1);
    }
  }

  const shown = sortVendors(
    all.filter((vendor) => matchesVendorFilter(vendor, filter, foundBy.get(vendor.id) ?? 0)),
    filter.sort,
  );
  const wires = WIRES.filter((wire) => all.some((vendor) => wiresOf(vendor).includes(wire)));

  const found = [...foundBy.values()].reduce((sum, count) => sum + count, 0);
  const stepping = all.find((vendor) => vendor.id === opened?.vendorId);

  /** Opens the install dialog. */
  const openInstall = (): void => {
    setInstalling(true);
  };

  /** Shuts the step's dialog; a vendor that gained devices from it rings. */
  const closeStep = (): void => {
    if (opened !== null && stepping !== undefined && stepping.deviceCount > opened.deviceCount) {
      pulse(stepping.id);
    }

    setOpened(null);
  };

  const installButton = canInstall ? (
    <Button onClick={openInstall}>
      <AppIcon id="plus" size={15} />
      {t('library.integrations.install', 'Install')}
    </Button>
  ) : undefined;

  return (
    <>
      <LibraryPage
        title={t('library.integrations.integrations', 'Integrations')}
        counted={(count) =>
          t('library.integrations.count', {
            count,
            defaultValue_one: '{{count}} integration',
            defaultValue_other: '{{count}} integrations',
          })
        }
        count={vendors.isPending ? undefined : all.length}
        shownCount={shown.length}
        summary={[
          found === 0
            ? null
            : t('library.integrations.foundFoundOnThe', '{{found}} found on the network', {
                found: String(found),
              }),
        ]}
        tools={
          <>
            <IntegrationFilter
              filter={filter}
              wires={wires}
              counts={countStatuses(all)}
              onChange={setFilter}
            />
            <SearchWithInstall
              placeholder={t('library.integrations.searchIntegrations', 'Search integrations…')}
              value={filter.search}
              install={
                canInstall ? (
                  <Button size="compact" className="shrink-0" onClick={openInstall}>
                    <AppIcon id="plus" size={14} />
                    {/* A phone keeps the room for the search it sits in: the plus alone, named to a reader. */}
                    <span className="max-sm:sr-only">
                      {t('library.integrations.install', 'Install')}
                    </span>
                  </Button>
                ) : undefined
              }
              onChange={(search) => {
                setFilter({ ...filter, search });
              }}
            />
          </>
        }
        isPending={vendors.isPending}
        error={vendors.error}
        isEmpty={all.length === 0}
        empty={
          <EmptyState
            icon={<AppIcon id="library" size={32} />}
            title={t(
              'library.integrations.installYourFirstIntegration',
              'Install your first integration',
            )}
            description={t(
              'library.integrations.integrationTeachesTheHub',
              'An integration teaches the hub a brand such as Shelly, Govee or Sonoff, so it can find those devices on the network and talk to them. You can install one from the Community Hub or from the local folder.',
            )}
            action={installButton}
            learnMoreHref={DOCS_LINKS.integrations}
          />
        }
      >
        {shown.length === 0 && isNarrowing(filter) ? (
          <NoMatches
            query={filter.search}
            onClear={() => {
              setFilter(OPEN_VENDOR_FILTER);
            }}
          />
        ) : (
          <ul className={GROUP_TILE_GRID}>
            {shown.map((vendor) => (
              <VendorCard
                key={vendor.id}
                vendor={vendor}
                devices={devicesBy.get(vendor.id) ?? NO_DEVICES}
                icons={icons}
                foundCount={foundBy.get(vendor.id) ?? 0}
                step={nextStepOf(vendor, rights)}
                onStep={(step) => {
                  setOpened({ vendorId: vendor.id, step, deviceCount: vendor.deviceCount });
                }}
                isHighlighted={pulsed === vendor.id}
              />
            ))}
            {canInstall ? (
              <li className="grid min-w-0 list-none">
                <AddTile
                  label={t('library.integrations.browse', 'Browse the integrations')}
                  note={t(
                    'library.integrations.brandsProtocolsAndServices',
                    'Brands, protocols and services',
                  )}
                  slots={BROWSE_GLYPHS.map((glyph) => (
                    <AppIcon key={glyph} id={glyph} size={15} />
                  ))}
                  onPress={openInstall}
                />
              </li>
            ) : null}
          </ul>
        )}
      </LibraryPage>

      {opened === null || stepping === undefined ? null : (
        <VendorStepDialog vendor={stepping} step={opened.step} onClose={closeStep} />
      )}

      <InstallIntegrationsDialog
        key={hubSearch}
        isOpen={isInstalling}
        initialSearch={hubSearch}
        onClose={() => {
          setInstalling(false);
        }}
        onInstalled={(reply) => {
          setInstalling(false);
          void navigate(`/integrations/${reply.vendorId}`);
        }}
        onOpen={(vendorId) => {
          setInstalling(false);
          void navigate(`/integrations/${vendorId}`);
        }}
      />
    </>
  );
}
