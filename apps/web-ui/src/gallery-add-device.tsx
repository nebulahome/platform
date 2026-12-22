/**
 * The Add device wizard in the gallery (ROOT PLAN_INTEGRATIONS_V2.md F0 boards AD-*): each state a
 * board draws, side by side, made of the wizard's own parts with sample data. The flows that lead
 * from one state to the next are the components' tests; these are for the eye.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import {
  integrationIdSchema,
  type ConnectionView,
  type DiscoveredDevice,
  type IntegrationKind,
  type IntegrationVendorView,
  type PairingStep,
  type SetupField,
} from '@nebulahome/contracts';
import { AppIcon, Button, IconButton, ModalActions } from '@nebulahome/ui';

import { ContinueButton, StepHead } from '@/components/wizard-parts';
import { ApiError } from '@/lib/api-error';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { AccountStep } from '@/routes/library/add-device/account-step';
import { AddDeviceWizard } from '@/routes/library/add-device/add-device-wizard';
import { ConnectionFields } from '@/routes/library/add-device/connection-fields';
import {
  DetailsStep,
  initialDetails,
  modelsOf,
  type Details,
} from '@/routes/library/add-device/details-step';
import { EditConnectionDialog } from '@/routes/library/add-device/edit-connection-dialog';
import { OptionRows } from '@/routes/library/add-device/option-rows';
import { AlreadyAdded, NoAnswer, TwinChoice } from '@/routes/library/add-device/outcomes';
import { DeviceSummary } from '@/routes/library/add-device/wizard-parts';
import { DeviceDialog, type DeviceDialogTarget } from '@/routes/library/device-dialog';
import { DeviceIcon } from '@/routes/library/device-icon';
import { PairingSteps } from '@/routes/library/pairing/pairing-steps';
import type { Pairing, PairingStage } from '@/routes/library/pairing/use-pairing';
import { useTrustPrompt } from '@/routes/library/trust-prompt';
import { VendorLogo } from '@/routes/library/vendor-logo';
import { aConnection, aDevice, aDeviceWay, anArea, aTag, aVendor } from '@/testing/fixtures';

/** The address and the password, as the platform spells them out. */
const LAN_FIELDS: SetupField[] = [
  { key: 'host', use: 'host', type: 'text', label: 'Address', isRequired: true, maxLength: 255 },
  {
    key: 'password',
    use: 'password',
    type: 'secret',
    label: 'Password',
    isRequired: false,
    maxLength: 512,
  },
];

/** A plug with two options, which fold into Details. */
const PLUG: IntegrationKind = {
  id: 'shelly/plug',
  vendorId: 'shelly',
  driverId: 'plug',
  name: 'Plug',
  transport: 'shelly/rpc',
  models: ['Plug S Gen3', 'Plus Plug S', 'H&T Gen3', 'Plus H&T', 'H&T'],
  modelSeries: {
    'H&T Gen3': 'Gen3 · battery',
    'Plus H&T': 'Plus · battery or USB',
    'H&T': 'First generation · battery',
  },
  defaultIcon: 'plug',
  options: {
    constants: {},
    fields: [
      {
        key: 'led',
        type: 'choice',
        label: 'Status light',
        help: 'The ring around the socket.',
        isRequired: false,
        choices: [
          { value: 'power', label: 'Shows power' },
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ],
        default: 'power',
      },
      {
        key: 'restore',
        type: 'choice',
        label: 'After a power cut',
        help: 'What the plug does when the power comes back.',
        isRequired: false,
        choices: [
          { value: 'off', label: 'Off' },
          { value: 'on', label: 'On' },
          { value: 'last', label: 'As before' },
        ],
        default: 'last',
      },
    ],
  },
};

/** An inverter with more than four options, some advanced. */
const INVERTER: IntegrationKind = {
  id: 'solax-power/inverter',
  vendorId: 'solax-power',
  driverId: 'inverter',
  name: 'Inverter',
  transport: 'solax-power/modbus',
  models: ['X3 Hybrid G4'],
  defaultIcon: 'zap',
  options: {
    constants: {},
    fields: [
      {
        key: 'pollInterval',
        type: 'number',
        label: 'Update every',
        help: 'How often Nebula reads the inverter.',
        isRequired: false,
        isInteger: true,
        min: 1,
        max: 600,
        unit: 'seconds',
        default: 2,
        warnBelow: 5,
        warning: 'More often than every 5 seconds loads the inverter and the network.',
      },
      {
        key: 'family',
        type: 'choice',
        label: 'Inverter family',
        help: 'Auto reads it from the inverter.',
        isRequired: false,
        choices: [
          { value: 'auto', label: 'Auto' },
          { value: 'x1', label: 'X1 hybrid' },
          { value: 'x3', label: 'X3 hybrid' },
          { value: 'retrofit', label: 'Retrofit' },
        ],
        default: 'auto',
      },
      {
        key: 'battery',
        type: 'boolean',
        label: 'Battery',
        help: 'Battery readings and the charge mode.',
        isRequired: false,
        default: true,
      },
      {
        key: 'eps',
        type: 'boolean',
        label: 'EPS output',
        help: 'Readings of the backup output.',
        isRequired: false,
        default: false,
      },
      {
        key: 'exportLimit',
        type: 'number',
        label: 'Export limit',
        help: 'The most the house sends to the grid.',
        isRequired: false,
        isInteger: true,
        unit: 'W',
        default: 6000,
      },
      {
        key: 'gap',
        type: 'number',
        label: 'Wait between requests',
        help: 'Some Modbus adapters drop requests sent too close together.',
        isRequired: false,
        isInteger: true,
        unit: 'ms',
        default: 100,
        isAdvanced: true,
      },
      {
        key: 'clock',
        type: 'boolean',
        label: 'Set the inverter clock',
        help: 'Every night, to the hub’s time.',
        isRequired: false,
        default: true,
        isAdvanced: true,
      },
    ],
  },
};

/** Shelly: the local network and Matter. */
const SHELLY: IntegrationVendorView = aVendor({
  drivers: [PLUG],
  connections: [
    aConnection({ fields: LAN_FIELDS, driverIds: ['plug'] }),
    aConnection({
      id: 'matter',
      kind: 'broker',
      broker: 'matter',
      fields: [],
      transports: ['matter'],
    }),
  ],
});
const LAN: ConnectionView = SHELLY.connections[0] ?? aConnection();

/** SwitchBot: a cloud, Bluetooth and Matter. */
const SWITCHBOT: IntegrationVendorView = aVendor({
  id: 'switchbot',
  name: 'SwitchBot',
  color: '#E2231A',
  account: {
    name: 'SwitchBot account',
    help: 'With its token and secret from the SwitchBot app.',
    fields: { constants: {}, fields: [] },
    identity: 'token',
  },
  accounts: [
    {
      vendorId: 'switchbot',
      id: 'bobby',
      label: 'bobby@casa.lan',
      status: 'connected',
      lastError: null,
      connectedAt: new Date(),
      updatedAt: new Date(),
    },
    {
      vendorId: 'switchbot',
      id: 'anna',
      label: 'anna@casa.lan',
      status: 'connected',
      lastError: null,
      connectedAt: new Date(),
      updatedAt: new Date(),
    },
  ],
  connections: [
    aConnection({
      id: 'cloud',
      kind: 'cloud',
      name: 'SwitchBot account',
      fields: [],
      account: 'required',
      adoption: 'automatic',
    }),
    aConnection({ id: 'bluetooth', kind: 'broker', broker: 'bluetooth', fields: [] }),
    aConnection({ id: 'matter', kind: 'broker', broker: 'matter', fields: [] }),
  ],
});

/** SolaX: one driver over two connections, and a charger. */
const SOLAX: IntegrationVendorView = aVendor({
  id: 'solax-power',
  name: 'SolaX',
  color: '#F5A623',
  drivers: [INVERTER],
  connections: [
    aConnection({ id: 'modbus', name: 'Modbus TCP', driverIds: ['inverter'] }),
    aConnection({ id: 'dongle', name: 'Pocket Wi-Fi dongle' }),
    aConnection({ id: 'charger', name: 'EV charger' }),
  ],
});

/** Devices heard on the network: the Address suggestions. */
const HEARD: DiscoveredDevice[] = (
  [
    ['Plug S Gen3', '192.168.1.66', 0],
    ['Plus 1 Mini Gen3', '192.168.1.71', 60],
    ['Plus Plug S', '192.168.1.64', 70],
    ['2PM Gen3', '192.168.1.82', 90],
  ] as const
).map(([model, address, ago], index) =>
  candidate({
    id: `${String(index).padStart(2, '0')}aa11bb22cc33dd`,
    model,
    address,
    origin: 'listen',
    isListed: true,
    lastSeenAt: new Date(Date.now() - ago * 1000),
  }),
);

/**
 * A recognised device.
 *
 * @param overrides - What differs.
 * @returns The candidate.
 */
function candidate(overrides: Partial<DiscoveredDevice> = {}): DiscoveredDevice {
  return {
    id: 'aa11bb22cc33dd44',
    vendorId: 'shelly',
    driverId: 'plug',
    kind: 'shelly/plug',
    source: null,
    address: '192.168.1.66',
    externalId: 'shellyplugsg3-34cdb0127a4e',
    name: null,
    model: 'Plug S Gen3',
    modelChoices: ['Plug S Gen3'],
    modelCode: 'S3PL-00112EU',
    swVersion: '1.4.4',
    transportConfig: {},
    adoption: 'owner',
    movedFrom: null,
    mac: '34:CD:B0:12:7A:4E',
    notes: [],
    isDismissed: false,
    dismissedAt: null,
    origin: 'typed',
    connectionId: 'lan',
    twinOf: null,
    existingDevice: null,
    isListed: false,
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
    ...overrides,
  };
}

/** Does nothing: the samples stand still. */
function nothing(): void {
  // Nothing to do.
}

/**
 * A flow standing still at one stage, for the eye.
 *
 * @param stage - Where it stands.
 * @param answers - What is typed in its question.
 * @returns The flow.
 */
function still(stage: PairingStage, answers: Record<string, string> = {}): Pairing {
  return {
    stage,
    answers,
    errors: {},
    problem: null,
    isBusy: false,
    busyAction: null,
    begin: nothing,
    changeAnswer: nothing,
    answer: nothing,
    act: nothing,
    reset: nothing,
    follow: nothing,
  };
}

/**
 * The cache the samples read: no devices yet, the heard ones, two rooms and two tags.
 *
 * @returns The cache.
 */
function wizardCache(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(LIBRARY_QUERY_KEYS.devices, [
    aDevice({ id: 'shelly-coffee', name: 'Coffee machine' }),
  ]);
  client.setQueryData(LIBRARY_QUERY_KEYS.discovered, HEARD);
  client.setQueryData(LIBRARY_QUERY_KEYS.areas, [
    anArea('home', 'house', null),
    anArea('ground_floor', 'floor', 'home'),
    anArea('utility', 'room', 'ground_floor', { name: 'Utility' }),
    anArea('kitchen', 'room', 'ground_floor', { name: 'Kitchen' }),
  ]);
  client.setQueryData(LIBRARY_QUERY_KEYS.tags, [
    aTag('energy', { name: 'Energy' }),
    aTag('laundry', { name: 'Laundry' }),
  ]);

  return client;
}

/** What a frame needs. */
type FrameProps = {
  /** What the board calls this state. */
  readonly caption: string;
  readonly vendor: IntegrationVendorView;
  readonly title?: string;

  /** The step: given the footer to put its buttons in. */
  readonly children: (footer: HTMLElement | null) => ReactNode;

  /** The footer's buttons, when the step draws none itself. */
  readonly footer?: ReactNode;
};

/**
 * One state of the wizard, framed as its dialog: the vendor's mark and title, the step, the footer.
 *
 * @param props - See {@link FrameProps}.
 * @returns The frame.
 */
function Frame(props: FrameProps) {
  const [footer, setFooter] = useState<HTMLElement | null>(null);

  return (
    <figure className="flex w-[30rem] max-w-full flex-col gap-2">
      <figcaption className="font-mono text-mono-caption tracking-wide text-foreground-subtle uppercase">
        {props.caption}
      </figcaption>
      <div className="flex flex-col overflow-hidden rounded-card border border-border bg-surface shadow-lg">
        <header className="flex items-center gap-3.5 border-b border-border px-6 py-5">
          <VendorLogo vendor={props.vendor} size={40} />
          <h2 className="grow truncate text-headline-sm font-medium">
            {props.title ?? `Add a ${props.vendor.name} device`}
          </h2>
          <IconButton label="Close" onClick={() => undefined}>
            <AppIcon id="x" size={16} />
          </IconButton>
        </header>
        <div className="flex flex-col gap-5 px-6 py-5.5">{props.children(footer)}</div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-6 py-3.5">
          <div ref={setFooter} className="contents" />
          {props.footer === undefined ? null : (
            <ModalActions
              start={
                <Button variant="ghost">
                  <AppIcon id="chevron-left" size={15} />
                  Back
                </Button>
              }
            >
              {props.footer}
            </ModalActions>
          )}
        </footer>
      </div>
    </figure>
  );
}

/**
 * Details of a recognised plug, with its options folded.
 *
 * @param props - Whether the model is asked, and the badge.
 * @param props.needsModel - Added anyway: the model is asked.
 * @param props.badge - "Recognised", "Found".
 * @returns Details.
 */
function DetailsSample(props: { readonly needsModel?: boolean; readonly badge?: string }) {
  const isAnyway = props.needsModel === true;
  const found = isAnyway ? null : candidate();
  const [details, setDetails] = useState<Details>(() => ({
    ...initialDetails(found, PLUG),
    name: isAnyway ? '' : 'Dryer plug',
    model: isAnyway ? 'h&t' : 'Plug S Gen3',
    areaId: 'utility',
  }));

  return (
    <DetailsStep
      vendor={SHELLY}
      models={modelsOf(SHELLY, LAN)}
      {...(found === null
        ? {}
        : {
            summary: (
              <DeviceSummary
                icon={<DeviceIcon icon={undefined} size={18} />}
                title="Shelly Plug S Gen3"
                facts={['192.168.1.66', '34:CD:B0:12:7A:4E', 'firmware 1.4.4']}
                badge={props.badge ?? 'Recognised'}
              />
            ),
          })}
      details={details}
      onChange={(next) => {
        setDetails((current) => ({ ...current, ...next }));
      }}
      errors={{ options: {} }}
      needsModel={isAnyway}
      options={isAnyway ? undefined : PLUG.options}
      canCreateTags={false}
    />
  );
}

/** An `ask` for a password. */
const ASK: PairingStage = {
  kind: 'ask',
  flowId: '5f1d7f3c-2f7a-4f43-9a1e-0b6b3f0a8c11',
  message: 'The plug is protected by the password set in the Shelly app.',
  group: {
    constants: {},
    fields: [
      { key: 'password', type: 'secret', label: 'Password', isRequired: true, maxLength: 512 },
    ],
  },
  actions: [],
};

/** An `ask` for a code a cloud emailed, which may send another. */
const ASK_CODE: PairingStage = {
  kind: 'ask',
  flowId: '5f1d7f3c-2f7a-4f43-9a1e-0b6b3f0a8c14',
  message: 'A verification code is needed: check your email or phone.',
  group: {
    constants: {},
    fields: [
      { key: 'code', type: 'text', label: 'Verification code', isRequired: true, maxLength: 16 },
    ],
  },
  actions: [{ id: 'resend', label: 'Send a new code' }],
};

/** An `ask` for a Gen1 user and password. */
const ASK_GEN1: PairingStage = {
  kind: 'ask',
  flowId: '5f1d7f3c-2f7a-4f43-9a1e-0b6b3f0a8c12',
  message: 'User and password needed: Shelly 1, first generation.',
  group: {
    constants: {},
    fields: [
      {
        key: 'username',
        type: 'text',
        label: 'User',
        isRequired: true,
        maxLength: 128,
        default: 'admin',
      },
      { key: 'password', type: 'secret', label: 'Password', isRequired: true, maxLength: 512 },
    ],
  },
  actions: [],
};

/** A `link`: the bridge button. */
const LINK: PairingStage = {
  kind: 'link',
  flowId: '5f1d7f3c-2f7a-4f43-9a1e-0b6b3f0a8c13',
  message: 'Press the round button on top of the bridge. Nebula notices on its own.',
  url: undefined,
  code: undefined,
  pollMs: 2000,
};

/** A change of connection, saved; and one refused. */
const SAVED: PairingStep = {
  kind: 'connected',
  result: { type: 'updated', deviceId: 'shelly-coffee', values: {} },
};
const REFUSED: PairingStep = {
  kind: 'failed',
  message: 'A different device answers here: Bedroom H&T (H&T Gen3). Nothing was changed.',
  field: 'host',
  canAddAnyway: false,
};

/**
 * The wizard's boards, state by state.
 *
 * @returns The samples.
 */
export function AddDeviceGallery() {
  const [client] = useState(wizardCache);
  const [open, setOpen] = useState<'shelly' | 'switchbot' | 'solax' | 'saved' | 'refused' | null>(
    null,
  );
  const [settings, setSettings] = useState<string | null>(null);
  const [twin, setTwin] = useState(true);
  const [draft, setDraft] = useState<Record<string, string | boolean>>({ host: '' });
  const [options, setOptions] = useState<Record<string, string | boolean>>({
    pollInterval: '2',
    family: 'auto',
    battery: true,
    eps: false,
    exportLimit: '6000',
    gap: '100',
    clock: true,
  });
  const coffee = aDevice({
    id: 'shelly-coffee',
    name: 'Coffee machine',
    model: 'Plug S Gen3',
    connectionId: 'lan',
    transportConfig: { host: '192.168.1.61' },
  });
  // The settings of every kind of device: what they ask depends on it.
  const settingsOf: Readonly<Record<string, DeviceDialogTarget>> = {
    plug: {
      vendor: SHELLY,
      device: {
        ...coffee,
        kind: 'shelly/plug',
        vendorId: 'shelly',
        name: 'Coffee machine in the kitchen on the ground floor',
        id: integrationIdSchema.parse('shelly-coffee-machine-in-the-kitchen-on-the-ground-floor'),
      },
    },
    'plug without an icon or a model': {
      vendor: SHELLY,
      device: { ...coffee, kind: 'shelly/plug', vendorId: 'shelly', icon: null, model: null },
    },
    inverter: {
      vendor: SOLAX,
      device: aDevice({
        id: 'solax-power-roof',
        name: 'Roof inverter',
        kind: 'solax-power/inverter',
        vendorId: 'solax-power',
        model: 'X3 Hybrid G4',
      }),
    },
    'linked plug': {
      vendor: SHELLY,
      device: {
        ...coffee,
        linked: {
          preferred: integrationIdSchema.parse('shelly-coffee'),
          ways: [aDeviceWay('shelly-coffee', 'shelly'), aDeviceWay('matter-coffee', 'matter')],
        },
      },
    },
    'the system': {
      vendor: undefined,
      device: aDevice({ id: 'system', name: 'This machine', origin: 'system', model: null }),
    },
  };

  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <div className="flex flex-col gap-8">
          <div className="flex flex-wrap gap-2">
            {(['shelly', 'switchbot', 'solax'] as const).map((which) => (
              <Button
                key={which}
                variant="ghost"
                onClick={() => {
                  setOpen(which);
                }}
              >
                Open the wizard: {which}
              </Button>
            ))}
            <Button
              variant="ghost"
              onClick={() => {
                setOpen('saved');
              }}
            >
              Change connection: saved
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen('refused');
              }}
            >
              Change connection: another device
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            {Object.keys(settingsOf).map((which) => (
              <Button
                key={which}
                variant="ghost"
                onClick={() => {
                  setSettings(which);
                }}
              >
                Settings: {which}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <Frame caption="2 · Address" vendor={SHELLY}>
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={1}
                    title="Network address"
                    description="Where the device answers on your network and, if you set one, its password."
                  />
                  <ConnectionFields
                    vendor={SHELLY}
                    connection={LAN}
                    draft={draft}
                    errors={{}}
                    onChange={(key, value) => {
                      setDraft((current) => ({ ...current, [key]: value }));
                    }}
                    fromAccount={{}}
                    onFromAccountChange={() => undefined}
                    hasSuggestions
                  />
                </>
              )}
            </Frame>
            <Frame
              caption="2 · Recognising"
              vendor={SHELLY}
              footer={<ContinueButton onClick={() => undefined} isBusy />}
            >
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={1}
                    title="Network address"
                    description="Nebula is asking 192.168.1.66 what it is."
                  />
                  <fieldset disabled className="contents">
                    <ConnectionFields
                      vendor={SHELLY}
                      connection={LAN}
                      draft={{ host: '192.168.1.66' }}
                      errors={{}}
                      onChange={() => undefined}
                      fromAccount={{}}
                      onFromAccountChange={() => undefined}
                      hasSuggestions
                    />
                  </fieldset>
                </>
              )}
            </Frame>
            <Frame caption="2 · Password required" vendor={SHELLY}>
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={1}
                    title="Password needed"
                  />
                  <PairingSteps
                    pairing={still(ASK, { password: 'hunter22' })}
                    reached="192.168.1.66"
                  />
                </>
              )}
            </Frame>
            <Frame
              caption="3 · Details"
              vendor={SHELLY}
              footer={<ContinueButton onClick={() => undefined} label="Add device" icon="plus" />}
            >
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={2}
                    title="Name and room"
                    description="You can change all of this later."
                  />
                  <DetailsSample />
                </>
              )}
            </Frame>
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <Frame caption="Already added" vendor={SHELLY}>
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={1}
                    title="Already added"
                    description="192.168.1.61 is Coffee machine, added before. Try another address, or open it."
                  />
                  <AlreadyAdded
                    candidate={candidate({
                      address: '192.168.1.61',
                      existingDevice: { deviceId: 'shelly-coffee', name: 'Coffee machine' },
                    })}
                  />
                </>
              )}
            </Frame>
            <Frame caption="Already in the house another way" vendor={SHELLY}>
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={1}
                    title="Already in the house another way"
                    description="The Pro 1PM at 192.168.1.40 is Living room ceiling."
                  />
                  <TwinChoice
                    candidate={candidate({
                      model: 'Pro 1PM',
                      mac: '34:CD:B0:0A:11:F2',
                      twinOf: { deviceId: 'matter-ceiling', name: 'Living room ceiling' },
                    })}
                    isSecondWay={twin}
                    onChange={setTwin}
                  />
                </>
              )}
            </Frame>
            <Frame caption="No answer" vendor={SHELLY}>
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={1}
                    title="No answer"
                    description="Nothing answered at 192.168.1.58."
                  />
                  <NoAnswer
                    isBusy={false}
                    onTryAgain={() => undefined}
                    onAddAnyway={() => undefined}
                  />
                </>
              )}
            </Frame>
            <Frame
              caption="Added anyway · the model"
              vendor={SHELLY}
              footer={<ContinueButton onClick={() => undefined} label="Add device" icon="plus" />}
            >
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={2}
                    title="Model and name"
                    description="Added without an answer. It is recognised as soon as it answers."
                  />
                  <DetailsSample needsModel />
                </>
              )}
            </Frame>
            <Frame caption="More credentials" vendor={SHELLY}>
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details']}
                    current={1}
                    title="User and password needed"
                  />
                  <PairingSteps
                    pairing={still(ASK_GEN1, { username: 'admin' })}
                    reached="192.168.1.35"
                  />
                </>
              )}
            </Frame>
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <Frame
              caption="Gateway · press the button"
              vendor={aVendor({ id: 'philips-hue', name: 'Philips Hue' })}
            >
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Bridge', 'Details', 'Devices']}
                    current={1}
                    title="Waiting for the device"
                  />
                  <PairingSteps pairing={still(LINK)} reached="192.168.1.20" />
                </>
              )}
            </Frame>
            <Frame caption="Cloud · the account" vendor={SWITCHBOT} title="Add SwitchBot devices">
              {(footer) => (
                <AccountStep
                  vendor={SWITCHBOT}
                  isOptional={false}
                  head={{
                    steps: ['Connection', 'Account', 'Devices'],
                    current: 1,
                    title: 'SwitchBot account',
                    description:
                      'Every device on the account is added. Turn off the ones you don’t need later.',
                  }}
                  footer={footer}
                  onContinue={() => undefined}
                />
              )}
            </Frame>
            <Frame
              caption="Cloud · a code emailed"
              vendor={SWITCHBOT}
              title="Add SwitchBot devices"
            >
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Account', 'Devices']}
                    current={1}
                    title="SwitchBot account"
                  />
                  <PairingSteps pairing={still(ASK_CODE)} />
                </>
              )}
            </Frame>
            <Frame
              caption="Found tab · adopt"
              vendor={SHELLY}
              footer={<ContinueButton onClick={() => undefined} label="Add device" icon="plus" />}
            >
              {() => (
                <>
                  <StepHead
                    steps={['Found', 'Details']}
                    current={1}
                    title="Name and room"
                    description="You can change all of this later."
                  />
                  <DetailsSample badge="Found" />
                </>
              )}
            </Frame>
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <Frame
              caption="More than 4 · their own step"
              vendor={SOLAX}
              footer={<ContinueButton onClick={() => undefined} label="Add device" icon="plus" />}
            >
              {() => (
                <>
                  <StepHead
                    steps={['Connection', 'Address', 'Details', 'Options']}
                    current={3}
                    title="Options"
                    description="Each option has a default; change only what you need."
                  />
                  <OptionRows
                    group={INVERTER.options}
                    draft={options}
                    errors={{}}
                    onChange={(key, value) => {
                      setOptions((current) => ({ ...current, [key]: value }));
                    }}
                  />
                </>
              )}
            </Frame>
          </div>
        </div>

        <AddDeviceWizard
          key={open ?? 'shut'}
          vendor={
            open === 'shelly'
              ? SHELLY
              : open === 'switchbot'
                ? SWITCHBOT
                : open === 'solax'
                  ? SOLAX
                  : null
          }
          canCreateTags={false}
          onClose={() => {
            setOpen(null);
          }}
        />
        <DeviceDialog
          key={settings ?? 'settings-shut'}
          target={settings === null ? null : (settingsOf[settings] ?? null)}
          onClose={() => {
            setSettings(null);
          }}
          onSaved={() => {
            setSettings(null);
          }}
        />
        <EditConnectionDialog
          key={open === 'saved' || open === 'refused' ? open : 'edit-shut'}
          device={open === 'saved' || open === 'refused' ? coffee : null}
          vendor={SHELLY}
          connection={LAN}
          {...(open === 'saved'
            ? { step: SAVED, values: { host: '192.168.1.75' } }
            : open === 'refused'
              ? { step: REFUSED, values: { host: '192.168.1.52' } }
              : {})}
          onClose={() => {
            setOpen(null);
          }}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** Refusals as the API words them, for each thing the question may be about. */
const TRUST_SAMPLES = [
  {
    label: 'First install',
    subject: { kind: 'integration', id: 'acme', name: 'Acme', isUpdate: false },
    details: { reasons: ['code', 'cards'], version: '1.3.0' },
  },
  {
    label: 'Update that adds a card',
    subject: { kind: 'integration', id: 'acme', name: 'Acme', isUpdate: true },
    details: { reasons: ['cards'], version: '1.3.0' },
  },
  {
    label: 'Package with another',
    subject: { kind: 'package', id: 'acme', name: 'Acme', isUpdate: false },
    details: {
      reasons: ['code'],
      version: '1.3.0',
      packages: [
        { id: 'acme', name: 'Acme' },
        { id: 'maps', name: 'Maps' },
      ],
    },
  },
  {
    label: 'Official package that needs one',
    subject: { kind: 'package', id: 'weather', name: 'Weather', isUpdate: false },
    details: { reasons: ['code'], version: '1.3.0', packages: [{ id: 'maps', name: 'Maps' }] },
  },
] as const;

/**
 * The trust question: a first install of code, an update that adds a card, a package that brings
 * another in, and an official one that needs one nobody reviewed.
 *
 * @returns The sample.
 */
export function TrustPromptSample() {
  const trust = useTrustPrompt();

  return (
    <div className="flex flex-wrap gap-2">
      {TRUST_SAMPLES.map(({ label, subject, details }) => (
        <Button
          key={label}
          variant="ghost"
          onClick={() => {
            trust.ask(
              new ApiError({
                code: 'CONFLICT',
                status: 409,
                message: 'Refused',
                details: { reason: 'trust-required', ...details },
              }),
              { ...subject, publisher: 'acme-labs' },
              () => undefined,
            );
          }}
        >
          {label}
        </Button>
      ))}
      {trust.prompt}
    </div>
  );
}
