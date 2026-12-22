/**
 * What an integration is missing, in the app's own dialog over whatever page asked for it: signing
 * in to its account, its settings, a device. One host for the integrations grid, the integration's
 * page and its accounts, which read the same things again once it is done.
 *
 * It is given the step, not how the integration stands: signing in changes that at once, and a
 * dialog shown by it would go away before saying it worked.
 */
import { useQueryClient } from '@tanstack/react-query';

import type { IntegrationVendorView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import type { VendorStep } from '@/library/vendor-status';
import { AccountDialog } from '@/routes/library/account-dialog';
import { AddDeviceWizard } from '@/routes/library/add-device/add-device-wizard';
import { VendorSetupDialog } from '@/routes/library/vendor-setup-dialog';

/** What the dialog needs. */
export type VendorStepDialogProps = {
  /** The integration as it stands now. */
  readonly vendor: IntegrationVendorView;

  readonly step: VendorStep;

  /** Called when it is shut, done or not. */
  readonly onClose: () => void;
};

/**
 * Renders the dialog of a step. Mounted when it opens, so its fields start from what is stored.
 *
 * @param props - See {@link VendorStepDialogProps}.
 * @returns The dialog.
 */
export function VendorStepDialog(props: VendorStepDialogProps) {
  const { vendor, step, onClose } = props;
  const queryClient = useQueryClient();
  const canCreateTags = useSession((state) => state.can)('tag:write');

  /** Reads the vendor and its devices again. */
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.vendors });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices });
  };

  switch (step.kind) {
    case 'sign-in':
      return (
        <AccountDialog
          vendor={vendor}
          {...(step.again === undefined ? {} : { again: step.again })}
          onClose={onClose}
          onConnected={refresh}
        />
      );
    case 'set-up':
      return (
        <VendorSetupDialog
          vendor={vendor}
          onClose={onClose}
          onSaved={() => {
            refresh();
            onClose();
          }}
        />
      );
    case 'add-device':
      return (
        <AddDeviceWizard
          vendor={vendor}
          {...(step.found === undefined ? {} : { found: step.found })}
          canCreateTags={canCreateTags}
          onClose={onClose}
        />
      );
  }
}
