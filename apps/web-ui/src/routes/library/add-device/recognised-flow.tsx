/**
 * The steps of a connection whose device is reached at what is typed (ROOT PLAN_INTEGRATIONS_V2.md
 * §5.9): a `device`, a `gateway` and a `service`. The kinds differ in their labels and in what
 * follows Details (a gateway lists its children as they arrive), so they share this flow.
 *
 * Account (when the connection has one) → Fields, where Continue asks the hub to recognise what
 * answers (a question or a wait may come first) → one of the outcomes of §5.8 → Details → Options
 * (when the driver has more than four) → the gateway's devices.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  DeviceView,
  DiscoveredDevice,
  JsonObject,
  SetupField,
  SetupGroup,
} from '@nebulahome/contracts';
import { AppIcon, FormMessage, toast } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import {
  adoptDiscovered,
  beginConnectionPairing,
  createDevice,
  fetchDevices,
  LIBRARY_QUERY_KEYS,
} from '@/library/api';
import { LINK_QUERY_KEYS } from '@/library/links-api';
import {
  errorsByField,
  initialDraft,
  serverIssuesOf,
  toValues,
  type SetupDraft,
} from '@/library/setup-values';
import { AccountStep } from '@/routes/library/add-device/account-step';
import { ConnectionFields } from '@/routes/library/add-device/connection-fields';
import {
  DetailsStep,
  driverFor,
  initialDetails,
  modelsOf,
  NO_DETAILS_ERRORS,
  type Details,
  type DetailsErrors,
} from '@/routes/library/add-device/details-step';
import type { KindProps } from '@/routes/library/add-device/kinds/kind';
import { OptionRows, optionsPlacement } from '@/routes/library/add-device/option-rows';
import { AlreadyAdded, NoAnswer, TwinChoice } from '@/routes/library/add-device/outcomes';
import {
  ContinueButton,
  DeviceSummary,
  StepFooter,
  StepHead,
} from '@/routes/library/add-device/wizard-parts';
import { DEVICE_GLYPH, DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { PairingSteps } from '@/routes/library/pairing/pairing-steps';
import { usePairing } from '@/routes/library/pairing/use-pairing';

/** What sets one kind's flow apart. */
export type RecognisedFlowConfig = {
  /** The Fields step in the stepper: "Address", "Bridge", "Location". */
  readonly fieldsLabel: string;

  /** Its title. */
  readonly fieldsTitle: string;

  /** What to do on it. */
  readonly fieldsDescription: string;

  /** What the wait says while the hub asks: "Nebula is asking 192.168.1.66 what it is". */
  readonly asking: (address: string) => string;

  /** Whether the address suggests the devices heard on the network. */
  readonly hasSuggestions: boolean;

  /** A gateway: once it is added, its children are listed as they arrive. */
  readonly hasChildren: boolean;

  /** Whether a device answers and is recognised: Details shows what was. A service has nothing. */
  readonly isRecognised: boolean;
};

/** Where the flow stands. */
type Phase =
  | { readonly kind: 'account' }
  | { readonly kind: 'fields' }
  | { readonly kind: 'existing'; readonly candidate: DiscoveredDevice }
  | { readonly kind: 'twin'; readonly candidate: DiscoveredDevice; readonly isSecondWay: boolean }
  | {
      readonly kind: 'details' | 'options';
      readonly candidate: DiscoveredDevice | null;
      readonly asTwinOf: string | null;
    }
  | { readonly kind: 'children'; readonly device: DeviceView };

/**
 * Whether a device heard on the network still lacks something its connection needs: then it goes
 * through Fields and recognition like a typed address, rather than straight to Details.
 *
 * @param candidate - The device heard.
 * @param fields - Its connection's fields.
 * @returns Whether a required field is empty, or the hub noted it wants a password.
 */
const lacksFields = (candidate: DiscoveredDevice, fields: readonly SetupField[]): boolean =>
  candidate.notes.includes('password') ||
  fields.some((field) => field.isRequired && candidate.transportConfig[field.key] === undefined);

/**
 * The title of a question: what it asks, "Password needed", "User and password needed".
 *
 * @param fields - What it asks.
 * @param language - The language to join them in.
 * @returns The names of the fields asked, joined.
 */
const askedNames = (fields: readonly SetupField[], language: string): string => {
  const names = fields.map((field, index) =>
    index === 0 || /^[A-Z]{2}/u.test(field.label)
      ? field.label
      : field.label.charAt(0).toLowerCase() + field.label.slice(1),
  );

  return new Intl.ListFormat(language, { type: 'conjunction' }).format(names);
};

/**
 * Renders the flow.
 *
 * @param props - The kind's props, and its config.
 * @returns The current step.
 */
export function RecognisedFlow(props: KindProps & { readonly config: RecognisedFlowConfig }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { vendor, connection, footer, found, config, onDone } = props;
  const group: SetupGroup = { constants: {}, fields: connection.fields };
  const hasAccountStep = connection.account !== null && found === undefined;
  const host = connection.fields.find((field) => field.use === 'host');
  const isFoundReady = found !== undefined && !lacksFields(found, connection.fields);

  const [phase, setPhase] = useState<Phase>(() =>
    isFoundReady
      ? { kind: 'details', candidate: found, asTwinOf: null }
      : hasAccountStep
        ? { kind: 'account' }
        : { kind: 'fields' },
  );
  const [draft, setDraft] = useState<SetupDraft>(() => initialDraft(group, found?.transportConfig));
  const [fromAccount, setFromAccount] = useState<Readonly<Record<string, string>>>({});
  const [account, setAccount] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string>>>({});
  const [typed, setTyped] = useState<JsonObject>({});
  const [details, setDetails] = useState<Details>(() =>
    initialDetails(
      isFoundReady ? found : null,
      isFoundReady ? driverFor(vendor, connection, found, '') : undefined,
    ),
  );
  const [detailsErrors, setDetailsErrors] = useState<DetailsErrors>(NO_DETAILS_ERRORS);
  const address = host === undefined ? '' : String(draft[host.key] ?? '').trim();

  const pairing = usePairing({
    /**
     * Moves on once the flow is connected.
     *
     * @param result - What it ended in.
     */
    onConnected: (result) => {
      const candidate = result.type === 'candidates' ? result.candidates[0] : undefined;

      if (candidate === undefined) {
        return;
      }

      setDetails(initialDetails(candidate, driverFor(vendor, connection, candidate, '')));
      setDetailsErrors(NO_DETAILS_ERRORS);
      setPhase(
        candidate.existingDevice !== null
          ? { kind: 'existing', candidate }
          : candidate.twinOf !== null
            ? { kind: 'twin', candidate, isSecondWay: true }
            : { kind: 'details', candidate, asTwinOf: null },
      );
    },
  });
  const { stage } = pairing;

  const candidate = phase.kind === 'details' || phase.kind === 'options' ? phase.candidate : null;
  const isAnyway = (phase.kind === 'details' || phase.kind === 'options') && candidate === null;
  const needsModel = isAnyway || candidate?.model === null;
  const driver = driverFor(vendor, connection, candidate, details.model);
  const placement = optionsPlacement(driver?.options);
  const icons = useCatalogueIcons([details.icon, driver?.defaultIcon ?? null]);

  // The stepper: what comes before Fields, Fields, Details, and what may follow.
  const before =
    found === undefined
      ? [
          ...props.leading,
          ...(hasAccountStep ? [t('library.addDevice.stepAccount', 'Account')] : []),
        ]
      : [];
  const fieldsAt = before.length;
  const steps = [
    ...before,
    found === undefined ? config.fieldsLabel : t('library.addDevice.stepFound', 'Found'),
    t('library.addDevice.stepDetails', 'Details'),
    ...(placement === 'step' ? [t('library.addDevice.stepOptions', 'Options')] : []),
    ...(config.hasChildren ? [t('library.addDevice.stepDevices', 'Devices')] : []),
  ];
  const current =
    phase.kind === 'account'
      ? fieldsAt - 1
      : phase.kind === 'details'
        ? fieldsAt + 1
        : phase.kind === 'options'
          ? fieldsAt + 2
          : phase.kind === 'children'
            ? steps.length - 1
            : fieldsAt;

  const children = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
    enabled: phase.kind === 'children',
    refetchInterval: phase.kind === 'children' ? 2000 : false,
  });

  const save = useMutation({
    /**
     * Adds the device: adopts what recognition found, or adds it anyway without an answer.
     *
     * @param input - What is added, and what its options read.
     * @param input.candidate - What recognition found; null to add it anyway.
     * @param input.asTwinOf - The device it is a second way into, or null.
     * @param input.options - The options, read.
     * @returns The device.
     */
    mutationFn: async (input: {
      readonly candidate: DiscoveredDevice | null;
      readonly asTwinOf: string | null;
      readonly options: JsonObject;
    }): Promise<DeviceView> => {
      const common = {
        name: details.name.trim(),
        ...(details.icon === null ? {} : { icon: details.icon }),
        tagIds: [...details.tagIds],
        ...(details.areaId === null ? {} : { areaId: details.areaId }),
        options: input.options,
      };

      return input.candidate === null
        ? createDevice({
            ...common,
            vendorId: vendor.id,
            connectionId: connection.id,
            model: details.model.trim(),
            values: typed,
          })
        : adoptDiscovered(input.candidate.id, {
            ...common,
            transportConfig: {},
            ...(input.candidate.model === null ? { model: details.model.trim() } : {}),
            ...(input.asTwinOf === null ? {} : { asTwinOf: input.asTwinOf }),
          });
    },

    /**
     * Says it is added and moves on: to the gateway's devices, or out.
     *
     * @param device - The device added.
     */
    onSuccess: (device: DeviceView): void => {
      for (const queryKey of [
        LIBRARY_QUERY_KEYS.devices,
        LIBRARY_QUERY_KEYS.vendors,
        LIBRARY_QUERY_KEYS.discovered,
        LIBRARY_QUERY_KEYS.tags,
        LINK_QUERY_KEYS.found,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }

      toast.success({
        title: t('library.addDevice.added', '{{name}} added', { name: device.name }),
      });

      if (config.hasChildren) {
        setPhase({ kind: 'children', device });
      } else {
        onDone();
      }
    },

    /**
     * Puts the server's word under the options it names, or under the step.
     *
     * @param error - What the request threw.
     */
    onError: (error: unknown): void => {
      const byField = errorsByField(serverIssuesOf(error), 'options');

      setDetailsErrors({
        options: byField,
        ...(Object.keys(byField).length > 0 ? {} : { general: toMessage(error) }),
      });
    },
  });

  /** Reads the fields and asks the hub to recognise what answers at them. */
  const recognise = (): void => {
    const asked: SetupGroup = {
      constants: {},
      fields: connection.fields.filter((field) => fromAccount[field.key] === undefined),
    };
    const reading = toValues(asked, draft, 'complete');

    setFieldErrors(reading.errors);

    if (Object.keys(reading.errors).length === 0) {
      setTyped(reading.values);
      pairing.begin(async () =>
        beginConnectionPairing(vendor.id, connection.id, reading.values, fromAccount, account),
      );
    }
  };

  /**
   * Checks Details (and the options, when they are asked on it) and adds the device, or moves on to
   * Options.
   *
   * @param isLast - Whether this step adds the device.
   */
  const finish = (isLast: boolean): void => {
    if (phase.kind !== 'details' && phase.kind !== 'options') {
      return;
    }

    const isModelKnown = modelsOf(vendor, connection).some(
      (choice) => choice.model === details.model.trim(),
    );
    const options =
      driver === undefined
        ? { values: {}, errors: {} }
        : toValues(driver.options, details.options, 'complete');
    const errors: DetailsErrors = {
      ...(details.name.trim() === ''
        ? { name: t('library.addDevice.needsAName', 'The device needs a name.') }
        : {}),
      ...(needsModel && !isModelKnown
        ? { model: t('library.addDevice.pickAModel', 'Pick a model from the list.') }
        : {}),
      options: isLast || placement === 'details' ? options.errors : {},
    };

    setDetailsErrors(errors);

    if (errors.name !== undefined || errors.model !== undefined) {
      return;
    }

    if (!isLast) {
      setPhase({ ...phase, kind: 'options' });
    } else if (Object.keys(options.errors).length === 0) {
      save.mutate({
        candidate: phase.candidate,
        asTwinOf: phase.asTwinOf,
        options: options.values,
      });
    }
  };

  /** Back to Fields, forgetting what recognition found. */
  const backToFields = (): void => {
    pairing.reset();
    setPhase({ kind: 'fields' });
  };

  if (phase.kind === 'account') {
    return (
      <AccountStep
        vendor={vendor}
        isOptional={connection.account === 'optional'}
        head={{
          steps,
          current,
          title: vendor.account?.name ?? t('library.addDevice.stepAccount', 'Account'),
          description: t(
            'library.addDevice.accountDescription',
            'Pick an account already signed in, or sign in to another one.',
          ),
        }}
        footer={footer}
        {...(props.onBack === undefined ? {} : { onBack: props.onBack })}
        onContinue={(id) => {
          // The device is reached with it, and it fills what it can, unless the person types it.
          setAccount(id);
          setFromAccount(
            id === null
              ? {}
              : Object.fromEntries(
                  connection.fields.flatMap((field) =>
                    field.fromAccount === true ? [[field.key, id]] : [],
                  ),
                ),
          );
          setPhase({ kind: 'fields' });
        }}
      />
    );
  }

  if (phase.kind === 'fields') {
    // While the hub is asked, Back gives the wait up and leaves the form to be changed.
    const backFromFields = pairing.isBusy
      ? backToFields
      : hasAccountStep
        ? () => {
            setPhase({ kind: 'account' });
          }
        : props.onBack;

    if (stage.kind === 'ask' || stage.kind === 'link') {
      const title =
        stage.kind === 'ask'
          ? t('library.addDevice.neededTitle', '{{fields}} needed', {
              fields: askedNames(stage.group.fields, i18n.language),
            })
          : t('library.addDevice.waitingTitle', 'Waiting for the device');

      return (
        <>
          <StepHead steps={steps} current={current} title={title} />
          <PairingSteps pairing={pairing} {...(address === '' ? {} : { reached: address })} />
          <StepFooter host={footer} onBack={backToFields}>
            {stage.kind === 'link' ? null : (
              <ContinueButton
                onClick={pairing.answer}
                isBusy={pairing.isBusy && pairing.busyAction === null}
                disabled={pairing.isBusy}
              />
            )}
          </StepFooter>
        </>
      );
    }

    if (stage.kind === 'failed' && stage.canAddAnyway && stage.field === undefined) {
      return (
        <>
          <StepHead
            steps={steps}
            current={current}
            title={t('library.addDevice.noAnswerTitle', 'No answer')}
            description={pairing.isBusy && address !== '' ? config.asking(address) : stage.message}
          />
          <NoAnswer
            isBusy={pairing.isBusy}
            onTryAgain={recognise}
            onAddAnyway={() => {
              setDetails(initialDetails(null, undefined));
              setDetailsErrors(NO_DETAILS_ERRORS);
              setPhase({ kind: 'details', candidate: null, asTwinOf: null });
            }}
          />
          <StepFooter host={footer} onBack={backToFields} />
        </>
      );
    }

    // What went wrong last time is not said while it is tried again.
    const problem =
      stage.kind === 'failed' &&
      !pairing.isBusy &&
      (stage.field === undefined || !(stage.field in draft))
        ? stage.message
        : pairing.problem;

    return (
      <>
        <StepHead
          steps={steps}
          current={current}
          title={config.fieldsTitle}
          description={
            pairing.isBusy && address !== '' ? config.asking(address) : config.fieldsDescription
          }
        />
        <fieldset disabled={pairing.isBusy} className="contents">
          <ConnectionFields
            vendor={vendor}
            connection={connection}
            draft={draft}
            errors={{ ...pairing.errors, ...fieldErrors }}
            onChange={(key, value) => {
              setDraft((currentDraft) => ({ ...currentDraft, [key]: value }));
            }}
            fromAccount={fromAccount}
            onFromAccountChange={(key, id) => {
              setFromAccount((currentFrom) => {
                const rest = Object.fromEntries(
                  Object.entries(currentFrom).filter(([each]) => each !== key),
                );

                return id === null ? rest : { ...rest, [key]: id };
              });
            }}
            hasSuggestions={config.hasSuggestions}
          />
        </fieldset>
        {problem === null ? null : <FormMessage>{problem}</FormMessage>}
        <StepFooter
          host={footer}
          {...(backFromFields === undefined ? {} : { onBack: backFromFields })}
        >
          <ContinueButton onClick={recognise} isBusy={pairing.isBusy} />
        </StepFooter>
      </>
    );
  }

  if (phase.kind === 'existing') {
    return (
      <>
        <StepHead
          steps={steps}
          current={current}
          title={t('library.addDevice.alreadyAdded', 'Already added')}
          description={t(
            'library.addDevice.alreadyAddedNote',
            '{{address}} is {{name}}, added before. Try another address, or open it.',
            { address, name: phase.candidate.existingDevice?.name ?? '' },
          )}
        />
        <AlreadyAdded candidate={phase.candidate} />
        <StepFooter host={footer} onBack={backToFields}>
          <ContinueButton onClick={onDone} label={t('common.close', 'Close')} icon="check" />
        </StepFooter>
      </>
    );
  }

  if (phase.kind === 'twin') {
    return (
      <>
        <StepHead
          steps={steps}
          current={current}
          title={t('library.addDevice.alreadyInTheHouse', 'Already in the house another way')}
          description={t(
            'library.addDevice.alreadyInTheHouseNote',
            'The {{model}} at {{address}} is {{name}}.',
            {
              model: phase.candidate.model ?? t('library.addDevice.device', 'device'),
              address,
              name: phase.candidate.twinOf?.name ?? '',
            },
          )}
        />
        <TwinChoice
          candidate={phase.candidate}
          isSecondWay={phase.isSecondWay}
          onChange={(isSecondWay) => {
            setPhase({ ...phase, isSecondWay });
          }}
        />
        <StepFooter host={footer} onBack={backToFields}>
          <ContinueButton
            onClick={() => {
              setPhase({
                kind: 'details',
                candidate: phase.candidate,
                asTwinOf: phase.isSecondWay ? (phase.candidate.twinOf?.deviceId ?? null) : null,
              });
            }}
          />
        </StepFooter>
      </>
    );
  }

  if (phase.kind === 'children') {
    const kids = (children.data ?? []).filter((device) => device.parentId === phase.device.id);

    return (
      <>
        <StepHead
          steps={steps}
          current={current}
          title={t('library.addDevice.childrenTitle', 'Devices of {{name}}', {
            name: phase.device.name,
          })}
          description={t(
            'library.addDevice.childrenNote',
            'Everything it knows is added. Rename, move or turn off any of them later from the list.',
          )}
        />
        <ul className="flex flex-col divide-y divide-border rounded-inner border border-border">
          {kids.map((kid) => (
            <li key={kid.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="flex min-w-0 grow flex-col">
                <span className="truncate text-ui font-medium text-foreground">{kid.name}</span>
                <span className="truncate text-ui-sm text-foreground-muted">
                  {kid.model ?? kid.driverName}
                </span>
              </span>
              <span className="flex items-center gap-1.5 text-ui-sm text-success">
                <AppIcon id="check" size={14} />
                {t('library.addDevice.addedMark', 'Added')}
              </span>
            </li>
          ))}
          <li
            role="status"
            className="flex items-center gap-2.5 px-4 py-2.5 text-ui-sm text-foreground-muted"
          >
            <AppIcon id="loader-circle" size={14} className="animate-spin text-primary" />
            {kids.length === 0
              ? t('library.addDevice.waitingForItsDevices', 'Waiting for its devices')
              : t('library.addDevice.moreArriving', 'More are added as they arrive')}
          </li>
        </ul>
        <StepFooter host={footer}>
          <ContinueButton onClick={onDone} label={t('common.done', 'Done')} icon="check" />
        </StepFooter>
      </>
    );
  }

  // Details, and Options after it.
  const iconId = details.icon ?? driver?.defaultIcon;
  const summary =
    candidate === null || !config.isRecognised ? undefined : (
      <DeviceSummary
        icon={
          <DeviceIcon
            icon={icons.get(iconId ?? '')}
            fallback={iconId === undefined ? DEVICE_GLYPH : undefined}
            size={18}
          />
        }
        title={candidate.model ?? candidate.name ?? candidate.address}
        facts={[candidate.address, candidate.mac, candidate.swVersion].filter(
          (fact): fact is string => fact !== null && fact !== '',
        )}
        badge={
          found === undefined
            ? t('library.addDevice.recognised', 'Recognised')
            : t('library.addDevice.foundBadge', 'Found')
        }
      />
    );
  const isOptionsStep = phase.kind === 'options';
  const isLast = isOptionsStep || placement !== 'step';

  return (
    <>
      <StepHead
        steps={steps}
        current={current}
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
            : isAnyway
              ? t(
                  'library.addDevice.anywayNote',
                  'Added without an answer. It is recognised as soon as it answers.',
                )
              : t('library.addDevice.changeLater', 'You can change all of this later.')
        }
      />
      <fieldset disabled={save.isPending} className="contents">
        {isOptionsStep && driver !== undefined ? (
          <OptionRows
            group={driver.options}
            draft={details.options}
            errors={detailsErrors.options}
            onChange={(key, value) => {
              setDetails((currentDetails) => ({
                ...currentDetails,
                options: { ...currentDetails.options, [key]: value },
              }));
            }}
          />
        ) : (
          <DetailsStep
            vendor={vendor}
            models={modelsOf(vendor, connection)}
            {...(summary === undefined ? {} : { summary })}
            details={details}
            onChange={(next) => {
              setDetails((currentDetails) => ({ ...currentDetails, ...next }));
            }}
            errors={detailsErrors}
            needsModel={needsModel}
            options={placement === 'details' ? driver?.options : undefined}
            canCreateTags={props.canCreateTags}
          />
        )}
      </fieldset>
      {detailsErrors.general === undefined ? null : (
        <FormMessage>{detailsErrors.general}</FormMessage>
      )}
      <StepFooter
        host={footer}
        onBack={
          isOptionsStep
            ? () => {
                setPhase({ ...phase, kind: 'details' });
              }
            : found !== undefined && isFoundReady
              ? undefined
              : phase.asTwinOf !== null || (candidate !== null && candidate.twinOf !== null)
                ? () => {
                    if (candidate !== null) {
                      setPhase({ kind: 'twin', candidate, isSecondWay: phase.asTwinOf !== null });
                    }
                  }
                : backToFields
        }
        {...(isAnyway ? { note: t('library.addDevice.waitsForIt', 'Waits for it to answer') } : {})}
      >
        <ContinueButton
          onClick={() => {
            finish(isLast);
          }}
          isBusy={save.isPending}
          {...(isLast
            ? { label: t('library.addDevice.addDevice', 'Add device'), icon: 'plus' as const }
            : {})}
        />
      </StepFooter>
    </>
  );
}
