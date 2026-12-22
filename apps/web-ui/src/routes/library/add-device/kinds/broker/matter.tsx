/**
 * Matter's steps in the Add device wizard: Code, Pairing (the commissioning job), Details.
 *
 * **Code** - a device never set up (or reset), which this server pairs over its Bluetooth and puts
 * on Wi-Fi or Thread (off, with why and the way to the Bluetooth page, when the server's adapter
 * cannot connect), or one already in another app, whose share code is typed. A new device's code
 * can be scanned from its QR code where the browser gives a camera.
 *
 * **Pairing** - the job's steps and the picture of the device finding its way in. It stops on a
 * test certificate (add it anyway?), on Thread not set up (the way to Thread's page) and on Wi-Fi
 * none is saved for (the Wi-Fi fields). Shut before the device joined the fabric, the job stops,
 * as it does when the page is left; once it joined it carries on, and opening the wizard again
 * picks it up.
 *
 * Then, when the device looks like one the house already reaches another way, the offer to link
 * the two (which opens that device's page to confirm); otherwise, or kept apart, **Details**.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import type { LinkSuggestionView, MatterCommissionMode, MatterStatus } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  buttonFace,
  Callout,
  ChoiceCard,
  ChoiceCards,
  IconWell,
  Note,
  TextField,
} from '@nebulahome/ui';

import exampleQr from '@/assets/matter/example-qr.svg';
import { MatterLogo } from '@/components/brand-logos';
import { Loaded } from '@/components/loaded';
import { PasswordField } from '@/components/password-field';
import { ContinueButton, StepFooter, StepHead } from '@/components/wizard-parts';
import { translate } from '@/i18n/messages';
import { signalled } from '@/lib/signalled';
import {
  answerMatter,
  BROKER_QUERY_KEYS,
  cancelMatter,
  commissionMatter,
  fetchMatterStatus,
} from '@/library/brokers-api';
import {
  dismissLinkSuggestion,
  fetchSuggestionOfDevice,
  LINK_QUERY_KEYS,
} from '@/library/links-api';
import { AddedDetails } from '@/routes/library/add-device/kinds/broker/broker-details';
import { MatterTwin } from '@/routes/library/add-device/kinds/broker/matter-twin';
import type { BrokerFlowProps } from '@/routes/library/add-device/kinds/broker/props';
import {
  cleanCode,
  isWholeCode,
  PairingCodeField,
} from '@/routes/library/broker-matter/code-field';
import {
  joinPhaseOf,
  JoinAnimation,
  StepList,
  stepsDone,
} from '@/routes/library/broker-matter/matter-steps';
import { ScanQrButton } from '@/routes/library/broker-matter/scan-qr';
import { MutationErrors } from '@/routes/library/broker-parts';
import { devicePath } from '@/routes/library/device/device-path';

/** How often the fabric is read while the wizard is open. */
const STATUS_MS = 2000;

/** How many times the offer to link a device just added is looked for. */
const TWIN_READS = 5;

/**
 * Why a new device cannot be paired here, in words.
 *
 * @param reason - What the hub said.
 * @returns The words.
 */
function bleReasonOf(reason: NonNullable<MatterStatus['ble']>['reason']): string {
  switch (reason) {
    case 'adapter-off':
      return translate('brokers.matter.new.adapterOff', 'The server’s Bluetooth adapter is off.');
    case 'proxies-only':
      return translate(
        'brokers.matter.new.proxiesOnly',
        'Pairing needs this server’s own adapter: Bluetooth proxies cannot pair.',
      );
    case 'desktop':
      return translate(
        'brokers.matter.new.desktop',
        'Docker Desktop passes no Bluetooth through to the server.',
      );
    case 'no-adapter':
    case null:
      return translate('brokers.matter.new.noAdapter', 'This server has no Bluetooth adapter.');
  }
}

/**
 * Renders Matter's steps.
 *
 * @param props - See {@link BrokerFlowProps}.
 * @returns The current step.
 */
export function MatterFlow(props: BrokerFlowProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { footer } = props;
  const status = useQuery({
    queryKey: BROKER_QUERY_KEYS.matterStatus,
    refetchInterval: STATUS_MS,
    queryFn: signalled(fetchMatterStatus),
  });
  const job = status.data?.commissioning ?? null;
  const ble = status.data?.ble;
  const isBleAvailable = ble?.isAvailable === true;
  const [picked, setPicked] = useState<MatterCommissionMode | null>(null);
  const mode = picked ?? (isBleAvailable ? 'new' : 'shared');
  const [code, setCode] = useState('');
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');

  // The job followed: the one started here, or one still under way when the wizard opened.
  const [followed, setFollowed] = useState<string | null>(null);
  const shown =
    job !== null && (job.id === followed || job.state === 'running' || job.state === 'needs-answer')
      ? job
      : null;

  const steps = [
    ...props.leading,
    t('brokers.matter.new.code', 'Code'),
    t('brokers.matter.new.pairing', 'Pairing'),
    t('library.addDevice.stepDetails', 'Details'),
  ];
  const at = props.leading.length;

  /** Reads the job again. */
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: BROKER_QUERY_KEYS.matterStatus });
  };

  const commission = useMutation({
    /**
     * Starts adding the device.
     *
     * @param pairingCode - The code.
     * @returns The job.
     */
    mutationFn: async (pairingCode: string) => commissionMatter(pairingCode, mode),

    /**
     * Follows the job.
     *
     * @param started - The job.
     */
    onSuccess: (started) => {
      setFollowed(started.id);
      setCode('');
      refresh();
    },
  });

  const answer = useMutation({
    /**
     * Answers the question the job stopped on: a test certificate, or the Wi-Fi a new device asks
     * for.
     *
     * @param isAccepted - Whether to go on.
     * @returns The job.
     */
    mutationFn: async (isAccepted: boolean) =>
      answerMatter(
        shown?.id ?? '',
        isAccepted,
        isAccepted && shown?.question === 'needs-wifi'
          ? { ssid: ssid.trim(), password, isSaved: true }
          : undefined,
      ),

    /** Reads the job again. */
    onSettled: refresh,
  });

  // Shutting the wizard stops a job whose device has not joined the fabric yet.
  const stoppable =
    shown !== null &&
    (shown.state === 'needs-answer' || (shown.state === 'running' && shown.nodeId === null))
      ? shown.id
      : null;
  const stopsOnLeave = useRef<string | null>(null);

  useEffect(() => {
    stopsOnLeave.current = stoppable;
  });
  useEffect(
    () => () => {
      // The job as the wizard is shut, not as it was when it opened.
      const jobId = stopsOnLeave.current;

      if (jobId !== null) {
        void cancelMatter(jobId).catch(() => undefined);
      }
    },
    [],
  );

  if (shown === null) {
    return (
      <>
        <StepHead
          steps={steps}
          current={at}
          title={t('library.addDevice.broker.pairingCode', 'Pairing code')}
          {...(status.data === undefined
            ? {}
            : {
                description:
                  mode === 'new'
                    ? t('brokers.matter.new.line', 'Its setup code, from the device or its box')
                    : t(
                        'brokers.matter.add.sharedLine',
                        'In another home app: share a pairing code from there.',
                      ),
              })}
        />
        {/* Which of the two can be picked is the server's Bluetooth to say. */}
        <Loaded query={status}>
          {() => (
            <fieldset disabled={commission.isPending} className="contents">
              <ChoiceCards label={t('library.addDevice.broker.pairingCode', 'Pairing code')}>
                <ChoiceCard
                  isChosen={mode === 'new'}
                  isDisabled={!isBleAvailable}
                  onSelect={() => {
                    setPicked('new');
                  }}
                >
                  <IconWell tone="bluetooth">
                    <AppIcon id="bluetooth" size={16} />
                  </IconWell>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-ui font-medium text-foreground">
                      {t('brokers.matter.add.new', 'New device')}
                    </span>
                    <span className="text-ui-sm leading-normal text-foreground-muted">
                      {t(
                        'brokers.matter.add.newLine',
                        'Never set up, or reset. This server pairs it over Bluetooth, then it joins Wi-Fi or Thread.',
                      )}
                    </span>
                  </span>
                </ChoiceCard>
                {isBleAvailable ? null : (
                  <p className="-mt-1 flex flex-wrap items-center gap-x-2 pl-12 text-caption text-foreground-muted">
                    {bleReasonOf(ble?.reason ?? null)}
                    <Link
                      to="/brokers/bluetooth"
                      onClick={props.onDone}
                      className="font-medium text-primary hover:text-primary-hover"
                    >
                      {t('brokers.matter.add.openBluetooth', 'Open Bluetooth')}
                    </Link>
                  </p>
                )}
                <ChoiceCard
                  isChosen={mode === 'shared'}
                  onSelect={() => {
                    setPicked('shared');
                  }}
                >
                  <IconWell tone="primary">
                    <AppIcon id="qr-code" size={16} />
                  </IconWell>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-ui font-medium text-foreground">
                      {t('brokers.matter.add.shared', 'Already in another app')}
                    </span>
                    <span className="text-ui-sm leading-normal text-foreground-muted">
                      {t(
                        'brokers.matter.add.sharedLine',
                        'In another home app: share a pairing code from there.',
                      )}
                    </span>
                  </span>
                </ChoiceCard>
              </ChoiceCards>
              <PairingCodeField
                value={code}
                onChange={setCode}
                onSubmit={() => {
                  commission.mutate(cleanCode(code));
                }}
              />
              {mode === 'new' ? (
                <>
                  <ScanQrButton
                    onCode={(scanned) => {
                      setCode(cleanCode(scanned));
                    }}
                  />
                  <p className="flex items-center gap-2 text-caption text-foreground-subtle">
                    <AppIcon id="info" size={14} />
                    {t(
                      'brokers.matter.add.keepClose',
                      'Keep the device within a few metres of the server while it pairs.',
                    )}
                  </p>
                </>
              ) : (
                <div className="flex items-center gap-5 rounded-card border border-border bg-rail p-4">
                  <div
                    aria-hidden="true"
                    className="hidden shrink-0 flex-col items-center gap-2.5 rounded-card border border-border-strong bg-canvas px-4 pt-3.5 pb-3 sm:flex"
                  >
                    <span className="relative size-23">
                      <span
                        className="absolute inset-0 bg-foreground opacity-90"
                        /* eslint-disable-next-line react/forbid-dom-props -- the picture is an asset's. */
                        style={{
                          maskImage: `url(${exampleQr})`,
                          WebkitMaskImage: `url(${exampleQr})`,
                          maskSize: 'contain',
                          maskMode: 'luminance',
                        }}
                      />
                      <span className="absolute inset-0 flex items-center justify-center">
                        {/* A ring of the card's ground round the mark keeps the code's dots off it. */}
                        <span className="flex rounded-field bg-canvas p-1.5 text-foreground">
                          <MatterLogo width={24} height={24} />
                        </span>
                      </span>
                    </span>
                    <span className="font-mono text-ui tracking-wider text-foreground">
                      3497-011-2332
                    </span>
                  </div>
                  <span className="flex flex-col gap-1.5">
                    <span className="text-ui font-medium text-foreground">
                      {t('brokers.matter.add.where', 'Where to find the code')}
                    </span>
                    <span className="text-ui-sm leading-normal text-foreground-muted">
                      {t(
                        'brokers.matter.add.whereLine',
                        'It is printed under the Matter QR code, on the device or its packaging. If the device is already set up in another app, that app can create a new code for it.',
                      )}
                    </span>
                  </span>
                </div>
              )}
            </fieldset>
          )}
        </Loaded>
        <MutationErrors errors={[commission.error]} />
        <StepFooter
          host={footer}
          onBack={props.onBack}
          note={t('brokers.matter.add.footnote', 'On your network only')}
        >
          <ContinueButton
            label={t('library.addDevice.broker.pair', 'Pair')}
            disabled={!isWholeCode(code)}
            isBusy={commission.isPending}
            onClick={() => {
              commission.mutate(cleanCode(code));
            }}
          />
        </StepFooter>
      </>
    );
  }

  if (shown.state === 'succeeded' && shown.deviceId !== null) {
    return (
      <MatterAdded
        deviceId={shown.deviceId}
        steps={steps}
        footer={footer}
        canCreateTags={props.canCreateTags}
        onDone={props.onDone}
      />
    );
  }

  const question = shown.state === 'needs-answer' ? (shown.question ?? 'test-certificate') : null;
  const isAsking = question === 'test-certificate';
  const product = shown.steps.find((step) => step.id === 'found')?.detail.product ?? null;
  const cancel = (
    <Button
      variant="bare"
      isBusy={answer.isPending && !answer.variables}
      onClick={() => {
        answer.mutate(false);
      }}
    >
      {t('common.cancel', 'Cancel')}
    </Button>
  );

  return (
    <>
      <StepHead
        steps={steps}
        current={at + 1}
        title={
          question === 'needs-thread'
            ? t('library.addDevice.broker.threadNeeded', 'Thread needed')
            : question === 'needs-wifi'
              ? t('library.addDevice.broker.wifiNeeded', 'Wi-Fi needed')
              : isAsking
                ? t('library.addDevice.broker.testCertificate', 'Test certificate')
                : shown.state === 'failed'
                  ? t('library.addDevice.broker.notAdded', 'Not added')
                  : t('brokers.matter.new.pairing', 'Pairing')
        }
        description={
          isAsking
            ? t('brokers.matter.adding.paused', 'Paused before it joins the fabric')
            : product === null
              ? t('brokers.matter.adding.closeBy', 'Keep it powered and close by')
              : t(
                  'brokers.matter.adding.productCloseBy',
                  '{{product}} · keep it powered and close by',
                  { product },
                )
        }
      />
      <div className="flex flex-wrap items-center gap-7">
        <JoinAnimation phase={joinPhaseOf(shown)} done={stepsDone(shown)} />
        <div className="min-w-0 grow">
          <StepList job={shown} />
        </div>
      </div>
      {isAsking ? (
        <Callout
          tone="warning"
          icon="shield-alert"
          title={t('brokers.matter.adding.anyway', 'Add it anyway?')}
        >
          <p className="text-ui-sm leading-normal text-foreground-muted">
            {t(
              'brokers.matter.adding.anywayLine',
              'Its certificate is a test one: a development sample, or a device not certified yet. It can work well, but no one has checked it.',
            )}
          </p>
        </Callout>
      ) : null}
      {question === 'needs-thread' ? (
        <Note tone="warning">
          {t(
            'brokers.matter.new.needsThread',
            'This device uses Thread. Set up Thread first, then add it again.',
          )}
        </Note>
      ) : null}
      {question === 'needs-wifi' ? (
        <fieldset
          disabled={answer.isPending}
          className="flex min-w-0 flex-col gap-3 rounded-card border border-border px-4 py-4"
        >
          <span className="flex items-center gap-2 text-ui font-medium text-foreground">
            <AppIcon id="wifi" size={15} className="text-cyan" />
            {t('brokers.matter.new.whichWifi', 'Which Wi-Fi should it join?')}
          </span>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={t('brokers.matter.new.ssid', 'Network name')}
              value={ssid}
              autoComplete="off"
              onChange={(event) => {
                setSsid(event.target.value);
              }}
            />
            <PasswordField
              label={t('brokers.matter.new.password', 'Password')}
              value={password}
              autoComplete="off"
              hasRules={false}
              onChange={setPassword}
            />
          </div>
          <span className="text-caption text-foreground-subtle">
            {t(
              'brokers.matter.new.wifiSaved',
              'Saved for the next devices too, in Matter › Settings. Most devices need a 2.4 GHz network.',
            )}
          </span>
        </fieldset>
      ) : null}
      {shown.state === 'failed' && shown.error !== null ? (
        <Note tone="danger">{shown.error}</Note>
      ) : null}
      <MutationErrors errors={[answer.error]} />
      <StepFooter
        host={footer}
        {...(question === null && shown.state !== 'failed'
          ? {
              note:
                stoppable === null
                  ? t(
                      'brokers.matter.adding.carriesOn',
                      'You can close this: it carries on, and the device shows up when it is in.',
                    )
                  : t(
                      'brokers.matter.adding.closeStops',
                      'Closing this now stops it; once it has joined the fabric it carries on.',
                    ),
            }
          : {})}
      >
        {question === 'needs-thread' ? (
          <>
            {cancel}
            <Link
              to="/brokers/thread"
              onClick={props.onDone}
              className={buttonFace({ variant: 'primary', size: 'medium' })}
            >
              {t('brokers.matter.new.setUpThread', 'Set up Thread')}
            </Link>
          </>
        ) : question === 'needs-wifi' ? (
          <>
            {cancel}
            <ContinueButton
              disabled={ssid.trim() === ''}
              isBusy={answer.isPending && answer.variables}
              onClick={() => {
                answer.mutate(true);
              }}
            />
          </>
        ) : isAsking ? (
          <>
            {cancel}
            <ContinueButton
              label={t('brokers.matter.adding.addAnyway', 'Add it anyway')}
              icon="plus"
              isBusy={answer.isPending && answer.variables}
              onClick={() => {
                answer.mutate(true);
              }}
            />
          </>
        ) : shown.state === 'failed' ? (
          <ContinueButton
            label={t('brokers.matter.adding.tryAgain', 'Try again')}
            icon="rotate-ccw"
            onClick={() => {
              setFollowed(null);
            }}
          />
        ) : (
          <Button variant="ghost" onClick={props.onDone}>
            {t('common.close', 'Close')}
          </Button>
        )}
      </StepFooter>
    </>
  );
}

/** What the end of a job needs. */
type MatterAddedProps = {
  readonly deviceId: string;
  readonly steps: readonly string[];
  readonly footer: HTMLElement | null;
  readonly canCreateTags: boolean;
  readonly onDone: () => void;
};

/**
 * The job done: a twin found, offered to link; or, kept apart or with none, Details.
 *
 * @param props - See {@link MatterAddedProps}.
 * @returns The step.
 */
function MatterAdded(props: MatterAddedProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { deviceId, steps, footer, onDone } = props;
  const [isKept, setKept] = useState(false);
  const suggestion = useQuery<LinkSuggestionView | null>({
    queryKey: [...LINK_QUERY_KEYS.suggestionOf, deviceId],

    /**
     * Reads it again a few times: the offer is made just after the device is in the house.
     *
     * @param query - The query, with what it read last.
     * @returns How soon to read it again, or false once found or given up.
     */
    refetchInterval: (query) =>
      query.state.data === null && query.state.dataUpdateCount < TWIN_READS ? 2000 : false,

    /**
     * Reads the offer to link the device just added.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request.
     * @returns The suggestion, or null.
     */
    queryFn: async ({ signal }) => fetchSuggestionOfDevice(deviceId, signal),
  });
  const keep = useMutation({
    /**
     * Keeps the two apart: the offer is set aside.
     *
     * @param id - The suggestion.
     * @returns Once set aside.
     */
    mutationFn: async (id: string) => dismissLinkSuggestion(id, true),

    /** On to Details. */
    onSuccess: () => {
      setKept(true);
    },
  });
  const twin = suggestion.data ?? null;

  if (twin === null || isKept) {
    return (
      <AddedDetails
        deviceId={deviceId}
        steps={steps}
        footer={footer}
        canCreateTags={props.canCreateTags}
        badge={t('library.addDevice.broker.paired', 'Paired')}
        onDone={onDone}
      />
    );
  }

  return (
    <>
      <StepHead
        steps={steps}
        current={steps.length - 2}
        title={t('library.addDevice.broker.twinTitle', 'Already in the house')}
        description={t('brokers.matter.twin.line', 'Matter found a twin')}
      />
      <MatterTwin suggestion={twin} />
      <MutationErrors errors={[keep.error]} />
      <StepFooter host={footer}>
        <Button
          variant="bare"
          isBusy={keep.isPending}
          onClick={() => {
            keep.mutate(twin.id);
          }}
        >
          {t('brokers.matter.twin.keep', 'Keep them separate')}
        </Button>
        <Button
          onClick={() => {
            onDone();
            void navigate(`${devicePath(twin.device.id)}?link=${encodeURIComponent(twin.twin.id)}`);
          }}
        >
          <AppIcon id="link-2" size={15} />
          {t('brokers.matter.twin.link', 'Link them…')}
        </Button>
      </StepFooter>
    </>
  );
}
