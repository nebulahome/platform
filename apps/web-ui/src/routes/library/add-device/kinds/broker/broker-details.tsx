/**
 * Details after a broker's own steps (ROOT PLAN_INTEGRATIONS_V2.md §5.9): the same step every way
 * of adding a device ends on, saved the broker's way.
 *
 * Matter and Bluetooth add the device before Details, so Details edits the device just added
 * (`AddedDetails`). Modbus and Infrared save their own record with the name Details gives, and
 * Serial adds the device with it; each hands its own save to `BrokerDetails`.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  ConnectionBroker,
  ConnectionView,
  DeviceView,
  IntegrationKind,
  IntegrationVendorView,
  JsonObject,
} from '@nebulahome/contracts';
import { AppIcon, FormMessage, toast } from '@nebulahome/ui';

import { ContinueButton, StepFooter, StepHead } from '@/components/wizard-parts';
import { translate } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { fetchDevices, fetchVendors, LIBRARY_QUERY_KEYS, updateDevice } from '@/library/api';
import { LINK_QUERY_KEYS } from '@/library/links-api';
import { errorsByField, initialDraft, serverIssuesOf, toValues } from '@/library/setup-values';
import {
  DetailsStep,
  driverFor,
  initialDetails,
  modelsOf,
  NO_DETAILS_ERRORS,
  type Details,
  type DetailsErrors,
} from '@/routes/library/add-device/details-step';
import { OptionRows, optionsPlacement } from '@/routes/library/add-device/option-rows';
import { DeviceSummary } from '@/routes/library/add-device/wizard-parts';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';

/** How often a device just added is looked for, and how many times. */
const ARRIVAL_MS = 1000;
const ARRIVAL_TRIES = 30;

/** What Details hands the broker to save. */
export type DetailsInput = {
  readonly name: string;
  readonly icon: string | null;
  readonly areaId: string | null;
  readonly tagIds: readonly string[];

  /** The model picked, when it was asked. */
  readonly model: string;
  readonly options: JsonObject;
};

/** What Details after a broker needs. */
export type BrokerDetailsProps = {
  readonly vendor: IntegrationVendorView;
  readonly connection: ConnectionView;
  readonly initial: Details;

  /** The driver, when the broker knows it; else the one of the model picked. */
  readonly driver?: IntegrationKind | undefined;

  /** Whether the model is asked. */
  readonly needsModel?: boolean;

  /** The card at the top: what was added. */
  readonly summary?: ReactNode;

  /** The id of a device the broker already added; absent while it is still to be added. */
  readonly slug?: string;

  /** The stepper's labels, Details the last. */
  readonly steps: readonly string[];
  readonly footer: HTMLElement | null;
  readonly onBack?: (() => void) | undefined;
  readonly canCreateTags: boolean;

  /**
   * Saves what Details holds.
   *
   * @param input - What was given.
   * @returns Once saved.
   */
  readonly save: (input: DetailsInput) => Promise<unknown>;

  /** Shuts the wizard, once saved. */
  readonly onDone: () => void;
};

/**
 * Waits for the device a broker adds for what it saved: the hub adds it a moment later.
 *
 * @param read - Reads the device's id; null while it is not there.
 * @param tries - How many more times it is read.
 * @returns Its id.
 * @throws {Error} When it does not show up in time.
 */
export async function deviceArrived(
  read: () => Promise<string | null>,
  tries = ARRIVAL_TRIES,
): Promise<string> {
  const deviceId = await read();

  if (deviceId !== null) {
    return deviceId;
  }

  if (tries > 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, ARRIVAL_MS);
    });

    return deviceArrived(read, tries - 1);
  }

  throw new Error(
    translate(
      'library.addDevice.broker.notArrived',
      'Saved, but the device has not shown up yet. Try again in a moment.',
    ),
  );
}

/**
 * The vendor a broker's device is added under, with its `broker` connection: the vendor page's,
 * or, from the broker's page, the platform's own vendor of that broker.
 *
 * @param broker - The broker.
 * @param vendor - The vendor page's vendor, when there is one.
 * @param connection - Its connection.
 * @returns Both, or undefined while they are read (or the hub is away).
 */
export function useBrokerVendor(
  broker: ConnectionBroker,
  vendor: IntegrationVendorView | null,
  connection: ConnectionView | null,
): { readonly vendor: IntegrationVendorView; readonly connection: ConnectionView } | undefined {
  const vendors = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.vendors,
    queryFn: signalled(fetchVendors),
    enabled: vendor === null,
  });

  if (vendor !== null && connection !== null) {
    return { vendor, connection };
  }

  const platform = vendors.data?.find((each) => each.id === broker);
  const own = platform?.connections.find((each) => each.broker === broker);

  return platform === undefined || own === undefined
    ? undefined
    : { vendor: platform, connection: own };
}

/**
 * Details, then Options when the driver has more than four, saved the broker's way.
 *
 * @param props - See {@link BrokerDetailsProps}.
 * @returns The step.
 */
export function BrokerDetails(props: BrokerDetailsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { vendor, connection, footer } = props;
  const needsModel = props.needsModel === true;
  const [details, setDetails] = useState<Details>(props.initial);
  const [errors, setErrors] = useState<DetailsErrors>(NO_DETAILS_ERRORS);
  const [isOptionsStep, setOptionsStep] = useState(false);
  const driver = props.driver ?? driverFor(vendor, connection, null, details.model);
  const placement = optionsPlacement(driver?.options);
  const steps = [
    ...props.steps,
    ...(placement === 'step' ? [t('library.addDevice.stepOptions', 'Options')] : []),
  ];
  const isLast = isOptionsStep || placement !== 'step';

  const save = useMutation({
    mutationFn: props.save,

    /**
     * Says it is added, and shuts the wizard.
     *
     * @param saved - What the broker gave back.
     * @param input - What was saved.
     */
    onSuccess: (saved: unknown, input: DetailsInput): void => {
      for (const queryKey of [
        LIBRARY_QUERY_KEYS.devices,
        LIBRARY_QUERY_KEYS.tags,
        LINK_QUERY_KEYS.found,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }

      toast.success({
        title: t('library.addDevice.added', '{{name}} added', { name: input.name }),
      });
      props.onDone();
    },

    /**
     * Puts the server's word under the options it names, or under the step.
     *
     * @param error - What the request threw.
     */
    onError: (error: unknown): void => {
      const byField = errorsByField(serverIssuesOf(error), 'options');

      setErrors({
        options: byField,
        ...(Object.keys(byField).length > 0 ? {} : { general: toMessage(error) }),
      });
    },
  });

  /** Checks Details and saves, or moves on to Options. */
  const finish = (): void => {
    const isModelKnown = modelsOf(vendor, connection).some(
      (choice) => choice.model === details.model.trim(),
    );
    const options =
      driver === undefined
        ? { values: {}, errors: {} }
        : toValues(driver.options, details.options, 'complete');
    const next: DetailsErrors = {
      ...(details.name.trim() === ''
        ? { name: t('library.addDevice.needsAName', 'The device needs a name.') }
        : {}),
      ...(needsModel && !isModelKnown
        ? { model: t('library.addDevice.pickAModel', 'Pick a model from the list.') }
        : {}),
      // Options asked on their own step are checked there.
      options: isLast ? options.errors : {},
    };

    setErrors(next);

    if (next.name !== undefined || next.model !== undefined) {
      return;
    }

    if (!isLast) {
      setOptionsStep(true);
    } else if (Object.keys(options.errors).length === 0) {
      save.mutate({
        name: details.name.trim(),
        icon: details.icon,
        areaId: details.areaId,
        tagIds: details.tagIds,
        model: details.model.trim(),
        options: options.values,
      });
    }
  };

  return (
    <>
      <StepHead
        steps={steps}
        current={props.steps.length - 1 + (isOptionsStep ? 1 : 0)}
        title={
          isOptionsStep
            ? t('library.addDevice.optionsTitle', 'Options')
            : needsModel
              ? t('library.addDevice.modelAndName', 'Model and name')
              : t('library.addDevice.nameAndRoom', 'Name and room')
        }
        description={
          isOptionsStep
            ? t(
                'library.addDevice.optionsNote',
                'Each option has a default; change only what you need.',
              )
            : t('library.addDevice.changeLater', 'You can change all of this later.')
        }
      />
      <fieldset disabled={save.isPending} className="contents">
        {isOptionsStep && driver !== undefined ? (
          <OptionRows
            group={driver.options}
            draft={details.options}
            errors={errors.options}
            onChange={(key, value) => {
              setDetails((current) => ({
                ...current,
                options: { ...current.options, [key]: value },
              }));
            }}
          />
        ) : (
          <DetailsStep
            vendor={vendor}
            models={modelsOf(vendor, connection)}
            {...(props.summary === undefined ? {} : { summary: props.summary })}
            {...(props.slug === undefined ? {} : { slug: props.slug })}
            details={details}
            onChange={(next) => {
              setDetails((current) => ({ ...current, ...next }));
            }}
            errors={errors}
            needsModel={needsModel}
            options={placement === 'details' ? driver?.options : undefined}
            canCreateTags={props.canCreateTags}
          />
        )}
      </fieldset>
      {errors.general === undefined ? null : <FormMessage>{errors.general}</FormMessage>}
      <StepFooter
        host={footer}
        onBack={
          isOptionsStep
            ? () => {
                setOptionsStep(false);
              }
            : props.onBack
        }
      >
        <ContinueButton
          onClick={finish}
          isBusy={save.isPending}
          {...(isLast
            ? { label: t('library.addDevice.addDevice', 'Add device'), icon: 'plus' as const }
            : {})}
        />
      </StepFooter>
    </>
  );
}

/** What Details of a device a broker added needs. */
export type AddedDetailsProps = {
  readonly deviceId: string;

  /** The stepper's labels, Details the last. */
  readonly steps: readonly string[];
  readonly footer: HTMLElement | null;
  readonly canCreateTags: boolean;

  /** The badge on its card: "Paired", "Added". */
  readonly badge: string;
  readonly onDone: () => void;
};

/**
 * Details of a device the broker added already: read once the hub lists it, and saved onto it.
 *
 * @param props - See {@link AddedDetailsProps}.
 * @returns The step, or a wait while the device is not listed yet.
 */
export function AddedDetails(props: AddedDetailsProps) {
  const { t } = useTranslation();
  const devices = useQuery<DeviceView[]>({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),

    /**
     * Reads the list again until the device is in it.
     *
     * @param query - The query, with what it read last.
     * @returns How soon to read it again, or false once it is there.
     */
    refetchInterval: (query) =>
      query.state.data?.some((device) => device.id === props.deviceId) === true
        ? false
        : ARRIVAL_MS,
  });
  const vendors = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.vendors,
    queryFn: signalled(fetchVendors),
  });
  const device = devices.data?.find((each) => each.id === props.deviceId);
  const vendor = vendors.data?.find((each) => each.id === device?.vendorId);
  const connection =
    vendor?.connections.find((each) => each.id === device?.connectionId) ??
    vendor?.connections.find((each) => each.kind === 'broker');
  const icons = useCatalogueIcons([device?.icon ?? null]);

  if (device === undefined || vendor === undefined || connection === undefined) {
    return (
      <>
        <StepHead
          steps={props.steps}
          current={props.steps.length - 1}
          title={t('library.addDevice.nameAndRoom', 'Name and room')}
        />
        <p role="status" className="flex items-center gap-2.5 text-ui-sm text-foreground-muted">
          <AppIcon id="loader-circle" size={14} className="animate-spin text-primary" />
          {t('library.addDevice.broker.readingDevice', 'Reading the device just added')}
        </p>
        <StepFooter host={props.footer}>
          <ContinueButton onClick={props.onDone} label={t('common.close', 'Close')} icon="check" />
        </StepFooter>
      </>
    );
  }

  const driver = vendor.drivers.find((each) => each.id === device.kind);

  return (
    <BrokerDetails
      vendor={vendor}
      connection={connection}
      driver={driver}
      initial={{
        ...initialDetails(null, driver),
        name: device.name,
        isNameEdited: true,
        icon: device.icon,
        areaId: device.areaId,
        tagIds: device.tagIds,
        model: device.model ?? '',
        options: driver === undefined ? {} : initialDraft(driver.options, device.options),
      }}
      summary={
        <DeviceSummary
          icon={<DeviceIcon icon={icons.get(device.icon ?? '')} device={device} size={18} />}
          title={device.model ?? device.driverName}
          facts={[vendor.name, device.mac, device.swVersion].filter(
            (fact): fact is string => fact !== null && fact !== '',
          )}
          badge={props.badge}
        />
      }
      slug={device.id}
      steps={props.steps}
      footer={props.footer}
      canCreateTags={props.canCreateTags}
      save={async (input) =>
        updateDevice(device.id, {
          name: input.name,
          ...(input.icon === null ? {} : { icon: input.icon }),
          areaId: input.areaId,
          tagIds: [...input.tagIds],
          options: input.options,
        })
      }
      onDone={props.onDone}
    />
  );
}
