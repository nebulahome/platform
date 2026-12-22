/**
 * Modbus's steps in the Add device wizard: Address, then Details.
 *
 * **Address** - where the device is (the server, its port, the unit behind it and how frames
 * travel) and what it is read with. The device is asked first: whether it answers, how fast, and
 * which integrations recognise its server, whose template is then offered. The owner picks a
 * template (theirs or an integration's) and a test read says how many of its entities answered; or
 * starts a new template, which opens the editor reading from this address instead. Nothing is
 * written to the device until one of its entities is commanded.
 *
 * **Details** names it; Add device saves it on the broker, and the room, the tags and the icon go
 * on the device the hub adds for it.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import {
  MODBUS_PORT,
  type ModbusFound,
  type ModbusTarget,
  type ModbusTemplateRecord,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Callout,
  Loading,
  RadioGroup,
  Segmented,
  SelectField,
  TextField,
} from '@nebulahome/ui';

import { Loaded } from '@/components/loaded';
import { ContinueButton, StepFooter, StepHead } from '@/components/wizard-parts';
import { toMessage } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';
import { updateDevice } from '@/library/api';
import {
  fetchModbusDevices,
  fetchModbusTemplates,
  identifyModbus,
  MODBUS_QUERY_KEYS,
  saveModbusDevice,
  testModbusTemplate,
} from '@/library/modbus-api';
import { initialDetails } from '@/routes/library/add-device/details-step';
import {
  BrokerDetails,
  deviceArrived,
  useBrokerVendor,
  type DetailsInput,
} from '@/routes/library/add-device/kinds/broker/broker-details';
import type { BrokerFlowProps } from '@/routes/library/add-device/kinds/broker/props';

/** How the device is read: a template there is, or one to start. */
type Way = 'template' | 'new';

/**
 * The template the device is first offered: the one of the integration that recognised the
 * server, else the vendor page's own, else the first of the owner's.
 *
 * @param found - The server found.
 * @param templates - Every template.
 * @param vendorId - The vendor page's vendor, when there is one.
 * @returns Its id, or nothing.
 */
function firstTemplateOf(
  found: ModbusFound | undefined,
  templates: readonly ModbusTemplateRecord[],
  vendorId: string | undefined,
): string {
  const [claim, other] = found?.claims ?? [];
  const claimed =
    other === undefined && claim?.kind != null
      ? templates.find((template) => template.id === claim.kind)
      : undefined;
  const fallback =
    vendorId === undefined
      ? templates.find((template) => template.vendorId === null)
      : templates.find((template) => template.vendorId === vendorId);

  return claimed?.id ?? fallback?.id ?? '';
}

/**
 * Renders Modbus's steps.
 *
 * @param props - See {@link BrokerFlowProps}.
 * @returns The current step.
 */
export function ModbusFlow(props: BrokerFlowProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const found = props.opening?.broker === 'modbus' ? props.opening.found : undefined;
  const owner = useBrokerVendor('modbus', props.vendor, props.connection);
  const templatesQuery = useQuery({
    queryKey: MODBUS_QUERY_KEYS.templates,
    queryFn: signalled(fetchModbusTemplates),
  });
  const templates = templatesQuery.data ?? [];
  const [isDetails, setDetails] = useState(false);
  const [host, setHost] = useState(found?.host ?? '');
  const [port, setPort] = useState(String(found?.port ?? MODBUS_PORT));
  const [unit, setUnit] = useState(String(found?.claims[0]?.unitId ?? 1));
  const [framing, setFraming] = useState<'tcp' | 'rtu'>('tcp');
  const [pickedWay, setWay] = useState<Way | null>(null);
  const [pickedTemplate, setTemplate] = useState<string | null>(null);
  const way =
    pickedWay ?? (templatesQuery.isSuccess && templates.length === 0 ? 'new' : 'template');
  const template = pickedTemplate ?? firstTemplateOf(found, templates, props.vendor?.id);
  const portNumber = Number(port);
  const unitNumber = Number(unit);
  const isPortValid = Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= 65_535;
  const isUnitValid = Number.isInteger(unitNumber) && unitNumber >= 1 && unitNumber <= 247;
  const target: ModbusTarget | null =
    host.trim() === '' || !isPortValid || !isUnitValid
      ? null
      : { host: host.trim(), port: portNumber, unitId: unitNumber, framing };
  const chosen = templates.find((each) => each.id === template);
  // The broker's own record, once saved: a second try saves it again rather than twice.
  const saved = useRef<string | undefined>(undefined);

  const identify = useMutation({ mutationFn: identifyModbus });
  const test = useMutation({ mutationFn: testModbusTemplate });

  // A server found is asked at once; an address typed when the owner says.
  useEffect(() => {
    if (found !== undefined && target !== null) {
      identify.mutate(target);
    }
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The template picked is read once from the address, so the owner sees it fits.
  const testKey = `${template}|${JSON.stringify(target)}`;

  useEffect(() => {
    if (
      way === 'template' &&
      chosen !== undefined &&
      target !== null &&
      identify.data?.isAnswering === true
    ) {
      test.mutate({ target, document: chosen.document });
    }
    // Asked again when the template or the address changes, and once the device answered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testKey, way, identify.data?.isAnswering]);

  const steps = [
    ...props.leading,
    t('library.addDevice.broker.address', 'Address'),
    t('library.addDevice.stepDetails', 'Details'),
  ];

  /**
   * Saves the device on the broker under the name Details gives, then puts the rest on the device
   * the hub adds for it.
   *
   * @param input - What Details holds.
   */
  const save = async (input: DetailsInput): Promise<void> => {
    if (target === null) {
      return;
    }

    const record = await saveModbusDevice({
      ...(saved.current === undefined ? {} : { id: saved.current }),
      name: input.name,
      ...target,
      template,
      pollSeconds: null,
    });

    saved.current = record.id;

    const deviceId =
      record.deviceId ??
      (await deviceArrived(
        async () =>
          (await fetchModbusDevices()).find((each) => each.id === record.id)?.deviceId ?? null,
      ));

    await updateDevice(deviceId, {
      ...(input.icon === null ? {} : { icon: input.icon }),
      areaId: input.areaId,
      tagIds: [...input.tagIds],
    });
    void queryClient.invalidateQueries({ queryKey: MODBUS_QUERY_KEYS.devices });
  };

  if (isDetails && owner !== undefined) {
    return (
      <BrokerDetails
        vendor={owner.vendor}
        connection={owner.connection}
        initial={{ ...initialDetails(null, undefined), name: chosen?.document.name ?? '' }}
        steps={steps}
        footer={props.footer}
        onBack={() => {
          setDetails(false);
        }}
        canCreateTags={props.canCreateTags}
        save={save}
        onDone={props.onDone}
      />
    );
  }

  const answered = test.data?.values.filter((value) => value.error === null).length ?? 0;
  const reply = identify.data;
  const askFailure = identify.error === null ? null : toMessage(identify.error);
  const answer =
    askFailure ??
    (reply === undefined
      ? null
      : !reply.isAnswering
        ? t('brokers.modbus.noAnswerAt', 'No answer: {{error}}', { error: reply.error ?? '' })
        : reply.claims.length === 0
          ? t(
              'brokers.modbus.answeredNobody',
              'Answered on unit {{unit}} in {{ms}} ms. No integration recognises it.',
              { unit: unitNumber, ms: reply.ms ?? 0 },
            )
          : t(
              'brokers.modbus.answeredBy',
              'Answered on unit {{unit}} in {{ms}} ms. Recognised by {{vendors}}.',
              {
                unit: unitNumber,
                ms: reply.ms ?? 0,
                vendors: reply.claims.map((each) => each.vendorName).join(', '),
              },
            ));

  return (
    <>
      <StepHead
        steps={steps}
        current={props.leading.length}
        title={t('library.addDevice.broker.modbusTitle', 'Modbus address')}
        description={t(
          'brokers.modbus.addLine',
          'Where it is, and the template that says what its registers mean.',
        )}
      />
      <fieldset disabled={identify.isPending} className="contents">
        <div className="grid gap-3.5 sm:grid-cols-[minmax(0,1fr)_7rem_6rem]">
          <TextField
            label={t('brokers.modbus.address', 'Address')}
            placeholder="192.168.1.60"
            value={host}
            className="font-mono"
            onChange={(event) => {
              setHost(event.target.value);
              identify.reset();
            }}
          />
          <TextField
            label={t('brokers.modbus.port', 'Port')}
            inputMode="numeric"
            value={port}
            error={isPortValid ? undefined : '1–65535'}
            onChange={(event) => {
              setPort(event.target.value.trim());
              identify.reset();
            }}
          />
          <TextField
            label={t('brokers.modbus.unitId', 'Unit ID')}
            inputMode="numeric"
            value={unit}
            error={isUnitValid ? undefined : '1–247'}
            onChange={(event) => {
              setUnit(event.target.value.trim());
              identify.reset();
            }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label={t('brokers.modbus.framing', 'Framing')}
            value={framing}
            onChange={(value) => {
              setFraming(value);
              identify.reset();
            }}
            options={[
              { value: 'tcp', label: 'Modbus TCP' },
              { value: 'rtu', label: t('brokers.modbus.rtuOverTcp', 'RTU over TCP') },
            ]}
          />
          <Button
            variant="ghost"
            isBusy={identify.isPending}
            disabled={target === null || identify.isPending}
            onClick={() => {
              if (target !== null) {
                identify.mutate(target);
              }
            }}
          >
            <AppIcon id="radio" size={15} />
            {t('brokers.modbus.ask', 'Ask the device')}
          </Button>
        </div>
      </fieldset>

      {reply === undefined && askFailure === null ? null : (
        <Callout
          tone={reply?.isAnswering === true ? 'success' : 'danger'}
          icon={reply?.isAnswering === true ? 'circle-check' : 'circle-x'}
          title={answer}
        >
          {reply?.isAnswering === true && reply.error !== null ? (
            <p className="text-ui-sm text-foreground-muted">{reply.error}</p>
          ) : null}
        </Callout>
      )}

      {/* Which of the two it starts on depends on whether there is a template. */}
      {isWaiting(templatesQuery) ? (
        <Loading />
      ) : (
        <RadioGroup<Way>
          label={t('brokers.modbus.readWith', 'Read with')}
          value={way}
          onChange={setWay}
          options={[
            { value: 'template', label: t('brokers.modbus.useTemplate', 'Use a template') },
            {
              value: 'new',
              label: t('brokers.modbus.newTemplateWay', 'Start a new template'),
              note: t(
                'brokers.modbus.newTemplateLine',
                'Opens the editor, reading from this device as you map it.',
              ),
            },
          ]}
        />
      )}

      {way === 'template' && !isWaiting(templatesQuery) ? (
        <Loaded query={templatesQuery}>
          {() => (
            <div className="flex flex-col gap-2">
              <SelectField
                label={t('brokers.modbus.templateLabel', 'Template')}
                value={template}
                options={[
                  ...templates
                    .filter((each) => each.vendorId === null)
                    .map((each) => ({
                      value: each.id,
                      label: each.document.name,
                      group: t('brokers.modbus.yours', 'Yours'),
                    })),
                  ...templates
                    .filter((each) => each.vendorId !== null)
                    .map((each) => ({
                      value: each.id,
                      label: each.document.name,
                      group: each.vendorName ?? each.vendorId ?? '',
                    })),
                ]}
                onChange={setTemplate}
              />
              {test.data === undefined ? null : (
                <span className="text-ui-sm text-foreground-muted">
                  {t(
                    'brokers.modbus.testRead',
                    'Test read: {{answered}} of {{total}} entities answered',
                    {
                      answered,
                      total: test.data.values.length,
                    },
                  )}
                </span>
              )}
            </div>
          )}
        </Loaded>
      ) : null}

      <StepFooter
        host={props.footer}
        onBack={props.onBack}
        note={t('brokers.modbus.readsOnly', 'Reads only until an entity writes')}
      >
        {way === 'new' ? (
          <ContinueButton
            label={t('brokers.modbus.startTemplate', 'Start the template')}
            disabled={target === null}
            onClick={() => {
              if (target === null) {
                return;
              }

              const query = new URLSearchParams({
                host: target.host,
                port: String(target.port),
                unit: String(target.unitId),
                framing: target.framing,
              });

              props.onDone();
              void navigate(`/brokers/modbus/templates/new?${query.toString()}`);
            }}
          />
        ) : (
          <ContinueButton
            disabled={target === null || template === '' || owner === undefined}
            onClick={() => {
              setDetails(true);
            }}
          />
        )}
      </StepFooter>
    </>
  );
}
