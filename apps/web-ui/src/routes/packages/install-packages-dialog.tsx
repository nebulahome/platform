/**
 * Installing a package: a search of the Community Hub - with the packages folder of this machine
 * beside it - and the page of the one picked, with what goes in with it and what installing it does.
 *
 * What it would take is worked out before anything is downloaded: the packages it needs are named
 * and go in first, and what stands in the way is said instead of tried. One that is installed is
 * updated or reinstalled from here too, or its page opened. Code nobody reviewed - its own, or of
 * what it brings in - is asked about once, when the API says so.
 */
import { useTranslation } from 'react-i18next';

import type { InstalledPackage, PackageListing } from '@nebulahome/contracts';

import { CatalogueAction } from '@/components/catalogue/catalogue-action';
import { CatalogueDialog } from '@/components/catalogue/catalogue-dialog';
import { listingFactsOf, publisherOf } from '@/components/catalogue/catalogue-listing';
import { CatalogueResults } from '@/components/catalogue/catalogue-results';
import { InstallEffectsList } from '@/components/catalogue/install-effects-list';
import { ListingBy } from '@/components/catalogue/listing-by';
import { ListingLogo } from '@/components/catalogue/listing-logo';
import { useCatalogue } from '@/components/catalogue/use-catalogue';
import { fetchPackageCatalogueDetail, PACKAGE_QUERY_KEYS, searchCatalogue } from '@/extensions/api';
import { usePackageInstall } from '@/extensions/use-package-install';
import { usePackageUpdate } from '@/extensions/use-package-update';
import { text } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { BUNDLE_ACTION_ICONS, bundleActionOf, packageEffects } from '@/lib/install-effects';
import { trustRequiredOf } from '@/lib/trust';
import { useTrustPrompt } from '@/routes/library/trust-prompt';
import { PACKAGE_CATEGORY_LABELS } from '@/routes/packages/package-tile';

/** What the dialog needs. */
export type InstallPackagesDialogProps = {
  readonly isOpen: boolean;
  readonly onClose: () => void;

  /** Called once a package is in, with what went in: the one asked for last. */
  readonly onInstalled: (installed: readonly InstalledPackage[]) => void;

  /** Called to open an installed package's page. */
  readonly onOpen: (packageId: string) => void;
};

/**
 * Renders the dialog.
 *
 * @param props - See {@link InstallPackagesDialogProps}.
 * @returns The dialog.
 */
export function InstallPackagesDialog(props: InstallPackagesDialogProps) {
  const { t } = useTranslation();

  const { isOpen, onClose, onInstalled, onOpen } = props;
  const { search, setSearch, results, picked, pick, detail } = useCatalogue<PackageListing>({
    isOpen,
    keyOf: PACKAGE_QUERY_KEYS.catalogue,
    search: searchCatalogue,
    detailKeyOf: PACKAGE_QUERY_KEYS.catalogueDetail,
    fetchDetail: fetchPackageCatalogueDetail,
  });
  const isInstallable =
    picked !== null && picked.latest !== null && picked.installedVersion === null;
  const trust = useTrustPrompt();
  const { plan, install, others, problems, canInstall } = usePackageInstall(
    isInstallable ? picked.id : null,
    (installed) => {
      pick(null);
      onInstalled(installed);
    },
  );
  const update = usePackageUpdate(picked?.id ?? '', (updated) => {
    pick(null);
    onInstalled([updated]);
  });

  /**
   * Opens a package's page, or goes back to the results.
   *
   * @param listing - The package; null for the results.
   */
  const show = (listing: PackageListing | null): void => {
    install.reset();
    update.reset();
    pick(listing);
  };

  /**
   * The page of one package.
   *
   * @param listing - The package.
   * @returns What the dialog draws.
   */
  const itemOf = (listing: PackageListing) => {
    const action = bundleActionOf(listing, others.length);
    const job = action.kind === 'install' ? install : update;
    const isPlanning = isInstallable && plan.isPending;

    return {
      id: listing.id,
      name: listing.name,
      tint: listing.color,
      logo: <ListingLogo listing={listing} size={80} />,
      by: <ListingBy listing={listing} detail={detail} />,
      isBusy: job.isPending,

      /** Goes back to the results. */
      onBack: () => {
        show(null);
      },
      action: (
        <CatalogueAction
          icon={BUNDLE_ACTION_ICONS[action.kind]}
          label={action.label}
          isQuiet={action.kind === 'open'}
          isBusy={job.isPending}
          isDisabled={action.kind === 'install' && !canInstall}
          progress={t(
            'catalogue.installingPackage',
            'Downloading and starting it. Nothing else restarts.',
          )}
          problems={[
            ...(job.error === null || trustRequiredOf(job.error) !== null
              ? []
              : [toMessage(job.error)]),
            ...problems,
            ...(plan.error === null ? [] : [toMessage(plan.error)]),
            ...(listing.unavailableReason === null ? [] : [`${listing.unavailableReason}.`]),
          ]}
          note={
            isPlanning
              ? t('catalogue.workingOutWhatItNeeds', 'Working out what it needs…')
              : undefined
          }
          onRun={() => {
            if (action.kind === 'open') {
              onOpen(listing.id);

              return;
            }

            job.mutate(false, {
              /**
               * Asks the owner when the API asks for them.
               *
               * @param error - What failed.
               */
              onError: (error) => {
                trust.ask(
                  error,
                  {
                    kind: 'package',
                    id: listing.id,
                    name: listing.name,
                    publisher: publisherOf(listing, detail),
                    isUpdate: action.kind !== 'install',
                  },
                  () => {
                    job.mutate(true);
                  },
                );
              },
            });
          }}
        />
      ),
      facts: [
        ...listingFactsOf(listing, detail),
        {
          label: t('catalogue.category', 'Category'),
          value: text(PACKAGE_CATEGORY_LABELS[listing.category]),
        },
      ],
      description: listing.description,
      children: (
        <InstallEffectsList
          effects={
            isInstallable && plan.data !== undefined
              ? packageEffects(
                  listing,
                  others.map((each) => each.name),
                )
              : []
          }
        />
      ),
    };
  };

  return (
    <CatalogueDialog
      isOpen={isOpen}
      onClose={() => {
        show(null);
        onClose();
      }}
      icon="package"
      title={t('catalogue.installAPackage', 'Install a package')}
      subtitle={t(
        'catalogue.packagesFrom',
        'From the Community Hub, and the packages folder on this machine',
      )}
      search={search}
      onSearch={setSearch}
      searchPlaceholder={t('catalogue.searchPackages', 'Search packages')}
      results={
        <CatalogueResults
          results={results}
          folderLabel={t('catalogue.packagesFolder', 'In the packages folder')}
          emptyMessage={t('catalogue.noPackage', 'No package to offer yet.')}
          onClear={() => {
            setSearch('');
          }}
          onPick={show}
        />
      }
      item={picked === null ? null : itemOf(picked)}
      question={trust.question}
    />
  );
}
