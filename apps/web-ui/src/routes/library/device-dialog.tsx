/**
 * A device's settings: its name and icon, its room, its tags, its model and the options its driver
 * asks for. The fields are the ones the Add device wizard ends on ({@link DetailsStep}), so a device
 * is changed the way it was added.
 *
 * The models offered are those of the device's own driver: another driver is another device, and the
 * API refuses it. What is typed is checked against the same schema the API runs, so a wrong value is
 * underlined before a round trip and the message is the one the server would have sent.
 *
 * Only what this dialog asks is sent. Its connection is changed through a pairing, which checks the
 * same hardware answers there first; switching the device off and removing it are in its page's menu.
 *
 * A device reached two ways has no model or options here, but says which way is read first. The
 * platform's own devices - the machine, a container, a package's, a virtual one - have only a name,
 * an icon, a room and tags.
 */
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  integrationIdSchema,
  modelChoicesOf,
  type DeviceView,
  type IntegrationVendorView,
  type JsonObject,
} from '@nebulahome/contracts';
import {
  Button,
  FieldShell,
  FormMessage,
  Modal,
  ModalActions,
  ModalMark,
  Segmented,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { updateDevice } from '@/library/api';
import {
  errorsByField,
  initialDraft,
  keptSecrets,
  serverIssuesOf,
  toValues,
} from '@/library/setup-values';
import {
  DetailsStep,
  NO_DETAILS_ERRORS,
  type Details,
  type DetailsErrors,
} from '@/routes/library/add-device/details-step';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { useVendorsById, wayName } from '@/routes/library/transport-marks';

/** The device the dialog changes. */
export type DeviceDialogTarget = {
  /** The device's vendor; none for the System device, which no integration reaches. */
  readonly vendor: IntegrationVendorView | undefined;
  readonly device: DeviceView;
};

/** What the dialog needs. */
export type DeviceDialogProps = {
  /** What is being set up. Null when the dialog is shut. */
  readonly target: DeviceDialogTarget | null;

  /** Whether the person may make a tag from the tag field. */
  readonly canCreateTags?: boolean;

  /** Called to shut it. */
  readonly onClose: () => void;

  /** Called once the rows are written, with the device as it now stands. */
  readonly onSaved: (device: DeviceView) => void;
};

/**
 * Renders the dialog. Mounted fresh each time it opens - the page gives it a key - so its fields
 * start from the device and are the person's from then on.
 *
 * @param props - See {@link DeviceDialogProps}.
 * @returns The dialog, or null while it is shut.
 */
export function DeviceDialog(props: DeviceDialogProps) {
  return props.target === null ? null : <OpenDialog {...props} target={props.target} />;
}

/**
 * The dialog, open on a device.
 *
 * @param props - See {@link DeviceDialogProps}.
 * @returns The dialog.
 */
function OpenDialog(props: DeviceDialogProps & { readonly target: DeviceDialogTarget }) {
  const { t } = useTranslation();
  const { target, canCreateTags = false, onClose, onSaved } = props;
  const { vendor, device } = target;

  const ways = device.linked?.ways ?? [];
  const isLinked = ways.length > 1;
  const hasDriver = device.origin === 'integration' && !isLinked;
  const driver = hasDriver ? vendor?.drivers.find((each) => each.id === device.kind) : undefined;
  const models =
    vendor === undefined || driver === undefined
      ? []
      : modelChoicesOf(vendor).filter((choice) => choice.kind === driver.id);

  const [details, setDetails] = useState<Details>(() => ({
    name: device.name,
    isNameEdited: true,
    icon: device.icon,
    areaId: device.areaId,
    tagIds: device.tagIds,
    model: device.model ?? '',
    options: driver === undefined ? {} : initialDraft(driver.options, device.options),
  }));
  const [errors, setErrors] = useState<DetailsErrors>(NO_DETAILS_ERRORS);
  const [preferred, setPreferred] = useState(device.linked?.preferred ?? ways[0]?.deviceId ?? '');
  const vendorsById = useVendorsById();
  const icons = useCatalogueIcons([details.icon]);

  const save = useMutation({
    /**
     * Writes what the dialog asks, and nothing it does not: the model only when another was picked,
     * so a rename never gives one to a device whose model nobody knows.
     *
     * @param options - The options, as read; null for a device without any here.
     * @returns The device as it now stands.
     */
    mutationFn: async (options: JsonObject | null): Promise<DeviceView> => {
      const model = details.model.trim();

      return updateDevice(device.id, {
        name: details.name.trim(),
        icon: details.icon,
        tagIds: [...details.tagIds],
        areaId: details.areaId,
        ...(driver === undefined || model === (device.model ?? '') ? {} : { model }),
        ...(isLinked && preferred !== device.linked?.preferred
          ? { preferredTransport: integrationIdSchema.parse(preferred) }
          : {}),
        ...(options === null ? {} : { options }),
      });
    },

    /**
     * Hands the written device back to the page.
     *
     * @param saved - As it now stands.
     */
    onSuccess: (saved): void => {
      onSaved(saved);
    },

    /**
     * Keeps the server's word on what is wrong, field by field where it named one.
     *
     * @param error - What the request threw.
     */
    onError: (error: unknown): void => {
      const issues = serverIssuesOf(error);
      const options = errorsByField(issues, 'options');
      const model = issues.find((issue) => issue.path === 'model')?.message;

      setErrors({
        options,
        ...(model === undefined ? {} : { model }),
        ...(model !== undefined || Object.keys(options).length > 0
          ? {}
          : { general: toMessage(error) }),
      });
    },
  });

  /** Checks the fields and saves. */
  const submit = (): void => {
    const model = details.model.trim();
    const reading =
      driver === undefined ? null : toValues(driver.options, details.options, 'partial');
    const isModelWrong =
      model !== (device.model ?? '') && !models.some((choice) => choice.model === model);
    const next: DetailsErrors = {
      options: reading?.errors ?? {},
      ...(details.name.trim() === ''
        ? { name: t('library.addDevice.needsAName', 'The device needs a name.') }
        : {}),
      ...(driver !== undefined && isModelWrong
        ? { model: t('library.addDevice.pickAModel', 'Pick a model from the list.') }
        : {}),
    };

    setErrors(next);

    if (
      next.name === undefined &&
      next.model === undefined &&
      Object.keys(next.options).length === 0
    ) {
      save.mutate(reading?.values ?? null);
    }
  };

  const model = device.model ?? device.reportedModel ?? device.driverName;

  return (
    <Modal
      isOpen
      onClose={onClose}
      layout="card"
      size="form"
      lead={
        <ModalMark>
          <DeviceIcon
            icon={icons.get(details.icon ?? '')}
            device={{ ...device, icon: details.icon }}
            size={20}
          />
        </ModalMark>
      }
      title={t('library.deviceDialog.title', 'Device settings')}
      description={[
        device.name,
        isLinked ? t('library.deviceDialog.modelLinked', '{{model}} · linked', { model }) : model,
      ].join(' · ')}
      footer={
        <ModalActions>
          <Button variant="bare" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button isBusy={save.isPending} disabled={save.isPending} onClick={submit}>
            {t('common.save', 'Save')}
          </Button>
        </ModalActions>
      }
    >
      <fieldset disabled={save.isPending} className="contents">
        <DetailsStep
          vendor={vendor}
          models={models}
          slug={device.id}
          details={details}
          onChange={(next) => {
            setDetails((current) => ({ ...current, ...next }));
          }}
          errors={errors}
          needsModel={models.length > 1}
          options={
            driver === undefined || driver.options.fields.length === 0 ? undefined : driver.options
          }
          kept={driver === undefined ? [] : keptSecrets(driver.options, device.options)}
          canCreateTags={canCreateTags}
        >
          {isLinked ? (
            <FieldShell
              label={t('library.deviceDialog.preferredTransport', 'Preferred transport')}
              hint={t(
                'library.deviceDialog.otherTakesOver',
                'The other takes over when it is silent.',
              )}
            >
              {() => (
                <Segmented
                  label={t('library.deviceDialog.preferredTransport', 'Preferred transport')}
                  options={ways.map((way) => ({
                    value: way.deviceId,
                    label: wayName(way, vendorsById, t('library.matterTag', 'Matter')),
                  }))}
                  value={preferred}
                  onChange={setPreferred}
                  isFilled
                />
              )}
            </FieldShell>
          ) : null}
        </DetailsStep>
      </fieldset>

      {hasDriver && driver === undefined ? (
        <FormMessage>
          {t(
            'library.deviceDialog.hubNoLongerHas',
            'The hub no longer has the driver {{kind}}, so its fields cannot be shown.',
            { kind: device.kind },
          )}
        </FormMessage>
      ) : null}
      {errors.general === undefined ? null : <FormMessage>{errors.general}</FormMessage>}
    </Modal>
  );
}
