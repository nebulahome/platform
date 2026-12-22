/**
 * Installing an integration: a search of the Community Hub - with the integrations folder of this
 * machine beside it - and the page of the one picked, with the models it works with and what
 * installing it does.
 *
 * What is found is installed, updated or reinstalled from here; one that is installed and current
 * opens its page instead. Nothing restarts: the hub loads the bundle, and its page is where its
 * devices are added. Code nobody reviewed is asked about once, when the API says so.
 */
import { useTranslation } from 'react-i18next';

import type { IntegrationInstallReply, IntegrationListing } from '@nebulahome/contracts';
import { AppIcon } from '@nebulahome/ui';

import { CatalogueAction } from '@/components/catalogue/catalogue-action';
import { CatalogueDialog } from '@/components/catalogue/catalogue-dialog';
import { listingFactsOf, publisherOf } from '@/components/catalogue/catalogue-listing';
import { CatalogueResults } from '@/components/catalogue/catalogue-results';
import { InstallEffectsList } from '@/components/catalogue/install-effects-list';
import { ListingBy } from '@/components/catalogue/listing-by';
import { ListingLogo } from '@/components/catalogue/listing-logo';
import { ModelList } from '@/components/catalogue/model-list';
import { useCatalogue } from '@/components/catalogue/use-catalogue';
import { toMessage } from '@/lib/error-message';
import { BUNDLE_ACTION_ICONS, bundleActionOf, integrationEffects } from '@/lib/install-effects';
import { trustRequiredOf } from '@/lib/trust';
import {
  fetchIntegrationDetail,
  INTEGRATION_CATALOGUE_KEYS,
  searchIntegrationCatalogue,
} from '@/library/integration-catalogue-api';
import { useIntegrationInstall } from '@/library/use-integration-install';
import { useTrustPrompt } from '@/routes/library/trust-prompt';

/** What the dialog needs. */
export type InstallIntegrationsDialogProps = {
  readonly isOpen: boolean;
  readonly onClose: () => void;

  /** Called once the hub runs the integration installed, to open its page. */
  readonly onInstalled: (reply: IntegrationInstallReply) => void;

  /** Called to open an installed integration's page. */
  readonly onOpen: (vendorId: string) => void;

  /** What the search starts with: the words a search of the Hub was asked for with. */
  readonly initialSearch?: string;
};

/**
 * Renders the dialog.
 *
 * @param props - See {@link InstallIntegrationsDialogProps}.
 * @returns The dialog.
 */
export function InstallIntegrationsDialog(props: InstallIntegrationsDialogProps) {
  const { t } = useTranslation();

  const { isOpen, onClose, onInstalled, onOpen, initialSearch } = props;
  const { search, setSearch, results, picked, pick, detail } = useCatalogue<IntegrationListing>({
    isOpen,
    keyOf: INTEGRATION_CATALOGUE_KEYS.search,
    search: searchIntegrationCatalogue,
    detailKeyOf: INTEGRATION_CATALOGUE_KEYS.detail,
    fetchDetail: fetchIntegrationDetail,
    initialSearch,
  });
  const trust = useTrustPrompt();
  const install = useIntegrationInstall((reply) => {
    pick(null);
    onInstalled(reply);
  });

  /**
   * Opens an integration's page, or goes back to the results.
   *
   * @param listing - The integration; null for the results.
   */
  const show = (listing: IntegrationListing | null): void => {
    install.reset();
    pick(listing);
  };

  /**
   * Installs, updates or reinstalls it, asking first when the API holds the release back.
   *
   * @param listing - The integration.
   * @param version - The release an update takes; the newest that fits when not said.
   */
  const run = (listing: IntegrationListing, version: string | undefined): void => {
    const request = { vendorId: listing.id, version };

    install.mutate(
      { ...request, trustPublisher: false },
      {
        /**
         * Asks the owner when the API asks for them.
         *
         * @param error - What failed.
         */
        onError: (error) => {
          trust.ask(
            error,
            {
              kind: 'integration',
              id: listing.id,
              name: listing.name,
              publisher: publisherOf(listing, detail),
              isUpdate: listing.installedVersion !== null,
            },
            () => {
              install.mutate({ ...request, trustPublisher: true });
            },
          );
        },
      },
    );
  };

  /**
   * The page of one integration.
   *
   * @param listing - The integration.
   * @returns What the dialog draws.
   */
  const itemOf = (listing: IntegrationListing) => {
    const action = bundleActionOf(listing);
    const internetRequired = listing.internetRequired ?? detail?.internetRequired ?? null;
    const isBlocked = action.kind !== 'open' && listing.latest === null;

    return {
      id: listing.id,
      name: listing.name,
      tint: listing.color,
      logo: <ListingLogo listing={listing} size={80} />,
      by: <ListingBy listing={listing} detail={detail} />,
      isBusy: install.isPending,

      /** Goes back to the results. */
      onBack: () => {
        show(null);
      },
      action: (
        <CatalogueAction
          icon={BUNDLE_ACTION_ICONS[action.kind]}
          label={action.label}
          isQuiet={action.kind === 'open'}
          isBusy={install.isPending}
          isDisabled={isBlocked}
          progress={t(
            'catalogue.installingIntegration',
            'Downloading it and loading it into the hub. Nothing restarts.',
          )}
          problems={[
            ...(install.error === null || trustRequiredOf(install.error) !== null
              ? []
              : [toMessage(install.error)]),
            ...(listing.unavailableReason === null ? [] : [`${listing.unavailableReason}.`]),
          ]}
          note={
            listing.isBuiltIn
              ? t(
                  'catalogue.copyUnderDevelopment',
                  'A copy under development runs from the development folder of the hub. Installing it puts this release in its place.',
                )
              : undefined
          }
          onRun={() => {
            if (action.kind === 'open') {
              onOpen(listing.id);
            } else {
              run(listing, action.kind === 'update' ? action.version : undefined);
            }
          }}
        />
      ),
      facts: [
        ...listingFactsOf(listing, detail),
        ...(internetRequired === null
          ? []
          : [
              {
                label: t('catalogue.connection', 'Connection'),
                value: internetRequired ? (
                  <>
                    <AppIcon id="globe" size={14} className="text-warning" />
                    {t('library.vendorCard.needsTheInternet', 'Needs the internet')}
                  </>
                ) : (
                  <>
                    <AppIcon id="network" size={14} className="text-success" />
                    {t('catalogue.localNetwork', 'Local network')}
                  </>
                ),
              },
            ]),
      ],
      description: listing.description,
      children: (
        <>
          {detail === undefined || detail.models.length === 0 ? null : (
            <ModelList models={detail.models} />
          )}
          <InstallEffectsList
            effects={listing.latest === null ? [] : integrationEffects(listing, detail)}
          />
        </>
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
      icon="library"
      title={t('catalogue.installAnIntegration', 'Install an integration')}
      subtitle={t(
        'catalogue.integrationsFrom',
        'From the Community Hub, and the integrations folder on this machine',
      )}
      search={search}
      onSearch={setSearch}
      searchPlaceholder={t('catalogue.searchIntegrations', 'Search integrations, brands, models')}
      results={
        <CatalogueResults
          results={results}
          folderLabel={t('catalogue.integrationsFolder', 'In the integrations folder')}
          emptyMessage={t('catalogue.noIntegration', 'No integration to offer yet.')}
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
