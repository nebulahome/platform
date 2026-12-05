/**
 * Changing a device: what to call it and its icon, the tags on it, which model, the options its
 * driver asks for, a Save, and a Remove. Devices are added by the Add device wizard (ROOT
 * PLAN_INTEGRATIONS_V2.md §5.9); this dialog keeps edit mode only.
 *
 * The vendor's drivers - served by the hub through the vendors list - say what may be picked
 * and which options each pick brings; nothing here knows what an MQTT broker or a printer wants.
 * The name and the tags come before the model because they are what a row is recognised by, and
 * they are the same two fields an entity has, drawn by the same two components. What is typed is
 * checked against the same schema the API runs, so a wrong value is underlined before a round
 * trip and the message is the one the server would have sent.
 *
 * A device keeps its connection here: the address and its credentials are changed through a
 * pairing, which checks the same hardware answers there first.
 *
 * **Save** writes the row and the hub is asked to match it at once; the row comes back with the
 * state the hub reported, and the page shows it. What takes effect takes effect now.
 *
 * **Remove** is a second press away, in the footer where Save was, and says what goes with the
 * device: its entities, and whatever the hub was listening for. A refusal - a derived entity
 * still reading one of the entities - is shown where the person is, and the dialog stays.
 *
 * The System device - the machine the platform runs on - has no vendor, no driver and no
 * connection to set: its dialog is the name, the icon, the tags and the room, and nothing else.
 */
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  BLUETOOTH_TRANSPORT,
  INFRARED_TRANSPORT,
  integrationIdSchema,
  MATTER_TRANSPORT,
  MODBUS_TRANSPORT,
  MQTT_HOUSE_TRANSPORT,
  modelChoicesOf,
  type DeviceView,
  type IntegrationVendorView,
  type JsonObject,
  type ModelChoice,
} from '@nebulahome/contracts';
import { AppIcon, Button, FormMessage, Modal, Segmented, SelectField } from '@nebulahome/ui';

import { roomChoices } from '@/lib/area-tree';
import { toMessage } from '@/lib/error-message';
import { deleteDevice, updateDevice } from '@/library/api';
import {
  errorsByField,
  initialDraft,
  keptSecrets,
  serverIssuesOf,
  toValues,
  type DraftValue,
  type SetupDraft,
} from '@/library/setup-values';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { DeviceRemovalDialog } from '@/routes/library/device-removal';
import { ModelList } from '@/routes/library/model-list';
import { NameIconField } from '@/routes/library/name-icon-field';
import { SetupForm } from '@/routes/library/setup-form';
import { TagField } from '@/routes/library/tag-field';
import { useVendorsById, wayName } from '@/routes/library/transport-marks';
import { useAreas } from '@/routes/library/use-areas';
import { useTags } from '@/routes/library/use-tags';

/** The device the dialog changes. */
export type DeviceDialogTarget = {
  readonly mode: 'edit';

  /** The device's vendor; none for the System device, which no integration reaches. */
  readonly vendor: IntegrationVendorView | undefined;
  readonly device: DeviceView;
};

/** What the dialog needs. */
export type DeviceDialogProps = {
  /** What is being set up. Null when the dialog is shut. */
  readonly target: DeviceDialogTarget | null;

  /** Whether the person may remove the device; false hides the button altogether. */
  readonly canRemove?: boolean;

  /** Whether the person may make a tag from the tag field. */
  readonly canCreateTags?: boolean;

  /** Called to shut it. */
  readonly onClose: () => void;

  /** Called once the rows are written, with the device as it now stands. */
  readonly onSaved: (device: DeviceView) => void;

  /** Called once the device is gone, with the id it had. */
  readonly onRemoved?: ((deviceId: string) => void) | undefined;
};

/** What is wrong, per option, plus anything that names no field. */
type Errors = {
  readonly options: Readonly<Record<string, string>>;
  readonly general: string | undefined;
};

/** Nothing wrong. */
const NO_ERRORS: Errors = { options: {}, general: undefined };

/**
 * The choice the device was made with, or the first the vendor offers.
 *
 * @param choices - What the vendor offers.
 * @param existing - The device being edited.
 * @returns The choice, or undefined for a vendor that offers nothing.
 */
function initialChoice(
  choices: readonly ModelChoice[],
  existing: DeviceView | undefined,
): ModelChoice | undefined {
  return (
    choices.find((choice) => choice.kind === existing?.kind && choice.model === existing.model) ??
    choices.find((choice) => choice.kind === existing?.kind) ??
    choices[0]
  );
}

/**
 * The options draft a dialog starts from.
 *
 * @param vendor - The vendor whose driver's options are shown.
 * @param choice - Which driver, through the model picked.
 * @param stored - The row being edited.
 * @returns The draft.
 */
function draftFor(
  vendor: IntegrationVendorView | undefined,
  choice: ModelChoice | undefined,
  stored: DeviceView | undefined,
): SetupDraft {
  const driver = vendor?.drivers.find((each) => each.id === choice?.kind);

  return driver === undefined ? {} : initialDraft(driver.options, stored?.options);
}

/**
 * Renders the dialog.
 *
 * Mounted fresh each time it opens - the page gives it a key - so every piece of state below
 * starts from the target and the fields are the person's from then on.
 *
 * @param props - See {@link DeviceDialogProps}.
 * @returns The dialog.
 */
export function DeviceDialog(props: DeviceDialogProps) {
  const { t } = useTranslation();

  const { target, canRemove = false, canCreateTags = false, onClose, onSaved, onRemoved } = props;
  const { tags, create: createTagNamed } = useTags();
  const tagIcons = useCatalogueIcons(tags.map((tag) => tag.icon));
  const { tree } = useAreas();
  const rooms = roomChoices(tree);

  const vendor = target?.vendor;
  const existing = target?.device;
  // The platform's own devices - the machine, a container - have no connection to set: only
  // what they are called, their icon, their tags and their room.
  const isSystem = existing !== undefined && existing.origin !== 'integration';
  // A broker's device is added by its broker, never by hand, and one added stays on its broker.
  /**
   * The broker a transport is, if it is one.
   *
   * @param transport - The transport.
   * @returns It, for a broker's; null for any other.
   */
  const brokerOf = (transport: string | undefined): string | null =>
    transport === MATTER_TRANSPORT ||
    transport === MQTT_HOUSE_TRANSPORT ||
    transport === MODBUS_TRANSPORT ||
    transport === BLUETOOTH_TRANSPORT ||
    transport === INFRARED_TRANSPORT
      ? transport
      : null;
  const broker = brokerOf(existing?.transport);
  const choices =
    vendor === undefined
      ? []
      : modelChoicesOf(vendor).filter(
          (each) =>
            brokerOf(vendor.drivers.find((driver) => driver.id === each.kind)?.transport) ===
            broker,
        );

  const [choice, setChoice] = useState<ModelChoice | undefined>(() =>
    initialChoice(choices, existing),
  );
  const driver = vendor?.drivers.find((each) => each.id === choice?.kind);
  const [name, setName] = useState(() => existing?.name ?? '');
  const [icon, setIcon] = useState<string | null>(() => existing?.icon ?? null);
  const [tagIds, setTagIds] = useState<readonly string[]>(existing?.tagIds ?? []);
  const [areaId, setAreaId] = useState<string | null>(existing?.areaId ?? null);
  const [isEnabled, setEnabled] = useState(existing?.isEnabled ?? true);
  const [isRemoving, setRemoving] = useState(false);
  // A device reached two ways: which is read first. Its connections are each way's own page's.
  const ways = existing?.linked?.ways ?? [];
  const isLinked = ways.length > 1;
  const [preferred, setPreferred] = useState<string | null>(existing?.linked?.preferred ?? null);
  const vendorsById = useVendorsById();
  const deviceIcons = useCatalogueIcons([icon]);
  const [draft, setDraft] = useState<SetupDraft>(() => draftFor(vendor, choice, existing));
  const [errors, setErrors] = useState<Errors>(NO_ERRORS);
  const kept = keptSecrets(driver?.options ?? { constants: {}, fields: [] }, existing?.options);

  /**
   * Reads the options, remembering what is wrong with them.
   *
   * @returns The options to send, or null when a field stopped them.
   */
  const read = (): JsonObject | null => {
    if (driver === undefined) {
      return null;
    }

    const options = toValues(driver.options, draft, 'partial');
    const isNameValid = name.trim() !== '';

    setErrors({
      options: options.errors,
      general: isNameValid
        ? undefined
        : t('library.deviceDialog.deviceNeedsAName', 'The device needs a name.'),
    });

    return isNameValid && Object.keys(options.errors).length === 0 ? options.values : null;
  };

  /**
   * Keeps the server's word on what is wrong, field by field where it named one.
   *
   * @param error - What the request threw.
   */
  const remember = (error: unknown): void => {
    const issues = serverIssuesOf(error);

    setErrors({
      options: errorsByField(issues, 'options'),
      general:
        issues.length > 0 && issues.every((issue) => issue.path.includes('.'))
          ? undefined
          : toMessage(error),
    });
  };

  const save = useMutation({
    /**
     * Writes the row.
     *
     * @param options - The options, as read.
     * @returns The device as it now stands.
     */
    mutationFn: async (options: JsonObject) =>
      existing === undefined
        ? Promise.reject(new Error('No device to save'))
        : isSystem
          ? updateDevice(existing.id, { name: name.trim(), icon, tagIds: [...tagIds], areaId })
          : updateDevice(existing.id, {
              name: name.trim(),
              icon,
              isEnabled,
              tagIds: [...tagIds],
              areaId,
              ...(choice === undefined ? {} : { model: choice.model }),
              ...(isLinked && preferred !== null && preferred !== existing.linked?.preferred
                ? { preferredTransport: integrationIdSchema.parse(preferred) }
                : {}),
              options,
            }),
    /**
     * Hands the written device back to the page.
     *
     * @param device - As it now stands.
     */
    onSuccess: (device): void => {
      onSaved(device);
    },
    onError: remember,
  });

  const removal = useMutation({
    /** Removes the device: the hub lets go, and its rows and entities go with it. */
    mutationFn: async (): Promise<void> => {
      if (existing !== undefined) {
        await deleteDevice(existing.id);
      }
    },

    /** Tells the page the device is gone. */
    onSuccess: (): void => {
      if (existing !== undefined) {
        onRemoved?.(existing.id);
      }
    },

    /**
     * Shows why the removal was refused, back in the ordinary footer.
     *
     * @param error - What went wrong.
     */
    onError: (error: unknown): void => {
      setRemoving(false);
      remember(error);
    },
  });

  const isBusy = save.isPending || removal.isPending;

  /**
   * Changes one option.
   *
   * @param key - Which.
   * @param value - Its new value.
   */
  const change = (key: string, value: DraftValue): void => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  /**
   * Takes another model, and with it perhaps another driver and another form.
   *
   * @param next - The model and its driver.
   */
  const choose = (next: ModelChoice): void => {
    if (vendor === undefined || (next.kind === choice?.kind && next.model === choice.model)) {
      return;
    }

    setChoice(next);

    if (next.kind !== choice?.kind) {
      // Another driver is another form: what was typed for the old one names fields the new
      // one may not have.
      setDraft(draftFor(vendor, next, existing));
      setErrors(NO_ERRORS);
    }
  };

  const title = t('library.deviceDialog.configureName', 'Configure {{name}}', {
    name: existing?.name ?? '',
  });
  const description = isLinked
    ? t('library.deviceDialog.modelLinked', '{{model}} · linked', {
        model: existing?.model ?? existing?.reportedModel ?? existing?.driverName ?? '',
      })
    : isSystem
      ? existing.origin === 'container'
        ? t(
            'library.deviceDialog.containerOfThisMachine',
            'A container of this machine: what it is called, its tags and its room.',
          )
        : existing.origin === 'package'
          ? t(
              'library.deviceDialog.deviceOfTheDrivername',
              'A device of the {{driverName}} package: what it is called, its tags and its room.',
              { driverName: existing.driverName },
            )
          : existing.origin === 'virtual'
            ? t(
                'library.deviceDialog.virtualDevice',
                'A virtual device that holds aliases: what it is called, its tags and its room.',
              )
            : t(
                'library.deviceDialog.machineNebulahomeRunsOn',
                'The machine NebulaHome runs on: what it is called, its tags and its room.',
              )
      : driver === undefined
        ? t(
            'library.deviceDialog.whichModelAndWhat',
            'Which model, and what it needs to be reached.',
          )
        : t('library.deviceDialog.modelOverTransport', '{{model}}, over {{transport}}.', {
            model: choice?.series ?? driver.name,
            transport: driver.transport,
          });

  /** Saves the System device: its name, icon, tags and room, and no connection. */
  const saveSystem = (): void => {
    if (name.trim() === '') {
      setErrors({
        ...NO_ERRORS,
        general: t('library.deviceDialog.deviceNeedsAName', 'The device needs a name.'),
      });

      return;
    }

    setErrors(NO_ERRORS);
    save.mutate({});
  };

  // More than one model to pick from puts the models in a card of their own beside the form.
  const hasModelList = choices.length > 1;

  return (
    <>
      <Modal
        isOpen={target !== null && !isRemoving}
        onClose={onClose}
        title={title}
        description={description}
        {...(isLinked
          ? {
              layout: 'card' as const,
              size: 'form' as const,
              lead: (
                <span className="flex size-11 shrink-0 items-center justify-center rounded-inner border border-border-strong bg-surface-raised text-foreground-muted">
                  <DeviceIcon
                    icon={deviceIcons.get(icon ?? '')}
                    {...(existing === undefined ? {} : { device: existing })}
                    size={20}
                  />
                </span>
              ),
            }
          : {})}
        aside={
          hasModelList ? (
            <ModelList
              choices={choices}
              value={choice}
              vendor={vendor}
              disabled={isBusy}
              onPick={(next) => {
                choose(next);
              }}
            />
          ) : undefined
        }
        asideLabel={t('library.deviceDialog.models', 'Models')}
        footer={
          <>
            {existing !== undefined && canRemove && !isSystem ? (
              <Button
                variant="danger"
                disabled={isBusy}
                className="mr-auto"
                onClick={() => {
                  setErrors(NO_ERRORS);
                  setRemoving(true);
                }}
              >
                {isLinked ? <AppIcon id="trash-2" size={15} /> : null}
                {t('common.remove', 'Remove')}
              </Button>
            ) : (
              <span />
            )}
            <span className="flex flex-wrap items-center justify-end gap-2.5">
              <Button variant={isLinked ? 'bare' : 'ghost'} onClick={onClose}>
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                isBusy={save.isPending}
                disabled={isBusy || (driver === undefined && !isSystem)}
                onClick={() => {
                  if (isSystem) {
                    saveSystem();

                    return;
                  }

                  const options = read();

                  if (options !== null) {
                    save.mutate(options);
                  }
                }}
              >
                {t('common.save', 'Save')}
              </Button>
            </span>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <NameIconField
            value={name}
            onChange={setName}
            icon={icon}
            onIconChange={(view) => {
              setIcon(view.id);
            }}
            required
          />

          <TagField
            value={tagIds}
            onChange={setTagIds}
            tags={tags}
            icons={tagIcons}
            canCreate={canCreateTags}
            onCreate={createTagNamed}
            {...(isLinked
              ? {}
              : {
                  hint: t(
                    'library.deviceDialog.whatAutomationsAndScenes',
                    'What automations and scenes will pick this device by.',
                  ),
                })}
          />

          <SelectField
            label={t('library.deviceDialog.room', 'Room')}
            options={rooms}
            value={areaId ?? ''}
            hint={
              rooms.length === 1
                ? t(
                    'library.deviceDialog.noRoomsYetMake',
                    'No rooms yet: make the house, its floors and their rooms under Areas.',
                  )
                : t(
                    'library.deviceDialog.itsEntitiesAreIn',
                    'Its entities are in the same room unless one of them says otherwise.',
                  )
            }
            onChange={(value) => {
              setAreaId(value === '' ? null : value);
            }}
          />

          {existing !== undefined && driver === undefined && !isSystem && !isLinked ? (
            <FormMessage>
              {t(
                'library.deviceDialog.hubNoLongerHas',
                'The hub no longer has the driver {{kind}}, so its fields cannot be shown.',
                { kind: existing.kind },
              )}
            </FormMessage>
          ) : null}

          {isLinked ? (
            <div className="flex flex-col gap-2">
              <span aria-hidden="true" className="text-ui-sm font-medium text-foreground-muted">
                {t('library.deviceDialog.preferredTransport', 'Preferred transport')}
              </span>
              <Segmented
                label={t('library.deviceDialog.preferredTransport', 'Preferred transport')}
                options={ways.map((way) => ({
                  value: way.deviceId,
                  label: wayName(way, vendorsById, t('library.matterTag', 'Matter')),
                }))}
                value={preferred ?? ways[0]?.deviceId ?? ''}
                onChange={setPreferred}
                isFilled
              />
              <span className="text-caption text-foreground-subtle">
                {t(
                  'library.deviceDialog.otherTakesOver',
                  'The other takes over when it is silent.',
                )}
              </span>
            </div>
          ) : null}

          {/* The connection is not changed here: a pairing changes it. */}
          {driver === undefined || isLinked ? null : (
            <SetupForm
              group={driver.options}
              draft={draft}
              errors={errors.options}
              kept={kept}
              onChange={change}
            />
          )}

          {existing === undefined || isSystem || isLinked ? null : (
            <Segmented
              label={t('library.deviceDialog.running', 'Running')}
              options={[
                { value: 'on', label: t('library.deviceDialog.enabled', 'Enabled') },
                { value: 'off', label: t('library.deviceDialog.disabled', 'Disabled') },
              ]}
              value={isEnabled ? 'on' : 'off'}
              onChange={(value) => {
                setEnabled(value === 'on');
              }}
            />
          )}

          {errors.general === undefined ? null : <FormMessage>{errors.general}</FormMessage>}
        </div>
      </Modal>
      {/* Only while removing: it asks what the removal would do as soon as it is drawn. */}
      {isRemoving && existing !== undefined ? (
        <DeviceRemovalDialog
          device={existing}
          isBusy={removal.isPending}
          onCancel={() => {
            setRemoving(false);
          }}
          onConfirm={() => {
            removal.mutate();
          }}
        />
      ) : null}
    </>
  );
}
