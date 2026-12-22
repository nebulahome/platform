/**
 * Installing and removing an integration from the interface: the request, then the vendors and
 * the catalogue read again, since both just changed. Updating one from its own page says how it
 * went in a toast; the install dialog says it beside what was picked.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { IntegrationInstallReply, IntegrationRemoved } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { whyFailed } from '@/lib/error-message';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import {
  INTEGRATION_CATALOGUE_KEYS,
  installIntegration,
  removeIntegration,
} from '@/library/integration-catalogue-api';
import { useTrustPrompt } from '@/routes/library/trust-prompt';

/** What an install is asked with. */
export type IntegrationInstallRequest = {
  readonly vendorId: string;

  /** A release; the newest that fits when not said. */
  readonly version?: string | undefined;

  /** Whether the owner said they trust the publisher (§5.12). */
  readonly trustPublisher: boolean;
};

/**
 * Installs, updates or reinstalls an integration.
 *
 * @param onInstalled - Called with what was done, once the hub runs the build.
 * @param onFailed - Called with what failed.
 * @returns The mutation.
 */
export function useIntegrationInstall(
  onInstalled: (reply: IntegrationInstallReply) => void,
  onFailed?: (error: unknown) => void,
) {
  const queryClient = useQueryClient();

  return useMutation({
    /**
     * Installs the bundle.
     *
     * @param request - Which vendor, which release.
     * @returns What was done.
     */
    mutationFn: async (request: IntegrationInstallRequest) =>
      installIntegration(request.vendorId, request.version, request.trustPublisher),

    /**
     * Reads the vendors and the catalogue again, and hands the reply on.
     *
     * @param reply - What was done.
     */
    onSuccess: (reply): void => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.vendors });
      void queryClient.invalidateQueries({ queryKey: INTEGRATION_CATALOGUE_KEYS.all });
      onInstalled(reply);
    },

    /**
     * Hands the failure on.
     *
     * @param error - What failed.
     */
    onError: (error): void => {
      onFailed?.(error);
    },
  });
}

/**
 * Updates or reinstalls a vendor from its own page, saying how it went in a toast. A release the
 * API holds back for the owner's trust opens the trust prompt, which sends it again once trusted.
 *
 * @param name - The vendor's name.
 * @returns `update`, whether one is under way, and the trust prompt to render.
 */
export function useVendorUpdate(name: string) {
  const trust = useTrustPrompt();
  const install = useIntegrationInstall(() => {
    toast.success({
      title: translate('library.vendorUpdate.done', '{{name}} is up to date', { name }),
    });
  });

  /**
   * Says why an update did not work.
   *
   * @param error - What failed.
   */
  const fail = (error: unknown): void => {
    toast.error({
      title: translate('library.vendorUpdate.failed', 'Couldn’t update {{name}}', { name }),
      ...whyFailed(error),
    });
  };

  /**
   * Updates or reinstalls, asking for trust when the API holds the release back for it.
   *
   * @param request - Which vendor, which release; not yet trusted.
   */
  const update = (request: Omit<IntegrationInstallRequest, 'trustPublisher'>): void => {
    install.mutate(
      { ...request, trustPublisher: false },
      {
        /**
         * Opens the trust prompt for a release held back, else says what failed.
         *
         * @param error - What failed.
         */
        onError: (error) => {
          const subject = {
            kind: 'integration',
            id: request.vendorId,
            name,
            publisher: null,
            isUpdate: true,
          } as const;
          const isAsked = trust.ask(error, subject, () => {
            install.mutate({ ...request, trustPublisher: true }, { onError: fail });
          });

          if (!isAsked) {
            fail(error);
          }
        },
      },
    );
  };

  return { update, isPending: install.isPending, trustPrompt: trust.prompt };
}

/** An integration to remove. */
export type IntegrationRemoval = {
  readonly vendorId: string;

  /** Whether what its containers kept goes too. */
  readonly isDataRemoved: boolean;
};

/**
 * Removes an integration, and everything that came in through it.
 *
 * @param onRemoved - Called with what went with it.
 * @returns The mutation.
 */
export function useIntegrationRemove(onRemoved: (removed: IntegrationRemoved) => void) {
  const queryClient = useQueryClient();

  return useMutation({
    /**
     * Removes it.
     *
     * @param request - Which, and whether its containers' data goes too.
     * @returns What went with it.
     */
    mutationFn: async (request: IntegrationRemoval) =>
      removeIntegration(request.vendorId, request.isDataRemoved),

    /**
     * Reads what it took with it again, and hands the reply on.
     *
     * @param removed - What went with it.
     */
    onSuccess: (removed): void => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.vendors });
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices });
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.entities });
      void queryClient.invalidateQueries({ queryKey: INTEGRATION_CATALOGUE_KEYS.all });
      onRemoved(removed);
    },
  });
}
