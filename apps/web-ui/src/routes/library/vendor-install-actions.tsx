/**
 * The ⋮ of an integration's page: updating its bundle to what the integrations index has,
 * reinstalling a rebuild from the local folder, and removing the integration - with everything
 * that came in through it, after the owner sees what that is: what stops working with its devices
 * gone, and the aliases reading one of them, which hold it back. One that runs containers takes them
 * with it, and what they kept - a Zigbee network's pairings - only when the owner says so.
 *
 * Those only for a vendor the platform installed, and only for who may install: a copy under
 * development - read from the hub's development folder - has nothing to update or take away
 * here, and its hero says "In development" instead. Its log, and recording every step of it, are
 * there for who may read the log.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { IntegrationVendorView } from '@nebulahome/contracts';
import {
  Button,
  FormMessage,
  Modal,
  OverflowMenu,
  Switch,
  toast,
  type MenuItem,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { toMessage } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { useIntegrationRemove, useVendorUpdate } from '@/library/use-integration-install';
import { RemovalBody, RemovalUnread, useRemovalPreview } from '@/routes/library/device-removal';
import { useRecording } from '@/routes/settings/logs/recording';

/** What the menu needs. */
export type VendorInstallMenuProps = {
  readonly vendor: IntegrationVendorView;

  /** The devices added under it: what removing it takes with it. Undefined when not read. */
  readonly deviceIds: readonly string[] | undefined;
};

/**
 * Renders the ⋮ and the confirmation removing opens.
 *
 * @param props - See {@link VendorInstallMenuProps}.
 * @returns The menu, or nothing for who may do none of it.
 */
export function VendorInstallMenu(props: VendorInstallMenuProps) {
  const { t } = useTranslation();

  const { vendor, deviceIds } = props;
  const canInstall = useSession((state) => state.can('integration:install'));
  const canReadLog = useSession((state) => state.can('logs:read'));
  const canRecord = useSession((state) => state.can('settings:write'));
  const recording = useRecording();
  const navigate = useNavigate();
  const [isConfirming, setConfirming] = useState(false);
  const [isDataRemoved, setDataRemoved] = useState(false);
  const preview = useRemovalPreview(isConfirming ? (deviceIds ?? null) : null);
  const removal = preview.data;
  const isBlocked = (removal?.blockedBy.aliases.length ?? 0) > 0;
  const install = useVendorUpdate(vendor.name);
  const remove = useIntegrationRemove(() => {
    setConfirming(false);
    toast.success({
      title: t('library.vendorInstallActions.removed', '{{name}} removed', { name: vendor.name }),
    });
    void navigate('/integrations');
  });

  const update = vendor.update;
  const accounts = vendor.accounts.length;
  const containers = vendor.containers.length;
  const isInstalled = canInstall && vendor.origin !== 'development';
  const items: MenuItem[] = [
    ...(canReadLog
      ? [
          {
            label: t('logs.see', 'See the log'),
            icon: 'file-text' as const,
            /** Opens the log on this integration alone. */
            onSelect: () => {
              void navigate(`/settings/system/logs?view=lines&source=integration:${vendor.id}`);
            },
          },
        ]
      : []),
    ...(canReadLog && canRecord
      ? [
          {
            label: t('logs.recording.menu', 'Record every step for 30 min'),
            icon: 'circle-dot' as const,
            disabled: recording.start.isPending,
            /** Starts it, and opens the log where its lines come in. */
            onSelect: () => {
              recording.start.mutate(
                { kind: 'integration', id: vendor.id },
                {
                  /** Shows its lines as they come. */
                  onSuccess: () => {
                    void navigate(
                      `/settings/system/logs?view=live&source=integration:${vendor.id}`,
                    );
                  },
                },
              );
            },
          },
        ]
      : []),
    ...(isInstalled && update?.hasUpdate === true && update.latestVersion !== null
      ? [
          {
            label: t(
              'library.vendorInstallActions.updateToLatestversion',
              'Update to {{latestVersion}}',
              { latestVersion: update.latestVersion },
            ),
            icon: 'circle-arrow-up' as const,
            disabled: install.isPending,
            /** Installs the newer release. */
            onSelect: () => {
              install.update({
                vendorId: vendor.id,
                version: update.latestVersion ?? undefined,
              });
            },
          },
        ]
      : []),
    ...(isInstalled && update?.hasNewBuild === true
      ? [
          {
            label: t('library.vendorInstallActions.reinstall', 'Reinstall'),
            description: t(
              'library.vendorInstallActions.buildInTheLocal',
              'The build in the local folder',
            ),
            icon: 'rotate-ccw' as const,
            disabled: install.isPending,
            /** Installs the rebuild of the same version. */
            onSelect: () => {
              install.update({ vendorId: vendor.id });
            },
          },
        ]
      : []),
    ...(isInstalled
      ? [
          {
            label: t('common.remove', 'Remove'),
            icon: 'trash-2' as const,
            tone: 'danger' as const,
            /** Asks first: removing takes the devices with it. */
            onSelect: () => {
              remove.reset();
              setDataRemoved(false);
              setConfirming(true);
            },
          },
        ]
      : []),
  ];

  if (items.length === 0) {
    return null;
  }

  return (
    <>
      <OverflowMenu items={items} />
      {install.trustPrompt}

      <Modal
        isOpen={isConfirming}
        size="small"
        title={t('library.vendorInstallActions.removeName', 'Remove {{name}}?', {
          name: vendor.name,
        })}
        description={t(
          'library.vendorInstallActions.removingAnIntegrationTakes',
          'Removing an integration takes everything that came in through it.',
        )}
        onClose={() => {
          if (!remove.isPending) {
            setConfirming(false);
          }
        }}
        footer={
          <>
            <Button
              variant="bare"
              disabled={remove.isPending}
              onClick={() => {
                setConfirming(false);
              }}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              variant="danger"
              isBusy={remove.isPending}
              disabled={isBlocked || isWaiting(preview)}
              onClick={() => {
                remove.mutate({ vendorId: vendor.id, isDataRemoved });
              }}
            >
              {t('library.vendorInstallActions.removeName2', 'Remove {{name}}', {
                name: vendor.name,
              })}
            </Button>
          </>
        }
      >
        <ul className="flex flex-col gap-1.5 text-ui text-foreground-muted">
          {deviceIds === undefined ? null : (
            <li>
              {t(
                'library.vendorInstallActions.devicecountAndEveryEntity',
                '{{deviceCount}}, and every entity they have',
                {
                  deviceCount: t('library.vendorInstallActions.devices', {
                    count: deviceIds.length,
                    defaultValue_one: '{{count}} device',
                    defaultValue_other: '{{count}} devices',
                  }),
                },
              )}
            </li>
          )}
          {accounts === 0 ? null : (
            <li>
              {t(
                'library.vendorInstallActions.accountsSignedInTo',
                '{{accounts}} signed in to, signed out',
                {
                  accounts: t('library.vendorInstallActions.accounts', {
                    count: accounts,
                    defaultValue_one: '{{count}} account',
                    defaultValue_other: '{{count}} accounts',
                  }),
                },
              )}
            </li>
          )}
          <li>
            {t('library.vendorInstallActions.itsSettingsAndIts', 'Its settings, and its bundle')}
          </li>
          {containers === 0 ? null : (
            <li>
              {t('library.vendorInstallActions.containersItRuns', {
                count: containers,
                defaultValue_one: 'The container it runs',
                defaultValue_other: 'The {{count}} containers it runs',
              })}
            </li>
          )}
        </ul>
        {containers === 0 ? null : (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3 text-ui">
              <span aria-hidden="true">
                {t(
                  'library.vendorInstallActions.deleteWhatContainersKept',
                  'Delete what its containers kept, too',
                )}
              </span>
              <Switch
                label={t(
                  'library.vendorInstallActions.deleteWhatContainersKept',
                  'Delete what its containers kept, too',
                )}
                isOn={isDataRemoved}
                onChange={setDataRemoved}
              />
            </div>
            <p className="text-caption text-foreground-subtle">
              {isDataRemoved
                ? t(
                    'library.vendorInstallActions.containerDataIsDeleted',
                    'Their data is deleted: installing it again starts from nothing.',
                  )
                : t(
                    'library.vendorInstallActions.containerDataIsKept',
                    'Their data is kept: installing it again picks up where it left off.',
                  )}
            </p>
          </div>
        )}
        {deviceIds === undefined ? (
          <RemovalUnread />
        ) : (
          <RemovalBody removal={removal} preview={preview} asked={deviceIds} />
        )}
        {remove.error === null ? null : <FormMessage>{toMessage(remove.error)}</FormMessage>}
      </Modal>
    </>
  );
}
