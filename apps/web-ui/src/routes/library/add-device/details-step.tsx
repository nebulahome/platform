/**
 * Details, the step every way of adding a device ends on (ROOT PLAN_INTEGRATIONS_V2.md §5.9): the
 * name with its icon and, in small type under it, the id the name gives the device (D3); the room
 * and the tags as the device dialog asks them (D28); the model, as a combobox like the address,
 * when recognition could not name it (D2); and up to four options folded under "Device options"
 * (D30).
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  modelChoicesOf,
  suggestDeviceId,
  type ConnectionView,
  type DiscoveredDevice,
  type IntegrationKind,
  type IntegrationVendorView,
  type ModelChoice,
  type SetupGroup,
} from '@nebulahome/contracts';
import { AppIcon, SelectField } from '@nebulahome/ui';

import { roomChoices } from '@/lib/area-tree';
import { signalled } from '@/lib/signalled';
import { fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { initialDraft, type DraftValue, type SetupDraft } from '@/library/setup-values';
import { translatedFields } from '@/library/standard-field-words';
import { Combobox } from '@/routes/library/add-device/combobox';
import { Folded, OptionRows } from '@/routes/library/add-device/option-rows';
import { DEVICE_GLYPH, DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { NameIconField } from '@/routes/library/name-icon-field';
import { TagField } from '@/routes/library/tag-field';
import { useAreas } from '@/routes/library/use-areas';
import { useTags } from '@/routes/library/use-tags';

/** What Details holds, kept by the flow so Back and Options do not lose it. */
export type Details = {
  readonly name: string;

  /** Whether the name was typed: until it is, it follows the model picked. */
  readonly isNameEdited: boolean;
  readonly icon: string | null;
  readonly areaId: string | null;
  readonly tagIds: readonly string[];

  /** The model, as typed or picked; only asked when recognition did not name it. */
  readonly model: string;
  readonly options: SetupDraft;
};

/** What is wrong with Details. */
export type DetailsErrors = {
  readonly name?: string;
  readonly model?: string;
  readonly options: Readonly<Record<string, string>>;
  readonly general?: string;
};

/** Nothing wrong. */
export const NO_DETAILS_ERRORS: DetailsErrors = { options: {} };

/**
 * The models a connection reaches, with their drivers.
 *
 * @param vendor - The vendor.
 * @param connection - The connection.
 * @returns Its models, in the integration's order.
 */
export function modelsOf(
  vendor: IntegrationVendorView,
  connection: ConnectionView,
): readonly ModelChoice[] {
  return modelChoicesOf(vendor).filter(
    ({ driverId }) =>
      connection.driverIds.includes(driverId) && !connection.childDriverIds.includes(driverId),
  );
}

/**
 * The driver a device will run on: the one recognition named, else the one of the model picked.
 *
 * @param vendor - The vendor.
 * @param connection - The connection.
 * @param candidate - What recognition found; null for "Add it anyway".
 * @param model - The model picked, when one had to be.
 * @returns The driver, or undefined while it is not known.
 */
export function driverFor(
  vendor: IntegrationVendorView,
  connection: ConnectionView,
  candidate: DiscoveredDevice | null,
  model: string,
): IntegrationKind | undefined {
  const kind =
    candidate !== null && candidate.model !== null
      ? candidate.kind
      : modelsOf(vendor, connection).find((choice) => choice.model === model)?.kind;

  return vendor.drivers.find((driver) => driver.id === kind);
}

/**
 * What Details starts from.
 *
 * @param candidate - What recognition found; null for "Add it anyway".
 * @param driver - Its driver, when known.
 * @returns The first Details.
 */
export function initialDetails(
  candidate: DiscoveredDevice | null,
  driver: IntegrationKind | undefined,
): Details {
  return {
    name: candidate?.name ?? candidate?.model ?? '',
    isNameEdited: false,
    icon: driver?.defaultIcon ?? null,
    areaId: null,
    tagIds: [],
    model: candidate?.model ?? '',
    options: driver === undefined ? {} : initialDraft(driver.options),
  };
}

/** What the step needs. */
export type DetailsStepProps = {
  readonly vendor: IntegrationVendorView;
  readonly connection: ConnectionView;

  /** The card at the top: what was recognised. Absent when nothing was. */
  readonly summary?: ReactNode;

  readonly details: Details;

  /**
   * Called with what changed.
   *
   * @param next - The changed part.
   */
  readonly onChange: (next: Partial<Details>) => void;

  readonly errors: DetailsErrors;

  /** Whether the model is asked here. */
  readonly needsModel: boolean;

  /** The driver's options when they fold into this step; undefined when they do not. */
  readonly options: SetupGroup | undefined;

  /** Whether tags may be made here. */
  readonly canCreateTags: boolean;

  /** The id the device already has, when a broker added it before Details: shown as it is. */
  readonly slug?: string;
};

/**
 * Renders Details.
 *
 * @param props - See {@link DetailsStepProps}.
 * @returns The fields.
 */
export function DetailsStep(props: DetailsStepProps) {
  const { t } = useTranslation();
  const { vendor, connection, details, onChange, errors } = props;
  const { tags, create: createTagNamed } = useTags();
  const tagIcons = useCatalogueIcons(tags.map((tag) => tag.icon));
  const { tree } = useAreas();
  const rooms = roomChoices(tree);
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
  });
  const slug =
    props.slug ??
    suggestDeviceId(
      vendor.id,
      details.name.trim(),
      (devices.data ?? []).map((device) => device.id),
    );

  const models = useMemo(() => modelsOf(vendor, connection), [vendor, connection]);
  const typedModel = details.model.trim().toLowerCase();
  const narrowed = models.filter(
    (choice) =>
      typedModel === '' ||
      choice.model.toLowerCase().includes(typedModel) ||
      (choice.series ?? '').toLowerCase().includes(typedModel),
  );
  const modelIcons = useCatalogueIcons(vendor.drivers.map((driver) => driver.defaultIcon ?? null));

  /**
   * A model's icon: its driver's.
   *
   * @param choice - The model.
   * @returns The icon.
   */
  const leadOf = (choice: ModelChoice): ReactNode => {
    const icon = vendor.drivers.find((driver) => driver.id === choice.kind)?.defaultIcon;

    return (
      <DeviceIcon
        icon={modelIcons.get(icon ?? '')}
        fallback={icon === undefined ? DEVICE_GLYPH : undefined}
        size={14}
      />
    );
  };

  /**
   * Takes a model; the name and icon follow it while they are still the defaults.
   *
   * @param model - The model picked.
   */
  const pickModel = (model: string): void => {
    const choice = models.find((each) => each.model === model);
    const driver = vendor.drivers.find((each) => each.id === choice?.kind);

    onChange({
      model,
      ...(details.isNameEdited ? {} : { name: model }),
      ...(driver === undefined
        ? {}
        : { icon: driver.defaultIcon ?? null, options: initialDraft(driver.options) }),
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {props.summary}

      {props.needsModel ? (
        <Combobox
          label={t('library.addDevice.model', 'Model')}
          value={details.model}
          onChange={(value) => {
            onChange({ model: value });
          }}
          options={narrowed.map((choice) => ({
            id: `${choice.kind}:${choice.model}`,
            label: choice.model,
            ...(choice.series === null ? {} : { detail: choice.series }),
            lead: leadOf(choice),
          }))}
          onPick={(option) => {
            pickModel(option.label);
          }}
          listTitle={t('library.addDevice.vendorModels', '{{vendor}} models', {
            vendor: vendor.name,
          })}
          listCount={t('library.addDevice.someOf', '{{shown}} of {{total}}', {
            shown: narrowed.length,
            total: models.length,
          })}
          placeholder={t('library.addDevice.typeTheModel', 'Type the model or its code')}
          error={errors.model}
          required
        />
      ) : null}

      <div className="flex flex-col gap-1.5">
        <NameIconField
          value={details.name}
          onChange={(name) => {
            onChange({ name, isNameEdited: true });
          }}
          icon={details.icon}
          fallback={DEVICE_GLYPH}
          onIconChange={(view) => {
            onChange({ icon: view.id });
          }}
          error={errors.name}
          required
        />
        {details.name.trim() === '' ? null : (
          <p className="flex min-w-0 items-center gap-1.5 pl-14 text-caption text-foreground-subtle">
            <AppIcon id="hash" size={12} className="shrink-0" />
            <span title={slug} className="truncate font-mono text-foreground-muted">
              {slug}
            </span>
          </p>
        )}
      </div>

      <SelectField
        label={t('library.addDevice.room', 'Room')}
        options={rooms}
        value={details.areaId ?? ''}
        hint={
          rooms.length === 1
            ? t(
                'library.addDevice.noRoomsYet',
                'No rooms yet: make the house, its floors and their rooms under Areas.',
              )
            : undefined
        }
        onChange={(value) => {
          onChange({ areaId: value === '' ? null : value });
        }}
      />

      <TagField
        label={t('library.addDevice.tagsOptional', 'Tags · optional')}
        value={details.tagIds}
        onChange={(tagIds) => {
          onChange({ tagIds });
        }}
        tags={tags}
        icons={tagIcons}
        canCreate={props.canCreateTags}
        onCreate={createTagNamed}
        hint={t(
          'library.addDevice.whatAutomationsPickBy',
          'What automations and scenes will pick this device by.',
        )}
      />

      {props.options === undefined ? null : (
        <Folded
          title={t('library.addDevice.deviceOptions', 'Device options')}
          summary={translatedFields(props.options.fields)
            .map((field) => field.label)
            .join(', ')}
          isInitiallyOpen={Object.keys(errors.options).length > 0}
        >
          <OptionRows
            group={props.options}
            draft={details.options}
            errors={errors.options}
            onChange={(key: string, value: DraftValue) => {
              onChange({ options: { ...details.options, [key]: value } });
            }}
          />
        </Folded>
      )}
    </div>
  );
}
