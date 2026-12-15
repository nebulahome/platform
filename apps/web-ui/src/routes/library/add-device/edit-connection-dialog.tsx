/**
 * Changing a device's connection: its address, its password (ROOT PLAN_INTEGRATIONS_V2.md D13).
 * The hub asks what answers at the new values, and the change is saved only when it is the same
 * hardware; a different device answering is refused under the field and nothing changes. A
 * question or a wait on the way is the same pairing flow as adding a device.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  ConnectionView,
  DeviceView,
  IntegrationVendorView,
  JsonObject,
  PairingStep,
} from '@nebulahome/contracts';
import { AppIcon, Button, FormMessage, Modal } from '@nebulahome/ui';

import { beginConnectionEdit, LIBRARY_QUERY_KEYS } from '@/library/api';
import { initialDraft, keptSecrets, toValues, type SetupDraft } from '@/library/setup-values';
import { ConnectionFields } from '@/routes/library/add-device/connection-fields';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { PairingSteps } from '@/routes/library/pairing/pairing-steps';
import { usePairing } from '@/routes/library/pairing/use-pairing';

/** What the dialog needs. */
export type EditConnectionDialogProps = {
  /** The device; the dialog is shut while it is null. */
  readonly device: DeviceView | null;

  /** Its vendor, which declares the connection. */
  readonly vendor: IntegrationVendorView | undefined;

  /** The connection it is reached through. */
  readonly connection: ConnectionView | undefined;

  /** Values to start from instead of the device's: the address it was heard at. */
  readonly values?: JsonObject;

  /** A step already under way: the hub asked something when the device was moved. */
  readonly step?: PairingStep;

  /** Shuts it. */
  readonly onClose: () => void;
};

/**
 * Renders the dialog. Mounted fresh each time it opens (the caller gives it a key).
 *
 * @param props - See {@link EditConnectionDialogProps}.
 * @returns The dialog.
 */
export function EditConnectionDialog(props: EditConnectionDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { device, vendor, connection, onClose } = props;
  const group = { constants: {}, fields: connection?.fields ?? [] };
  const stored = device?.transportConfig ?? {};
  const kept = keptSecrets(group, stored);
  const [draft, setDraft] = useState<SetupDraft>(() =>
    initialDraft(group, { ...stored, ...props.values }),
  );
  const [formErrors, setFormErrors] = useState<Readonly<Record<string, string>>>({});
  const pairing = usePairing({
    ...(props.step === undefined ? {} : { initialStep: props.step }),
    /** Reads the device again: it is saved, and moved. */
    onConnected: () => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices });
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.discovered });
    },
  });
  const { stage } = pairing;
  const icons = useCatalogueIcons([device?.icon ?? null]);
  const host = connection?.fields.find((field) => field.use === 'host');
  const oldAddress = host === undefined ? undefined : stored[host.key];

  const isForm = stage.kind === 'idle' || stage.kind === 'failed';
  const isSaved = stage.kind === 'connected';
  // What went wrong last time is not said while it is tried again.
  const hasFailed = stage.kind === 'failed' && !pairing.isBusy;
  const failure =
    stage.kind === 'failed' && hasFailed && (stage.field === undefined || !(stage.field in draft))
      ? stage.message
      : pairing.problem;

  /** Sends what changed, or the answers to a question. */
  const save = (): void => {
    if (device === null) {
      return;
    }

    if (stage.kind === 'ask') {
      pairing.answer();

      return;
    }

    const reading = toValues(group, draft, 'partial');

    setFormErrors(reading.errors);

    if (Object.keys(reading.errors).length === 0) {
      pairing.begin(async () => beginConnectionEdit(device.id, reading.values));
    }
  };

  return (
    <Modal
      isOpen={device !== null}
      onClose={onClose}
      layout="card"
      size="form"
      title={t('library.editConnection.title', 'Change connection')}
      {...(device === null
        ? {}
        : {
            description: [device.name, device.model ?? device.driverName].join(' · '),
            lead: (
              <span className="flex size-10 shrink-0 items-center justify-center rounded-inner border border-border-strong bg-surface-raised text-foreground-muted">
                <DeviceIcon icon={icons.get(device.icon ?? '')} device={device} size={18} />
              </span>
            ),
          })}
      footer={
        isSaved ? (
          <>
            <span />
            <Button variant="ghost" onClick={onClose}>
              {t('common.close', 'Close')}
            </Button>
          </>
        ) : (
          <>
            <span />
            <span className="flex items-center gap-2">
              <Button variant="bare" onClick={onClose}>
                {t('common.cancel', 'Cancel')}
              </Button>
              {stage.kind === 'link' ? null : (
                <Button
                  isBusy={pairing.isBusy && pairing.busyAction === null}
                  disabled={pairing.isBusy}
                  onClick={save}
                >
                  {t('common.save', 'Save')}
                </Button>
              )}
            </span>
          </>
        )
      }
    >
      <div className="flex flex-col gap-1.5">
        <h3 className="text-title font-medium text-foreground">
          {t('library.editConnection.newAddress', 'New address')}
        </h3>
        <p className="text-ui text-foreground-muted">
          {t(
            'library.editConnection.checksFirst',
            'Nebula checks that the same device answers before saving.',
          )}
        </p>
      </div>

      {device === null || vendor === undefined || connection === undefined ? null : isForm ||
        isSaved ? (
        <fieldset disabled={pairing.isBusy} className="contents">
          <ConnectionFields
            vendor={vendor}
            connection={connection}
            draft={draft}
            errors={{ ...pairing.errors, ...formErrors }}
            onChange={(key, value) => {
              setDraft((current) => ({ ...current, [key]: value }));
            }}
            fromAccount={{}}
            onFromAccountChange={() => undefined}
            kept={kept}
          />
        </fieldset>
      ) : null}

      <PairingSteps pairing={pairing} />

      {isSaved && device !== null ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-inner border border-success/35 bg-success/8 px-4 py-3"
        >
          <AppIcon id="circle-check" size={16} className="mt-0.5 shrink-0 text-success" />
          <span className="flex flex-col gap-0.5">
            <span className="text-ui font-medium text-foreground">
              {t('library.editConnection.saved', 'Saved')}
            </span>
            <span className="text-ui-sm text-foreground-muted">
              {t('library.editConnection.restarts', '{{name}} restarts on its new connection.', {
                name: device.name,
              })}
            </span>
          </span>
        </div>
      ) : null}

      {failure === null ? null : <FormMessage>{failure}</FormMessage>}
      {hasFailed && device !== null && typeof oldAddress === 'string' ? (
        <p className="text-ui-sm text-foreground-muted">
          {t('library.editConnection.staysAt', '{{name}} stays at {{address}}.', {
            name: device.name,
            address: oldAddress,
          })}
        </p>
      ) : null}
    </Modal>
  );
}
