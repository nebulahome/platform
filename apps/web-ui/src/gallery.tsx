/**
 * Every shared component, every variant, both themes, on one page.
 *
 * Served by `gallery.html` in development and absent from the build. It is not a route: the
 * application's router is about a home, and a page about the design system is not part of it.
 *
 * What it is for is the thing a design system otherwise has no answer to - somebody changes the
 * badge, and the six settings panels that use it are not open. Here they all are, next to each
 * other, in both themes, so the change is looked at before it lands.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';

import {
  composeEntityId,
  TAG_COLORS,
  type ApiPackage,
  type IntegrationKind,
  type IntegrationVendorView,
  type TagColor,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  Callout,
  CapabilityChip,
  Card,
  CardHead,
  Chip,
  ChoiceCard,
  ChoiceCards,
  ColorSwatches,
  ConfirmDialog,
  CopyButton,
  CountTag,
  DataTable,
  ContextMenu,
  DetailHero,
  DetailPlaceholder,
  DeviceTag,
  EmptyNote,
  Facet,
  FactGrid,
  FilterChips,
  FormMessage,
  GroupLabel,
  HealthCard,
  HealthStrip,
  HERO_BACK,
  HeroFact,
  HeroMark,
  HoldButton,
  IconButton,
  IconWell,
  laneClass,
  Kbd,
  ListRow,
  Loading,
  MenuButton,
  Modal,
  ModalMark,
  NoMatches,
  Note,
  OverflowMenu,
  Panel,
  PanelNote,
  PanelRow,
  Pill,
  RadioGroup,
  Refusal,
  ROW_LIST_MORE,
  RowList,
  SaveBar,
  SearchField,
  Section as KitSection,
  SegmentBar,
  Segmented,
  SelectField,
  ShowOnly,
  SignalBars,
  Slider,
  Snippet,
  SortHeader,
  Spinner,
  StatusFacet,
  Stepper,
  Switch,
  TableFooter,
  Tabs,
  TagChip,
  TextField,
  toast,
  Toaster,
  ToggleChip,
  type BadgeTone,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { LogViewer } from '@/components/log-viewer';
import { PasswordField } from '@/components/password-field';
import { Sidebar } from '@/components/sidebar';
import { CONTAINER_QUERY_KEYS } from '@/containers/api';
import { PACKAGE_QUERY_KEYS } from '@/extensions/api';
import { AddDeviceGallery, TrustPromptSample } from '@/gallery-add-device';
import { AppWindowsSample } from '@/gallery-app-windows';
import * as Areas from '@/gallery-areas';
import * as AutomationKit from '@/gallery-automation-kit';
import { BackupGallery } from '@/gallery-backup';
import { BrokerGallery } from '@/gallery-brokers';
import { CatalogueSample } from '@/gallery-catalogue';
import { FirewallSample, FirewallTilesSample } from '@/gallery-firewall';
import { FloatingSample } from '@/gallery-floating';
import { IntegrationCardsGallery } from '@/gallery-integration-cards';
import { AuditGallery, LogSettingsGallery, LogsGallery } from '@/gallery-logs';
import * as PickerKit from '@/gallery-picker-kit';
import {
  TagFieldSamples,
  TagFormSamples,
  TagsDialogSamples,
  TagsPageSample,
  TagTileSamples,
} from '@/gallery-tags';
import { useRevealHighlight } from '@/lib/use-reveal-highlight';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { AuthLayout } from '@/routes/auth-layout';
import { EnergyCard } from '@/routes/dashboard/cards/energy/energy-card';
import { FirstRun, useFirstRunFrame } from '@/routes/first-run';
import { useFirstRun, type FirstRunState } from '@/routes/first-run/store';
import { AliasFormulaField } from '@/routes/library/alias-formula-field';
import { rowsOf } from '@/routes/library/broker-matter/matter-rows';
import { JoinAnimation } from '@/routes/library/broker-matter/matter-steps';
import { NetworkGraph } from '@/routes/library/broker-matter/network-graph';
import { ModbusTemplatePage } from '@/routes/library/broker-modbus/template-editor/template-page';
import { ModbusBrokerPage } from '@/routes/library/broker-modbus-page';
import { DeviceDialog } from '@/routes/library/device-dialog';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { EntityField } from '@/routes/library/entity-field';
import { WaysTag } from '@/routes/library/transport-marks';
import { ListenerCallout, PassedOverPanel } from '@/routes/library/vendor-hearing';
import { PairingButton, PairingPanel, type PairingState } from '@/routes/library/vendor-pairing';
import { SoftwareSettings } from '@/routes/settings/software-settings';
import { SAMPLE_OWNER } from '@/testing/backup-samples';
import { energySample, energySampleCache } from '@/testing/energy-samples';
import { aDevice, anArea, anEntity, aTag } from '@/testing/fixtures';
import {
  matterSampleCache,
  MATTER_SAMPLE_DEVICES,
  MATTER_SAMPLE_NETWORK,
  MATTER_SAMPLE_NODES,
} from '@/testing/matter-samples';
import { MODBUS_SAMPLE_RELAY_ID, modbusSampleCache } from '@/testing/modbus-samples';
import { aPackage } from '@/testing/package-fixtures';
import { softwareSampleCache } from '@/testing/software-samples';

import { AliasListSamples, AliasPageSamples } from './gallery-aliases';
import {
  AutomationEditorSample,
  AutomationsListSample,
  AutomationsListStatesSample,
  EmptyLibrarySample,
  EveryBlockEditorSample,
  SceneEditorSample,
} from './gallery-automations';
import { DeviceParentingSamples } from './gallery-parenting';
import { TargetsSamples } from './gallery-targets';

import './styles/globals.css';

/**
 * A house to pick from, for the picker section: two floors, three rooms, a device with many
 * entities and one with few, an alias and something in no room. Laid into a query cache that
 * never goes stale, so the picker reads it without a session.
 *
 * @returns The cache, filled.
 */
function housePickerCache(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const meter = aDevice({ id: 'shelly-em', name: 'Energy meter' });
  const lamp = aDevice({ id: 'govee-desk', name: 'Desk lamp' });
  const energyTag = aTag('energy', { name: 'Energy', color: 'amber', icon: 'zap' });
  const nightTag = aTag('night', { name: 'Night lights', color: 'indigo', icon: 'moon' });
  const entities = [
    ...['Power', 'Voltage', 'Current', 'Energy', 'Frequency', 'Power factor'].map((name) =>
      anEntity({
        entityId: `sensor.em_${name.toLowerCase().replaceAll(' ', '_')}`,
        name,
        source: 'shelly-em',
        areaKey: 'kitchen',
        areaName: 'Kitchen',
        deviceClass: name.toLowerCase().replaceAll(' ', '_'),
        tagIds: [energyTag.id],
        capabilities: [{ capability: 'sensor_numeric', params: {} }],
        state: { sensor_numeric: { value: 230 } },
      }),
    ),
    anEntity({
      entityId: 'light.desk',
      name: 'Desk lamp',
      source: 'govee-desk',
      areaKey: 'study',
      areaName: 'Study',
      tagIds: [nightTag.id],
      capabilities: [
        { capability: 'on_off', params: {} },
        { capability: 'level', params: {} },
      ],
      state: { on_off: { isOn: true }, level: { level: 60 } },
    }),
    anEntity({
      entityId: 'alias.average_temperature',
      name: 'Average temperature',
      source: 'derived',
      areaKey: 'hall',
      areaName: 'Hall',
      deviceClass: 'temperature',
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
      state: { sensor_numeric: { value: 21.4 } },
    }),
    anEntity({ entityId: 'switch.garage_relay', name: 'Garage relay' }),
  ];

  client.setQueryData(LIBRARY_QUERY_KEYS.entities, entities);
  client.setQueryData(LIBRARY_QUERY_KEYS.devices, [meter, lamp, aDevice()]);
  client.setQueryData(LIBRARY_QUERY_KEYS.tags, [energyTag, nightTag]);
  client.setQueryData(LIBRARY_QUERY_KEYS.areas, [
    anArea('home', 'house', null),
    anArea('ground_floor', 'floor', 'home', { sortOrder: 1 }),
    anArea('first_floor', 'floor', 'home', { sortOrder: 2 }),
    anArea('kitchen', 'room', 'ground_floor'),
    anArea('hall', 'room', 'ground_floor'),
    anArea('study', 'room', 'first_floor'),
  ]);

  return client;
}

/** The sample vendor's drivers. */
const SHELLY_DRIVER_IDS = ['switch', 'switch-pm', 'plug', 'dimmer-pm'];

/** How a Shelly is reached: the address, and a password when the device has one. */
const SHELLY_LAN: IntegrationVendorView['connections'][number] = {
  id: 'lan',
  kind: 'device',
  name: null,
  isAddable: true,
  account: null,
  broker: null,
  fields: [
    { key: 'host', type: 'text', label: 'Address', isRequired: true, maxLength: 256 },
    { key: 'password', type: 'secret', label: 'Password', isRequired: false, maxLength: 512 },
  ],
  constants: {},
  transports: ['shelly/rpc'],
  driverIds: SHELLY_DRIVER_IDS,
  childDriverIds: [],
  adoption: 'owner',
};

/**
 * A driver of the sample vendor.
 *
 * @param driverId - Its id.
 * @param name - Its name.
 * @param models - The models it drives.
 * @returns The driver, as the catalogue lists it.
 */
function shellyDriver(driverId: string, name: string, models: string[]): IntegrationKind {
  return {
    id: `shelly/${driverId}`,
    vendorId: 'shelly',
    driverId,
    name,
    transport: 'shelly/rpc',
    models,
    defaultIcon: 'relay',
    options: { constants: {}, fields: [] },
    webPagePort: 80,
  };
}

/** A vendor with enough models, over enough drivers, that the add dialog lists and searches. */
const SAMPLE_VENDOR: IntegrationVendorView = {
  id: 'shelly',
  version: '1.0.0',
  name: 'Shelly',
  color: '#3B9DFF',
  origin: 'development',
  install: null,
  hasCode: false,
  logoPadding: 0,
  internetRequired: false,
  transports: ['shelly/rpc'],
  wires: ['http'],
  discoverySources: ['mdns'],
  twins: [],
  twinsPrefer: [],
  pairing: null,
  listener: null,
  passedOver: [],
  requires: { packages: {}, services: [] },
  packageProblems: [],
  account: null,
  accounts: [],
  needsAccount: false,
  needsPackage: false,
  update: null,
  containers: [],
  containerStatuses: [],
  settings: { constants: {}, fields: [] },
  connections: [SHELLY_LAN],
  cards: [],
  ui: null,
  drivers: [
    shellyDriver('switch', 'Relay', ['1 Gen3', '1 Mini Gen3', '1 Gen4', '1 Mini Gen4']),
    shellyDriver('switch-pm', 'Relay with power metering', [
      '1PM Gen3',
      '1PM Mini Gen3',
      '1PM Gen4',
      '1PM Mini Gen4',
    ]),
    shellyDriver('plug', 'Plug', ['Plug S Gen3', 'Outdoor Plug S Gen3', 'Plus Plug S']),
    shellyDriver('dimmer-pm', 'Dimmer', ['Dimmer Gen3', 'Dimmer 0/1-10V PM Gen3']),
  ],
  needsSetup: false,
  isConfigured: true,
  transportConfig: {},
  options: {},
  configuredAt: null,
  deviceCount: 3,
  entityCount: 21,
};

/** Zigbee2MQTT, running and heard of nothing, with two devices it passed over. */
const SILENT_ZIGBEE: IntegrationVendorView = {
  ...SAMPLE_VENDOR,
  id: 'zigbee2mqtt',
  name: 'Zigbee2MQTT',
  connections: [
    {
      ...SHELLY_LAN,
      id: 'bridge',
      kind: 'broker',
      isAddable: false,
      broker: 'mqtt',
      fields: [],
      transports: ['mqtt'],
      driverIds: ['bridge'],
      adoption: 'automatic',
    },
  ],
  pairing: {
    driverId: 'bridge',
    openObjectId: 'permit_join',
    closeObjectId: 'permit_join_stop',
    stateObjectId: 'pairing',
  },
  listener: {
    level: 'warning',
    message:
      'NebulaHome is connected to its MQTT broker at mqtt://nebulahome:1884 but has heard nothing from Zigbee2MQTT there. Is its container running, and connected to this broker? Its log says which broker it tried.',
    at: new Date(),
  },
  passedOver: [
    {
      id: '0x00158d0001a2b3c4',
      name: 'Aqara MCCGQ11LM',
      model: 'MCCGQ11LM',
      reason: 'Zigbee2MQTT is still pairing it',
      heardAt: new Date(Date.now() - 40_000),
    },
    {
      id: '0x00124b0021aabbdd',
      name: 'Kitchen sensor',
      model: 'TS0601',
      reason: 'Zigbee2MQTT does not support this model yet',
      heardAt: new Date(Date.now() - 600_000),
    },
  ],
  containerStatuses: [
    {
      ownerKind: 'vendor',
      vendorId: 'zigbee2mqtt',
      dependencyId: 'zigbee2mqtt',
      containerName: 'nebulahome-zigbee2mqtt',
      state: 'running',
      version: '2.14.1',
      error: null,
    },
  ],
};

/**
 * Pairing, open for another three minutes, or shut.
 *
 * @param isOpen - Whether it is open.
 * @returns Where it stands.
 */
function samplePairing(isOpen: boolean): PairingState {
  return {
    entityId: composeEntityId('sensor', 'zigbee2mqtt', 'pairing'),
    isOpen,
    closesAt: isOpen ? Date.now() + 194_000 : null,
    canPress: true,
    reason: null,
    /**
     * Does nothing: the gallery shows the button, it does not pair.
     *
     * @returns Nothing.
     */
    open: () => undefined,
    /**
     * Does nothing either.
     *
     * @returns Nothing.
     */
    close: () => undefined,
    isBusy: false,
    problem: null,
  };
}

/** Lines of a Zigbee2MQTT that starts, fails to reach its adapter, and tries again. */
const SAMPLE_LOG = [
  '\u001b[32m[2026-09-28 13:40:01] info\u001b[39m: \tz2m: Logging to console',
  '\u001b[32m[2026-09-28 13:40:01] info\u001b[39m: \tz2m: Starting Zigbee2MQTT version 2.14.1',
  '\u001b[33m[2026-09-28 13:40:02] warning\u001b[39m: \tz2m: Adapter discovery is off',
  '\u001b[31m[2026-09-28 13:40:07] error\u001b[39m: \tz2m: Error while starting zigbee-herdsman',
  '{"level":50,"time":1790589607000,"msg":"Failed to connect to the adapter","path":"tcp://192.168.1.50:6638","retryInMs":5000}',
  '\u001b[32m[2026-09-28 13:40:12] info\u001b[39m: \tz2m: Connected to MQTT server mqtt://nebulahome:1884',
  '[2026-09-28 13:40:12] debug: \tzh:controller: Received network address response from 0x00158d0001a2b3c4 with a rather long line that has to wrap when the viewer wraps long lines, and scroll when it does not',
].map((text, index) => ({
  at: new Date(Date.parse('2026-09-28T11:40:01.000Z') + index * 2345),
  stream: index === 3 ? ('stderr' as const) : ('stdout' as const),
  text,
}));

/** The cache the log viewer's sample is read into. */
const LOG_CACHE = new QueryClient();

/** The cache the linked tags read their vendors from. */
const MATTER_GALLERY_CACHE = matterSampleCache();

/** The cache the Modbus broker's pages read from. */
const MODBUS_GALLERY_CACHE = modbusSampleCache();

/** The Modbus broker's tabs, each drawn as its page shows it. */
const MODBUS_TABS = ['overview', 'devices', 'discovery', 'templates'] as const;

/** The Matter fabric's devices, as the broker's tabs list them. */
const MATTER_GALLERY_ROWS = rowsOf(MATTER_SAMPLE_NODES, MATTER_SAMPLE_DEVICES, 'bridge');

/**
 * The Matter network map over the sample fabric, its icons read from the sample cache.
 *
 * @returns The map.
 */
function GalleryMatterNetwork() {
  const icons = useCatalogueIcons(
    MATTER_GALLERY_ROWS.flatMap((row) => [row, ...row.children]).map(
      (row) => row.view?.icon ?? null,
    ),
  );

  return <NetworkGraph network={MATTER_SAMPLE_NETWORK} rows={MATTER_GALLERY_ROWS} icons={icons} />;
}

/** A device reached through Shelly and Matter. */
const GALLERY_WAYS = [
  { vendorId: 'shelly', transport: 'shelly/rpc' },
  { vendorId: 'shelly', transport: 'matter' },
];

/** The cache the Backup page reads from. */

/** The cache the Software page reads from. */
const SOFTWARE_CACHE = softwareSampleCache();

// The Backup page shows its controls to whoever may use them: the gallery's visitor is the owner.
useSession.setState({ user: SAMPLE_OWNER });

/**
 * A list of so many things, for a count: the rail reads only how long a list is.
 *
 * @param length - How many.
 * @param item - What each one is.
 * @returns The list.
 */
function listOf<TItem>(length: number, item: TItem): readonly TItem[] {
  return Array.from({ length }, () => item);
}

/** The cache the rail's counts are read from: the house of the boards. */
/**
 * The fixture package's interface, with an entry in the sidebar.
 *
 * @param sidebar - What the entry says.
 * @param sidebar.label - Its label, when not the package's name.
 * @returns The interface.
 */
function withSidebarEntry(sidebar: { readonly label?: string }): ApiPackage['ui'] {
  const { ui } = aPackage();

  return ui === null ? null : { ...ui, sidebar };
}

const RAIL_CACHE = (() => {
  const cache = new QueryClient();

  cache.setQueryData(LIBRARY_QUERY_KEYS.automations, listOf(148, {}));
  cache.setQueryData(LIBRARY_QUERY_KEYS.scenes, listOf(52, {}));
  cache.setQueryData(LIBRARY_QUERY_KEYS.aliases, listOf(67, {}));
  cache.setQueryData(LIBRARY_QUERY_KEYS.devices, listOf(64, {}));
  cache.setQueryData(LIBRARY_QUERY_KEYS.areas, listOf(9, { kind: 'room' }));
  cache.setQueryData(LIBRARY_QUERY_KEYS.tags, listOf(5, {}));
  cache.setQueryData(LIBRARY_QUERY_KEYS.vendors, listOf(9, {}));
  cache.setQueryData(CONTAINER_QUERY_KEYS.list, { items: listOf(6, {}) });
  // Two packages whose pages hang under Packages, on the line that says they are its own.
  cache.setQueryData(PACKAGE_QUERY_KEYS.list, [
    aPackage({ id: 'home3d', name: '3D Home', ui: withSidebarEntry({}) }),
    aPackage({ id: 'music', name: 'Music', ui: withSidebarEntry({}) }),
    aPackage(),
  ]);

  return cache;
})();

/** The cache the energy samples' days are read from. */
const ENERGY_CACHE = energySampleCache();

/** Seven cards, every style and size among them: the picture the card is drawn after, a night, a sale, a flat roof, a grid alone, and the American house large and square. */
const ENERGY_SAMPLES = [
  {
    title: 'Charging from the panels',
    sample: energySample(
      'day',
      { solar: 11_100, battery: -8300, level: 85, grid: 0 },
      ENERGY_CACHE,
      'tall',
    ),
  },
  {
    title: 'Night, on the battery, the American house',
    sample: energySample(
      'night',
      { solar: 0, battery: 620, level: 41, grid: 380 },
      ENERGY_CACHE,
      'tall',
      'american',
    ),
  },
  {
    title: 'Selling, no battery',
    sample: energySample(
      'sale',
      { solar: 5200, battery: null, level: null, grid: -3100 },
      ENERGY_CACHE,
      'large',
      'european',
    ),
  },
  {
    title: 'A flat roof, exporting',
    sample: energySample(
      'flat',
      { solar: 7400, battery: 0, level: 100, grid: -4200 },
      ENERGY_CACHE,
      'tall',
      'arabic',
    ),
  },
  {
    title: 'Grid only, square',
    sample: energySample(
      'grid',
      { solar: null, battery: null, level: null, grid: 750 },
      ENERGY_CACHE,
      'square',
    ),
  },
  {
    title: 'The American house, large, charging',
    sample: energySample(
      'american_large',
      { solar: 6400, battery: -2100, level: 62, grid: 0 },
      ENERGY_CACHE,
      'large',
      'american',
    ),
  },
  {
    title: 'The American house, square, the day beside it',
    sample: energySample(
      'american_square',
      { solar: 3200, battery: 0, level: 100, grid: -1400 },
      ENERGY_CACHE,
      'square',
      'american',
    ),
  },
] as const;

/** What a section needs. */
type SectionProps = {
  /** What it is about. */
  readonly title: string;

  /** A line saying what the reader should notice. */
  readonly note: string;

  /** The specimens. */
  readonly children: ReactNode;
};

/**
 * One group of specimens.
 *
 * @param props - See {@link SectionProps}.
 * @returns The section.
 */
function Section(props: SectionProps) {
  const { title, note, children } = props;

  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-headline-sm font-medium">{title}</h2>
        <p className="text-caption text-foreground-subtle">{note}</p>
      </div>
      <div className="flex flex-wrap items-start gap-4">{children}</div>
    </section>
  );
}

/**
 * A page being read for a second and a half, as often as asked: nothing at first, then the mark,
 * then the page.
 *
 * @returns The sample.
 */
function WaitSample() {
  const [reads, setReads] = useState(1);
  const [done, setDone] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDone(reads);
    }, 1500);

    return () => {
      clearTimeout(timer);
    };
  }, [reads]);

  return (
    <div className="flex h-96 w-full max-w-2xl flex-col gap-5 rounded-card border border-border bg-canvas p-6">
      <div className="flex items-center justify-between">
        <span className="text-headline-sm font-medium">Devices</span>
        <Button
          variant="ghost"
          size="compact"
          onClick={() => {
            setReads(reads + 1);
          }}
        >
          Read again
        </Button>
      </div>
      {done === reads ? (
        <p className="text-ui text-foreground-muted">12 devices.</p>
      ) : (
        <Loading key={reads} size="page" />
      )}
    </div>
  );
}

const TONES: readonly BadgeTone[] = ['neutral', 'accent', 'success', 'warning', 'danger'];

/** A house placed, for the first run's samples. */
const FIRST_RUN_HOUSE: FirstRunState['draft'] = {
  ...useFirstRun.getInitialState().draft,
  displayName: 'Marco Bianchi',
  username: 'marco.bianchi',
  password: 'a long enough one',
  homeName: 'Casa Bianchi',
  position: { latitude: 45.4642, longitude: 9.19 },
  town: 'Milano',
};

/** What the server says of a backup this machine can take. */
const FIRST_RUN_FACTS = {
  madeAt: new Date('2026-12-20T03:15:00Z'),
  sections: ['configuration', 'history'] as ('configuration' | 'history')[],
  platformVersion: '2026.12.0',
  keyId: '4f2ad310'.repeat(4),
  restorable: 'needs-key' as const,
  machineVersion: '2026.12.0',
  maxUploadBytes: 1e12,
};

/** The backup's file. */
const FIRST_RUN_FILE = new File(['NHBACKUP'], 'nebulahome-20261220T031500Z-4f2ad310.nhbk');

/** The first run's screens, each in the states worth looking at. */
const FIRST_RUN_SAMPLES: Readonly<Record<string, Partial<FirstRunState>>> = {
  Welcome: { screen: 'welcome' },
  Account: { screen: 'account' },
  House: { screen: 'house' },
  'House, no internet': { screen: 'house', draft: FIRST_RUN_HOUSE, isMapAway: true },
  Ready: { screen: 'ready', draft: FIRST_RUN_HOUSE },
  Files: { screen: 'files' },
  'Files, right': {
    screen: 'files',
    backup: { file: FIRST_RUN_FILE, check: { kind: 'found', facts: FIRST_RUN_FACTS } },
    key: { text: '{}', keyId: FIRST_RUN_FACTS.keyId },
  },
  'Files, refused': {
    screen: 'files',
    backup: {
      file: FIRST_RUN_FILE,
      check: {
        kind: 'found',
        facts: { ...FIRST_RUN_FACTS, platformVersion: '2026.11.0', restorable: 'schema-mismatch' },
      },
    },
    key: { text: '{}', keyId: '09ab'.repeat(8) },
  },
  Restoring: { screen: 'restoring', sent: 0.6 },
  Stopped: {
    screen: 'restoring',
    archiveName: FIRST_RUN_FILE.name,
    stopped: {
      message: 'Not enough room on the data volume to open the backup',
      canRetry: true,
      isUndone: true,
    },
  },
  Restored: { screen: 'restored' },
};

/**
 * The first run, framed as its page frames it, with a switch between its screens.
 *
 * @returns The sample.
 */
function FirstRunSample() {
  const [name, setName] = useState('Welcome');
  const frame = useFirstRunFrame('setup-required', false);

  return (
    <div className="flex w-full flex-col gap-3">
      <Segmented
        label="Screen"
        options={Object.keys(FIRST_RUN_SAMPLES).map((each) => ({ value: each, label: each }))}
        value={name}
        onChange={(next) => {
          setName(next);
          useFirstRun.setState({
            ...useFirstRun.getInitialState(),
            ...FIRST_RUN_SAMPLES[next],
          });
        }}
      />
      {/* `transform-gpu` makes the frame hold the layout's fixed sky, which would otherwise cover the page. */}
      <div
        data-sample="/setup"
        className="relative h-[62rem] w-full transform-gpu overflow-hidden rounded-panel border border-border"
      >
        <AuthLayout {...frame}>
          <FirstRun />
        </AuthLayout>
      </div>
    </div>
  );
}

/**
 * The question before something that cannot be taken back, in its two tones.
 *
 * @returns The sample.
 */
function ConfirmSample() {
  const [tone, setTone] = useState<'danger' | 'primary' | null>(null);

  return (
    <>
      <Button
        variant="danger"
        onClick={() => {
          setTone('danger');
        }}
      >
        Delete…
      </Button>
      <Button
        onClick={() => {
          setTone('primary');
        }}
      >
        Restart…
      </Button>
      <ConfirmDialog
        isOpen={tone !== null}
        onClose={() => {
          setTone(null);
        }}
        title={tone === 'danger' ? 'Delete Evening lights?' : 'Restart the hub?'}
        description="It stops running at once."
        confirmLabel={tone === 'danger' ? 'Delete' : 'Restart'}
        onConfirm={() => {
          setTone(null);
        }}
        tone={tone ?? 'danger'}
      />
    </>
  );
}

/** What a sample's choices do: nothing, they are shown rather than used. */
function doNothing(): void {
  // A gallery choice changes nothing.
}

/**
 * A detail page's top and body, drawn from the kit alone: what every page about one thing opens
 * with.
 *
 * @returns The sample.
 */
function DetailPageSample() {
  const [tab, setTab] = useState<'overview' | 'devices' | 'configuration'>('overview');
  const [page, setPage] = useState(1);

  return (
    <div className="flex w-full flex-col gap-8">
      <DetailHero
        back={
          <a href="#integrations" className={HERO_BACK}>
            <AppIcon id="chevron-left" size={14} />
            Integrations
          </a>
        }
        mark={<HeroMark className="text-primary">S</HeroMark>}
        title="Shelly"
        description="Relays, dimmers and meters, Gen1 to Gen4, on the local network."
        facts={
          <>
            <Pill tone="success">Running</Pill>
            <HeroFact>v2.2.0</HeroFact>
            <HeroFact icon="network">Local network</HeroFact>
          </>
        }
        actions={
          <>
            <Button variant="ghost">
              <AppIcon id="radio" size={16} />
              Discover devices
            </Button>
            <OverflowMenu
              items={[
                { label: 'Reinstall', icon: 'rotate-ccw', onSelect: doNothing },
                { label: 'Remove', icon: 'trash-2', tone: 'danger', onSelect: doNothing },
              ]}
            />
          </>
        }
        tabs={
          <Tabs
            label="Integration"
            idPrefix="gallery-vendor"
            value={tab}
            onChange={setTab}
            items={[
              { id: 'overview', label: 'Overview' },
              { id: 'devices', label: 'Devices', count: 2 },
              { id: 'configuration', label: 'Configuration' },
            ]}
          />
        }
      />

      <HealthStrip>
        <HealthCard label="Runtime" tone="success" value="Running" detail="Loaded and answering" />
        <HealthCard label="Connection" tone="success" value="Local network" detail="mDNS" />
        <HealthCard
          label="Devices"
          tone="info"
          value="2 of 2 reporting"
          detail="5 more found on the network"
          action={{ icon: 'eye', verb: 'Review', onSelect: doNothing }}
        />
        <HealthCard
          label="Updates"
          tone="danger"
          value="Failed"
          detail="Exited with code 1"
          action={{ icon: 'list', verb: 'Open the log', onSelect: doNothing }}
        />
      </HealthStrip>

      <KitSection title="Devices">
        <RowList>
          <ListRow
            icon={<AppIcon id="zap" size={18} />}
            title="Kitchen relay"
            subtitle="Plus 2PM · Kitchen"
            meta="4 entities"
            trailing={<Pill tone="cyan">Update ready</Pill>}
            hasChevron
            wrap={(className, parts) => (
              <a href="#kitchen" className={className}>
                {parts}
              </a>
            )}
          />
          <ListRow
            icon={<AppIcon id="lightbulb" size={18} className="text-lamp" />}
            title="Living room ceiling"
            subtitle="Dimmer 2 · Living room"
            meta="3 entities"
            trailing={<Pill tone="success">Reporting</Pill>}
          />
          <a href="#all" className={ROW_LIST_MORE}>
            All devices
            <AppIcon id="chevron-right" size={14} />
          </a>
        </RowList>
      </KitSection>

      <KitSection title="About">
        <FactGrid
          facts={[
            { label: 'Id', value: 'shelly', isMono: true },
            { label: 'Version', value: '2.2.0', isMono: true },
            { label: 'Discovery', value: 'mDNS, and on demand' },
            { label: 'Set up', value: '12 September 2026' },
          ]}
        />
      </KitSection>

      <div className="rounded-card border border-border bg-surface">
        <TableFooter page={page} size={20} total={148} onPage={setPage} onSize={() => undefined} />
      </div>
    </div>
  );
}

/**
 * Two buttons that open a view, one of them showing that its view is open.
 *
 * @returns The sample.
 */
function PressedButtonsSample() {
  const [open, setOpen] = useState<'history' | 'details' | null>('history');

  return (
    <div className="flex items-center gap-1">
      {(['history', 'details'] as const).map((view) => (
        <Button
          key={view}
          variant="bare"
          size="compact"
          isPressed={open === view}
          onClick={() => {
            setOpen(open === view ? null : view);
          }}
        >
          <AppIcon id={view === 'history' ? 'rotate-ccw-clock' : 'sliders-horizontal'} size={14} />
          {view === 'history' ? 'History' : 'Details'}
        </Button>
      ))}
    </div>
  );
}

/**
 * A block that opens a menu where it is right-clicked.
 *
 * @returns The sample.
 */
function ContextMenuSample() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [said, setSaid] = useState('Nothing chosen yet.');

  /**
   * The menu's choices, each saying it was chosen.
   *
   * @param label - The choice.
   * @returns What choosing it does.
   */
  const say = (label: string) => () => {
    setSaid(`${label} chosen.`);
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onContextMenu={(event) => {
          event.preventDefault();
          setAt({ x: event.clientX, y: event.clientY });
        }}
        onKeyDown={(event) => {
          if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
            event.preventDefault();

            const box = event.currentTarget.getBoundingClientRect();

            setAt({ x: box.left + 24, y: box.bottom - 8 });
          }
        }}
        className="w-80 rounded-tile border border-border bg-surface px-4 py-3 text-left text-ui"
      >
        Living room ceiling · brightness 70%
      </button>
      <p className="text-caption text-foreground-subtle">{said}</p>
      <ContextMenu
        label="Block"
        heading="Living room ceiling · brightness 70%, 2700 K"
        at={at}
        onClose={() => {
          setAt(null);
        }}
        items={[
          { label: 'Open', icon: 'panel-right', shortcut: '↵', onSelect: say('Open') },
          { label: 'Test', icon: 'play', onSelect: say('Test') },
          { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl D', onSelect: say('Duplicate') },
          { label: 'Copy', icon: 'copy', shortcut: 'Ctrl C', onSelect: say('Copy') },
          {
            label: 'Paste after',
            icon: 'clipboard-paste',
            shortcut: 'Ctrl V',
            disabled: true,
            onSelect: say('Paste after'),
          },
          { label: 'Turn off', icon: 'power-off', onSelect: say('Turn off') },
          {
            label: 'Remove',
            icon: 'trash-2',
            shortcut: 'Del',
            tone: 'danger',
            onSelect: say('Remove'),
          },
        ]}
      />
    </div>
  );
}

/**
 * The parts a long list and its page are given: filters on, a banner, a choice, a held button.
 *
 * @returns The sample.
 */
function ListPartsSample() {
  const [sort, setSort] = useState<'name' | 'devices' | 'recent'>('name');
  const [unlocked, setUnlocked] = useState(0);

  return (
    <div className="flex w-full flex-col gap-5">
      <FilterChips
        filters={[
          { id: 'status', key: 'Status', value: 'Running', onRemove: doNothing },
          { id: 'update', value: 'Update ready', onRemove: doNothing },
        ]}
        summary="4 of 9 shown"
        onClearAll={() => undefined}
      />
      <Note tone="accent">
        <span className="font-medium">Editing “Home”.</span> Everyone who uses Home sees the change.
      </Note>
      <Note tone="warning">The house has no position yet, so the sun has no time here.</Note>
      <Note tone="neutral">Not reached in the run of yesterday 19:31.</Note>
      <div className="flex flex-wrap items-start gap-8">
        <RadioGroup
          label="Sort"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'name', label: 'Name' },
            { value: 'devices', label: 'Most devices' },
            { value: 'recent', label: 'Recently added' },
          ]}
        />
        <div className="flex flex-col items-start gap-2">
          <HoldButton
            onConfirm={() => {
              setUnlocked(unlocked + 1);
            }}
          >
            Hold to unlock
          </HoldButton>
          <span className="text-caption text-foreground-subtle">Unlocked {unlocked} times</span>
        </div>
        <MenuButton
          label="Install"
          icon="plus"
          items={[
            {
              label: 'Image',
              description: 'One container from a registry image',
              icon: 'container',
              onSelect: doNothing,
            },
            {
              label: 'Compose',
              description: 'Several containers from a compose file',
              icon: 'layers',
              onSelect: doNothing,
            },
          ]}
        />
      </div>
    </div>
  );
}

/**
 * The gallery.
 *
 * @returns The page.
 */
function Gallery() {
  useRevealHighlight();
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [select, setSelect] = useState('member');
  const [moment, setMoment] = useState('sunset');
  const [segment, setSegment] = useState('system');
  const [password, setPassword] = useState('');
  const [swatch, setSwatch] = useState<TagColor | null>('teal');
  const [openModal, setOpenModal] = useState<'plain' | 'protected' | 'device' | null>(null);
  const [isOn, setOn] = useState(true);
  const [level, setLevel] = useState(60);
  const [kelvin, setKelvin] = useState(3200);
  const [target, setTarget] = useState(21.5);
  const [picked, setPicked] = useState('light.desk');
  const [formula, setFormula] = useState('(t1 + t2) / 2 >= 21 ? t1 : t3');
  const [pickerCache] = useState(housePickerCache);
  const [query, setQuery] = useState('citta');

  // The whole page is themed by the same attribute the application sets on the root, so what is
  // on screen here is what ships rather than an approximation of it. An effect because the root
  // element is outside React, which is the one thing effects are for (RULES.md 15.2).
  useEffect(() => {
    document.documentElement.dataset['theme'] = theme;
  }, [theme]);

  return (
    <div className="min-h-screen bg-canvas px-8 py-10">
      <div className="mx-auto flex max-w-4xl flex-col gap-10">
        <header className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-headline-sm font-medium">Design system</h1>
            <p className="text-caption text-foreground-subtle">
              Development only. Every variant of every shared component.
            </p>
          </div>

          <Segmented
            label="Theme"
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ]}
            value={theme}
            onChange={setTheme}
          />
        </header>

        <Section
          title="Automations"
          note="The list on sample data: a last run of every kind, and one never run."
        >
          <AutomationsListSample />
        </Section>

        <Section
          title="Automations, other states"
          note="A search that matches nothing (open Filter for the sheet), and 61 automations on four pages. The bathroom fan is running in every list."
        >
          <AutomationsListStatesSample />
        </Section>

        <Section
          title="Automation editor"
          note="The tree editor on the board's Evening lights, over the list it opens from. Click a block to select it; Ctrl+wheel zooms, the wheel pans."
        >
          <AutomationEditorSample />
        </Section>

        <Section
          title="Every block"
          note="One block of each kind: click any block for its panel (Test it, right-click it, switch to Code, then go Back with a change for the leave dialog). Then on its History, and on its latest run, which failed at the speaker. Every panel and test state on its own: pnpm preview:automation."
        >
          <EveryBlockEditorSample />
        </Section>

        <Section
          title="Scene editor"
          note="Entities, a floor, the house and a tag in rows by kind. Click a block for its panel, its corner to choose several. With a house that answers Try and Apply: pnpm preview:scene."
        >
          <SceneEditorSample />
        </Section>

        <Section title="Aliases" note="The list, its problems, an empty house, New alias.">
          <AliasListSamples />
        </Section>

        <Section
          title="Alias page"
          note="A thermostat on every tab, a light, a sensor, failing code, read-only code."
        >
          <AliasPageSamples />
        </Section>

        <Section
          title="Devices made of others"
          note="An inverter with its EPS and dry contact: the Devices tab (open the inverter, search for eps), the Parent of and Child of sections, and the removal dialog three ways."
        >
          <DeviceParentingSamples />
        </Section>

        <Section title="Empty library" note="Automations, scenes and aliases with nothing yet.">
          <EmptyLibrarySample />
        </Section>

        <Section
          title="First run"
          note="Account, then Home: the steps above a 640px card. The pin and the times follow what is typed."
        >
          <FirstRunSample />
        </Section>

        <Section title="Type" note="Each step names a job rather than a size.">
          <div className="flex flex-col gap-2">
            <span className="font-mono text-label text-foreground-subtle uppercase">
              Label · 11
            </span>
            <span className="text-caption text-foreground-subtle">Caption · 12</span>
            <span className="text-ui-sm">Interface, small · 13</span>
            <span className="text-ui">Interface · 14</span>
            <span className="text-title font-medium">Title · 15</span>
            <span className="text-subhead font-medium">Subhead · 16</span>
            <span className="text-headline-sm font-medium">Headline, small · 18</span>
            <span className="text-headline font-medium">Headline · 22</span>
            <span className="text-display font-medium">Display · 30</span>
            <span className="text-reading font-medium tabular">21.5 · reading</span>
            <span className="text-reading-sm font-medium">Locked · reading, small</span>
            <span className="font-mono text-mono-reading tabular">21:40</span>
            <span className="font-mono text-mono-ui text-foreground-muted">
              light.hallway_ceiling
            </span>
          </div>
        </Section>

        <Section
          title="Surfaces"
          note="Canvas, rail, surface, raised, high - flat steps separated by lines."
        >
          <div className="flex flex-wrap gap-3">
            <Swatch className="border border-border bg-canvas">canvas</Swatch>
            <Swatch className="border border-border bg-rail">rail</Swatch>
            <Swatch className="border border-border bg-surface">surface</Swatch>
            <Swatch className="border border-border-strong bg-surface-raised">raised</Swatch>
            <Swatch className="border border-border-strong bg-surface-high">high</Swatch>
            <Swatch className="bg-primary text-primary-foreground">primary</Swatch>
          </div>
        </Section>

        <Section
          title="Toasts"
          note="Bottom right, three at a time, the rest queued. The pointer over them stops the bars."
        >
          <div className="flex flex-wrap gap-3">
            <Button
              variant="ghost"
              onClick={() => {
                toast.success({
                  title: 'Saved',
                  message: 'Kitchen relay is up to date with your changes.',
                });
              }}
            >
              Success
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                toast.warning({
                  title: 'Blocked automatically',
                  message:
                    '45.95.169.12 kept sending after being slowed down. Blocked for 15 minutes.',
                  action: { label: 'Open', onSelect: doNothing },
                  secondaryAction: { label: 'Unblock', onSelect: doNothing },
                });
              }}
            >
              Two actions
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                toast.warning({
                  title: 'Hallway plug is silent',
                  message: 'It has not answered for 3 minutes. Its readings are paused.',
                  action: { label: 'Open the device', onSelect: doNothing },
                });
              }}
            >
              Warning
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                toast.error({
                  title: 'Couldn’t adopt Shelly Plug S Gen3',
                  message: 'It asks for a password. Type it on the device to try again.',
                  action: { label: 'Open it', onSelect: doNothing },
                });
              }}
            >
              Error
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                toast.info({
                  title: 'Firmware 1.4.4 is installing',
                  message: 'Kitchen relay restarts when it is done, in about a minute.',
                });
              }}
            >
              Information
            </Button>
            <Button
              onClick={() => {
                for (const index of [1, 2, 3, 4, 5, 6]) {
                  toast.info({ title: `Toast ${String(index)}`, message: 'One of six, queued.' });
                }
              }}
            >
              Six at once
            </Button>
          </div>
        </Section>

        <Section title="Button" note="Three intents, three sizes, and the waiting state.">
          {(['primary', 'ghost', 'danger'] as const).map((variant) => (
            <div key={variant} className="flex items-center gap-3">
              <Button variant={variant} size="compact">
                Compact
              </Button>
              <Button variant={variant}>Medium</Button>
            </div>
          ))}
          <Button isBusy>Saving</Button>
          <Button disabled>Disabled</Button>
          <div className="w-56">
            <Button size="large">Large, and full width</Button>
          </div>
          <PressedButtonsSample />
        </Section>

        <Section
          title="Block node"
          note="A block's closed face on an automation's tree: plain, selected, off, missing, under test (a light runs round it), done and failed (a ring flashes, a failure shakes), dimmed by a run, far away; a start-card row and a run's nested row."
        >
          <AutomationKit.BlockNodeSample />
        </Section>

        <Section
          title="Block cell"
          note="A block of a scene's grid, in its own colour: on, off, a group with its second edge, changed (the dot after the name), missing, being applied, applied, failed, dimmed. The round mark on the corner chooses several."
        >
          <AutomationKit.BlockCellSample />
        </Section>

        <Section
          title="Block plate"
          note="A block of an alias's flow: an input, or an action as an automation in small. Plain, on the path of what is chosen, several as one, with what is wrong on it and what puts it right, disabled; the dashed add at the end of a wire."
        >
          <AutomationKit.BlockPlateSample />
        </Section>

        <Section
          title="Panel rows"
          note="One box of settings in an editor's panel. Every icon and every label stands on one line, a bar's too; a bar for several values is full up to the lowest and faint up to the highest; the foot's flat tiles."
        >
          <AutomationKit.PanelRowsSample />
        </Section>

        <Section
          title="Now card, reading bar, day strip"
          note="The one place a panel shows live information, in the block's lane or in what the fact means: holds, does not, off, cannot be read. Its pictures: a threshold with the stretch that counts and the reading now; a day with its window (across midnight in two pieces) and now. A reading bar on its own: a thermostat's range, heat below and cool above."
        >
          <AutomationKit.NowCardSample />
        </Section>

        <Section
          title="Canvas panel, islands, canvas save bar"
          note="The editor's stage: glass islands over the canvas (arrow keys move between their controls), the panel sliding in from the right with a block, the details or the history (History and Details show they are open), and the save bar rising at the bottom with Undo and Redo."
        >
          <AutomationKit.CanvasStageSample />
        </Section>

        <Section
          title="Action tiles, weekday presets, run strip"
          note="A block panel's three tiles (press Test: it works, then comes back); the days with their words and presets; the last runs in a row (dots for slots not filled, a run going on pulses, a new run grows in) and in the run dock (press a bar to draw that run)."
        >
          <AutomationKit.TilesAndStripsSample />
        </Section>

        <Section
          title="Panel fields"
          note="The colour as a card (the eight common colours, Any colour folds the wheel open with a preview, hue and saturation, HEX and the dropper); a duration with its common ones; a control block with its glyph in the lane's colour; an icon well that pulses while what it stands for runs."
        >
          <AutomationKit.PanelFieldsSample />
        </Section>

        <Section
          title="Context menu"
          note="Opened at a point: right-click the block, or focus it and press Shift+F10 or the Menu key. A muted heading names what it acts on; shortcuts sit at the row's end."
        >
          <ContextMenuSample />
        </Section>

        <Section title="Icon button" note="Named by what pressing it does. The label is required.">
          <IconButton label="Copy the token">
            <AppIcon id="copy" size={16} />
          </IconButton>
          <IconButton label="Copy the token" variant="raised">
            <AppIcon id="copy" size={16} />
          </IconButton>
          <IconButton label="Revoke the token" variant="danger">
            <AppIcon id="triangle-alert" size={16} />
          </IconButton>
          <IconButton label="Copy the token" size="small">
            <AppIcon id="copy" size={14} />
          </IconButton>
          <IconButton label="Copy the token" size="large">
            <AppIcon id="copy" size={18} />
          </IconButton>
        </Section>

        <Section title="Badge" note="Five meanings, and never colour alone.">
          {TONES.map((tone) => (
            <Badge key={tone} tone={tone}>
              {tone}
            </Badge>
          ))}
          <Badge tone="success" icon={<AppIcon id="check" size={12} />}>
            On
          </Badge>
          <Badge tone="warning" size="small">
            small
          </Badge>
        </Section>

        <Section title="Pill" note="A status in sentence case; the dot is never alone.">
          <Pill tone="success">Running</Pill>
          <Pill tone="warning">Waiting</Pill>
          <Pill tone="danger">Failed</Pill>
          <Pill tone="accent">Update ready</Pill>
          <Pill>Stopped</Pill>
        </Section>

        <Section
          title="Group label"
          note="The small capitals over a group: subtle by default, muted where nothing else names it."
        >
          <GroupLabel>Account</GroupLabel>
          <GroupLabel tone="muted">Step 3 of 7</GroupLabel>
          <GroupLabel tone="success">Today</GroupLabel>
        </Section>

        <Section
          title="Card"
          note="One surface: three curves, a lit edge where it stands on the page, five paddings, and the warning border."
        >
          <Card padding="compact">Compact · card</Card>
          <Card radius="panel" edge="lit" padding="medium">
            Medium · panel · lit
          </Card>
          <Card radius="inner" padding="large">
            Large · inner
          </Card>
          <Card tone="warning" padding="medium">
            Warning
          </Card>
          <Card edge="lit" className="w-full overflow-hidden">
            <CardHead
              title="Traffic"
              sub="Every connection in the last 24 hours"
              action={<Button size="compact">Filter</Button>}
            />
            <div className="h-20" />
          </Card>
        </Section>

        <Section
          title="Icon well"
          note="An icon in a rounded square; the curve follows the size, the colour is the icon's at 14%."
        >
          {([28, 32, 36, 40, 44, 48] as const).map((size) => (
            <IconWell key={size} size={size}>
              <AppIcon id="lightbulb" size={size / 2} />
            </IconWell>
          ))}
          {(
            [
              'primary',
              'success',
              'warning',
              'danger',
              'cyan',
              'violet',
              'thread',
              'bluetooth',
              'infrared',
              'serial',
            ] as const
          ).map((tone) => (
            <IconWell key={tone} tone={tone}>
              <AppIcon id="radio" size={18} />
            </IconWell>
          ))}
          <IconWell size={44} look="framed">
            <AppIcon id="shield-check" size={20} />
          </IconWell>
        </Section>

        <Section
          title="Key and empty note"
          note="A key where it does something; a dashed line where nothing is yet."
        >
          <Kbd>/</Kbd>
          <Kbd>Esc</Kbd>
          <EmptyNote>No devices found on this network.</EmptyNote>
        </Section>

        <Section
          title="Chip"
          note="A short fact in a colour, without a dot: not a status, not a label."
        >
          {(
            [
              'neutral',
              'primary',
              'success',
              'warning',
              'danger',
              'cyan',
              'thread',
              'bluetooth',
              'infrared',
              'serial',
            ] as const
          ).map((tone) => (
            <Chip key={tone} tone={tone}>
              {tone}
            </Chip>
          ))}
          <Chip size="small" tone="primary" icon={<AppIcon id="check" size={12} />}>
            Paired
          </Chip>
        </Section>

        <Section title="Save bar" note="At the foot of a settings page once something is changed.">
          <div className="w-full">
            <SaveBar count={2} onDiscard={doNothing} onSave={doNothing} />
          </div>
          <div className="w-full">
            <SaveBar
              count={1}
              error="The server did not answer."
              onDiscard={doNothing}
              onSave={doNothing}
              isBusy
            />
          </div>
        </Section>

        <Section
          title="Data table"
          note="Mono capitals over the columns, rows split by lines, scrolled sideways when narrow."
        >
          <div className="w-full">
            <DataTable headings={['Device', 'Address', 'Heard by']}>
              <tr className="border-t border-border first:border-t-0">
                <td className="py-3 pr-4 pl-5 text-ui">Desk lamp</td>
                <td className="py-3 pr-4 font-mono text-mono-caption">A4:C1:38:0F:22:91</td>
                <td className="py-3 pr-4 text-ui-sm text-foreground-muted">Kitchen proxy</td>
              </tr>
              <tr className="border-t border-border first:border-t-0">
                <td className="py-3 pr-4 pl-5 text-ui">Thermometer</td>
                <td className="py-3 pr-4 font-mono text-mono-caption">C8:47:8C:00:11:7A</td>
                <td className="py-3 pr-4 text-ui-sm text-foreground-muted">This server</td>
              </tr>
            </DataTable>
          </div>
        </Section>

        <Section
          title="Toggle chip"
          note="A filter or a legend you can switch: raised while on, bare while off."
        >
          <ToggleChip isOn label="All" count={128} onToggle={doNothing} />
          <ToggleChip isOn={false} label="Stopped" count={4} onToggle={doNothing} />
          <ToggleChip isOn dot="primary" label="Let in" count="1.2k" onToggle={doNothing} />
          <ToggleChip
            isOn={false}
            dot="tag-orange"
            label="Stopped"
            count="31"
            onToggle={doNothing}
          />
          <ToggleChip isOn dot="tag-teal" label="Your network" count="3.4k" />
          <ToggleChip isOn size="large" label="Internet" count={12} onToggle={doNothing} />
        </Section>

        <Section
          title="Callout"
          note="A notice in a page: what happens, then what still works and what to do."
        >
          <div className="flex w-full flex-col gap-3">
            <Callout tone="info" icon="info" title="Watching only">
              <p className="m-0 text-ui-sm text-foreground-muted">
                Rules are kept and apply once blocking is back.
              </p>
            </Callout>
            <Callout tone="success" icon="circle-check" title="Location data is up to date" />
            <Callout
              tone="warning"
              icon="triangle-alert"
              title="Sizes are not measured on this computer"
            >
              <p className="m-0 text-ui-sm text-foreground-muted">
                Turn on connection accounting on the host.
              </p>
            </Callout>
            <Callout tone="danger" icon="shield-x" title="The firewall stopped watching" />
          </div>
        </Section>

        <Section
          title="Segment bar"
          note="Shares of a whole as coloured segments: thin in a row, on the well; thick as a card's gauge."
        >
          <div className="flex w-full flex-col gap-4">
            <SegmentBar
              segments={[
                { id: 'in', share: 0.62, fill: 'bg-primary' },
                { id: 'stop', share: 0.21, fill: 'bg-tag-orange' },
                { id: 'out', share: 0.004, fill: 'bg-tag-cyan' },
              ]}
            />
            <SegmentBar
              size="thick"
              segments={[
                { id: 'core', share: 0.18, fill: 'bg-primary' },
                { id: 'media', share: 0.34, fill: 'bg-tag-violet' },
                { id: 'free', share: 0.48, fill: 'bg-surface-raised' },
              ]}
            />
          </div>
        </Section>

        <Section
          title="Facets"
          note="The pieces of a filter sheet: the Status facet, a facet framing a control, one Show only switch."
        >
          <div className="w-85 rounded-card border border-border-strong bg-surface">
            <StatusFacet
              choices={[
                { value: 'online', label: 'Online', dot: 'bg-success', count: 7 },
                { value: 'offline', label: 'Offline', dot: 'bg-danger', count: 2 },
                { value: 'never', label: 'Never seen', dot: 'bg-border-strong', count: 0 },
              ]}
              chosen={['offline']}
              onToggle={doNothing}
            />
            <Facet title="Show only">
              <ShowOnly
                icon="triangle-alert"
                label="Missing entities"
                isOn={false}
                onChange={doNothing}
              />
            </Facet>
          </div>
        </Section>

        <Section
          title="Broker pieces"
          note="Shared by the brokers and beyond: a count, a capability, a device's tag, signal bars, a choice card, a copy button and a snippet."
        >
          <div className="flex w-full flex-col gap-3">
            <span className="flex flex-wrap items-center gap-2">
              <CountTag>12 buttons</CountTag>
              <CountTag isLit>2 of 12</CountTag>
              <CapabilityChip>RF 433</CapabilityChip>
              <DeviceTag name="Living room TV" vendorName="Broadlink" />
              <SignalBars lit={3} label="Good signal" />
              <SignalBars lit={1} label="Weak signal" />
              <CopyButton value="a4:c1:38:0f:22:9e" />
              <CopyButton value="a4:c1:38:0f:22:9e" isCompact />
            </span>
            <ChoiceCards label="Scanner">
              <ChoiceCard isChosen onSelect={() => undefined} trailing="Recommended">
                This server’s adapter
              </ChoiceCard>
              <ChoiceCard isChosen={false} isDisabled onSelect={() => undefined} trailing="In use">
                A proxy
              </ChoiceCard>
            </ChoiceCards>
            <Snippet code={'devices:\n  - /dev/ttyUSB0:/dev/ttyUSB0'} />
          </div>
        </Section>

        <Section
          title="Waiting"
          note="Content being read: the mark, after 200 ms, one in a view, with words only when they say something. A command under way: the arrow, in the colour of its text."
        >
          <WaitSample />
          <div className="flex w-72 flex-col gap-3">
            <div className="rounded-card border border-border bg-surface">
              <Loading />
            </div>
            <div className="rounded-card border border-border bg-surface">
              <Loading label="Asking Docker Hub…" />
            </div>
          </div>
          <div className="flex w-72 flex-col gap-3">
            <div className="rounded-card border border-border bg-surface px-4 py-3">
              <Loading size="line" label="Reading what the image declares…" />
            </div>
            <div className="flex h-24 rounded-card border border-border bg-surface">
              <Loading size="line" className="grow justify-center" />
            </div>
            <span className="flex items-center gap-4 text-ui-sm text-foreground-muted">
              <span className="flex items-center gap-2">
                <Spinner />
                Sending
              </span>
              <Spinner size={16} className="text-cyan" />
              <Spinner size={22} className="text-lamp" />
              <Spinner size={48} strokeWidth={1.6} className="text-primary" label="Sending" />
            </span>
          </div>
        </Section>

        <Section
          title="Sort header and placeholders"
          note="A heading that sorts its column; the panel when the read failed. Content being read is Loading, under Waiting."
        >
          <div role="row" className="flex w-full gap-8">
            <SortHeader
              column="name"
              label="Name"
              paging={{ sort: 'name', direction: 'asc', toggleSort: doNothing }}
            />
            <SortHeader
              column="area"
              label="Area"
              paging={{ sort: 'name', direction: 'asc', toggleSort: doNothing }}
            />
          </div>
          <div className="w-full">
            <DetailPlaceholder isProblem>The server did not answer.</DetailPlaceholder>
          </div>
          <div className="w-full">
            <Refusal>The server did not answer.</Refusal>
          </div>
        </Section>

        <Section
          title="Form message"
          note="Under a form: what failed is an alert, read out at once; what worked and a quiet note are a status."
        >
          <FormMessage>The password is wrong.</FormMessage>
          <FormMessage tone="success">Saved.</FormMessage>
          <FormMessage tone="muted" icon={<AppIcon id="clock" size={14} />}>
            Sent 2 minutes ago
          </FormMessage>
        </Section>

        <Section
          title="Confirm dialog"
          note="Cancel, always the quiet ghost, then the button that does it: danger or primary."
        >
          <ConfirmSample />
        </Section>

        <Section
          title="Dialog mark"
          note="The square before a dialog's title, in the dialog's tone."
        >
          {(['neutral', 'primary', 'success', 'warning', 'danger'] as const).map((tone) => (
            <ModalMark key={tone} tone={tone}>
              <AppIcon id="calendar-plus" size={20} />
            </ModalMark>
          ))}
          <ModalMark tagColor="red">
            <AppIcon id="flag" size={20} />
          </ModalMark>
        </Section>

        <Section
          title="Tag chip"
          note="Twelve hues and one meaning: a tag the owner made. The dot is there so colour is never the only carrier."
        >
          {TAG_COLORS.map((color) => (
            <TagChip key={color} color={color}>
              {color}
            </TagChip>
          ))}
          <TagChip color="teal" size="small">
            small
          </TagChip>
          <TagChip
            color="pink"
            onRemove={() => {
              // A gallery chip has nowhere to be removed from.
            }}
          >
            removable
          </TagChip>
        </Section>

        <Section
          title="Colour swatches"
          note="The palette as a radio group: arrow keys, one tab stop."
        >
          <ColorSwatches label="Colour" value={swatch} onChange={setSwatch} />
        </Section>

        <Section title="Fields" note="One shape, three sizes, and the same recess in each.">
          <div className="flex w-64 flex-col gap-4">
            <TextField label="Display name" defaultValue="Mattia Carli" />
            <TextField
              label="Email"
              defaultValue="not-an-address"
              error="That is not an address the server will take."
            />
            <TextField label="Compact" size="compact" defaultValue="In a row" />
            <TextField
              label="With a hint"
              hint="Optional, and used for nothing but recognising you."
              defaultValue=""
            />
          </div>

          <div className="flex w-64 flex-col gap-4">
            <SelectField
              label="Role"
              options={[
                { value: 'owner', label: 'Owner' },
                { value: 'admin', label: 'Admin' },
                { value: 'member', label: 'Member' },
                { value: 'guest', label: 'Guest' },
              ]}
              value={select}
              onChange={setSelect}
            />
            <PasswordField label="New password" value={password} onChange={setPassword} />
          </div>
          <div className={`${laneClass('when')} flex w-80 flex-col gap-4`}>
            <SelectField
              label="Moment"
              tone="lane"
              hasNote
              options={[
                {
                  value: 'sunrise',
                  label: 'Sunrise',
                  note: 'The sun clears the horizon',
                  group: 'Sunrise and sunset',
                  leading: <AppIcon id="sunrise" size={16} />,
                },
                {
                  value: 'sunset',
                  label: 'Sunset',
                  note: 'The sun goes under',
                  group: 'Sunrise and sunset',
                  leading: <AppIcon id="sunset" size={16} />,
                },
                {
                  value: 'dawn',
                  label: 'Dawn',
                  note: 'First light, sun at −6°',
                  group: 'Twilight',
                  leading: <AppIcon id="sun-dim" size={16} />,
                },
                {
                  value: 'dusk',
                  label: 'Dusk',
                  note: 'Last light, sun at −6°',
                  group: 'Twilight',
                  leading: <AppIcon id="moon" size={16} />,
                },
                {
                  value: 'noon',
                  label: 'Solar noon',
                  note: 'The sun at its highest',
                  group: 'Highest and lowest',
                  leading: <AppIcon id="sun" size={16} />,
                },
              ]}
              value={moment}
              onChange={setMoment}
            />
          </div>
        </Section>

        <Section title="Segmented" note="A choice small enough to show all at once.">
          <Segmented
            label="Theme preference"
            options={[
              { value: 'system', label: 'System' },
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ]}
            value={segment}
            onChange={setSegment}
          />
          <Segmented
            label="Compact"
            size="compact"
            options={[
              { value: 'system', label: 'System' },
              { value: 'dark', label: 'Dark' },
            ]}
            value={segment}
            onChange={setSegment}
          />
          {(['when', 'if', 'then', 'control'] as const).map((lane) => (
            <div key={lane} className={`${laneClass(lane)} w-80`}>
              <Segmented
                label={`In the ${lane} lane`}
                size="compact"
                tone="lane"
                isFilled
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'dark', label: 'Dark' },
                  { value: 'light', label: 'Light' },
                ]}
                value={segment}
                onChange={setSegment}
              />
            </div>
          ))}
        </Section>

        <Section
          title="Switch, slider, stepper"
          note="What commands a device: a switch acts at once, a slider sends when it is let go, a stepper moves a step at a time."
        >
          <div className="flex items-center gap-3">
            <Switch label="Power" isOn={isOn} onChange={setOn} />
            <Switch label="Power, small" size="small" isOn={isOn} onChange={setOn} />
            <Switch label="Waiting" isOn={isOn} onChange={setOn} isBusy />
            <Switch label="Refused" isOn={false} onChange={setOn} disabled />
          </div>
          <div className="flex w-72 flex-col gap-5">
            <Slider
              label="Brightness"
              value={level}
              min={0}
              max={100}
              display={`${String(level)}%`}
              onChange={setLevel}
            />
            <Slider
              label="Colour temperature"
              value={kelvin}
              min={2000}
              max={6500}
              step={50}
              display={`${String(kelvin)} K`}
              gradient="linear-gradient(90deg, hsl(32 100% 62%), hsl(45 60% 92%), hsl(210 80% 88%))"
              onChange={setKelvin}
            />
            <Slider
              label="Refused"
              value={30}
              min={0}
              max={100}
              display="30%"
              onChange={setLevel}
              disabled
            />
          </div>
          <Stepper
            label="Target temperature"
            value={target}
            min={7}
            max={30}
            step={0.5}
            format={(value) => `${value.toFixed(1)}°`}
            onChange={setTarget}
          />
        </Section>

        <Section
          title="Targets"
          note="Every P1.2 face (medium and compact), missing and fallback states, all PICK presets, DomainField (2 and 7 domains), ExcludeField (3 and 6 members), WhichOnesField, and OnFailureField."
        >
          <QueryClientProvider client={pickerCache}>
            <div className="flex w-full flex-col gap-4">
              <EntityField label="Entity" value={picked} onChange={setPicked} />
              <EntityField label="From" isOptional value="" onChange={setPicked} />
              <div className={`${laneClass('when')} w-90`}>
                <EntityField
                  label="Entity, with its state now"
                  value={picked}
                  onChange={setPicked}
                />
              </div>
              <div className="w-90">
                <EntityField
                  label="From"
                  isOptional
                  emptyLabel="Any event entity"
                  value=""
                  onChange={setPicked}
                />
              </div>
            </div>
          </QueryClientProvider>
          <TargetsSamples />
        </Section>

        <Section
          title="Alias formula"
          note="The typed text is transparent; the coloured copy under it must line up letter for letter. t3 is not a source."
        >
          <div className="w-full">
            <AliasFormulaField
              value={formula}
              onChange={setFormula}
              sources={[
                { variableName: 't1', color: 'red' },
                { variableName: 't2', color: 'teal' },
              ]}
              error="t3 is not one of the sources."
            />
          </div>
        </Section>

        <Section
          title="Search"
          note="Every list's search box, and what a list says when it leaves nothing: what was searched for, and one press to clear."
        >
          <div className="flex w-full flex-col gap-4">
            <SearchField
              placeholder="Search devices, entities…"
              value={query}
              onChange={setQuery}
            />
            <NoMatches
              query={query}
              onClear={() => {
                setQuery('');
              }}
            />
          </div>
        </Section>

        <Section
          title="Sidebar"
          note="A card floating 16px off the edges: Automate, House and System always open, counts beside the entries, and the 64px card of icons it collapses to, each named beside it on hover."
        >
          <QueryClientProvider client={RAIL_CACHE}>
            <MemoryRouter initialEntries={['/devices']}>
              <div className="flex h-180 w-full overflow-hidden rounded-panel border border-border bg-canvas">
                <Sidebar />
                <div className="grow" />
              </div>
            </MemoryRouter>
          </QueryClientProvider>
        </Section>

        <Section
          title="Detail page"
          note="Hero, tabs, the health strip, rows and facts: the top and body of a page about one thing."
        >
          <DetailPageSample />
        </Section>

        <Section
          title="Lists and banners"
          note="Filters on, the foot of a paged table, a banner, a choice, and a button to hold."
        >
          <ListPartsSample />
        </Section>

        <Section title="Panel" note="The group of rows a settings page is built from.">
          <div className="w-full">
            <Panel title="Account" action={<Button size="compact">Add</Button>}>
              <PanelRow
                title="Display name"
                note="What everyone else sees."
                control={
                  <Button variant="ghost" size="compact">
                    Edit
                  </Button>
                }
              />
              <PanelRow
                title="Two-factor"
                note="An authenticator app, checked at sign-in."
                control={<Badge tone="success">On</Badge>}
              />
              <PanelRow
                title="Opens into something"
                control={
                  <Button variant="danger" size="compact">
                    Revoke
                  </Button>
                }
              >
                <p className="text-ui text-foreground-muted">
                  A row can carry a whole form under its title.
                </p>
              </PanelRow>
              <PanelNote>A tier cannot keep data for less time than the one above it.</PanelNote>
            </Panel>
          </div>
        </Section>

        <Section
          title="Firewall tiles"
          note="The four tiles of System › Firewall: a full day, nothing from the internet, sizes not measured, nothing at all. Point at a chart, or tab to it and use the arrows."
        >
          <FirewallTilesSample />
        </Section>

        <Section
          title="Firewall"
          note="System › Firewall over samples: the page with a country rule, nothing from the internet, and a server in bridge mode that does not measure sizes; the location data of its settings under it."
        >
          <FirewallSample />
        </Section>

        <Section
          title="Logs"
          note="The real page over a cache holding its answers: what went wrong with a problem open, every line, and a quiet house where a source is being recorded."
        >
          <LogsGallery />
        </Section>

        <Section
          title="Log settings"
          note="The real page: how much is written, and what goes out to docker logs, with made-up lines that follow the choices."
        >
          <LogSettingsGallery />
        </Section>

        <Section
          title="Audit trail"
          note="The real page over a cache holding its answers: what people did, what Nebula did on its own, a sign-in that failed and something refused. A row opens in place."
        >
          <AuditGallery />
        </Section>

        <Section
          title="Backup settings"
          note="The real page over a cache holding its answers: four locations as the boards draw them (This machine, a NAS share, a USB stick short of room, an FTP server that does not answer), every kind of backup row, seen by the owner, during a backup or by a role that may only look. The buttons open the upload wizard at each step, deleting, adding, changing and removing a location; the kit's new pieces under them."
        >
          <BackupGallery />
        </Section>

        <Section
          title="Software settings"
          note="The real page over a cache holding its answers: Nebula Home, two packages and two integrations with an update, a card per component with its own settings, developer mode."
        >
          <QueryClientProvider client={SOFTWARE_CACHE}>
            <MemoryRouter initialEntries={['/settings/system/software']}>
              <div className="flex w-full flex-col gap-4">
                <SoftwareSettings />
              </div>
            </MemoryRouter>
          </QueryClientProvider>
        </Section>

        <Section
          title="Energy card"
          note="Panels green, battery blue, grid yellow; the dots run the way the power goes. The panels and the battery are drawn only when the card has their meters."
        >
          <QueryClientProvider client={ENERGY_CACHE}>
            <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
              {ENERGY_SAMPLES.map(({ title, sample }) => (
                <div key={title} className="flex flex-col gap-1.5">
                  <span className="text-caption text-foreground-subtle">{title}</span>
                  <div
                    // A dashboard row is 100px with 16px between: this is the card at its size.
                    className={
                      sample.card.h === 4
                        ? 'h-[448px]'
                        : sample.card.h === 3
                          ? 'h-[332px]'
                          : 'h-[216px]'
                    }
                  >
                    <EnergyCard card={sample.card} data={sample.data} />
                  </div>
                </div>
              ))}
            </div>
          </QueryClientProvider>
        </Section>

        <Section
          title="Reached two ways"
          note="The linked tag, labelled in a hero, plain in a row, and the row's that unlinks on hover; the Matter dialog's picture as the job looks for the device, goes, waits, ends and fails."
        >
          <QueryClientProvider client={MATTER_GALLERY_CACHE}>
            <div className="flex w-full flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <WaysTag ways={GALLERY_WAYS} isLabelled />
                <WaysTag ways={GALLERY_WAYS} />
                <WaysTag ways={GALLERY_WAYS} onUnlink={doNothing} />
              </div>
              <div className="flex flex-wrap gap-6">
                <JoinAnimation phase="searching" done={1} />
                <JoinAnimation phase="working" done={3} />
                <JoinAnimation phase="warning" done={3} />
                <JoinAnimation phase="done" done={6} />
                <JoinAnimation phase="failed" done={2} />
              </div>
            </div>
          </QueryClientProvider>
        </Section>

        {MODBUS_TABS.map((tab) => (
          <Section
            key={tab}
            title={`Modbus · ${tab}`}
            note="The house's Modbus broker over sample data: three gateways, five devices - one silent - two servers found and one ignored, the owner's templates and SolaX's."
          >
            <QueryClientProvider client={MODBUS_GALLERY_CACHE}>
              <MemoryRouter initialEntries={[`/brokers/modbus?tab=${tab}`]}>
                <div className="w-full" data-gallery={`modbus-${tab}`}>
                  <ModbusBrokerPage />
                </div>
              </MemoryRouter>
            </QueryClientProvider>
          </Section>
        ))}

        <Section
          title="Modbus · template editor"
          note="The relay board's template as blocks: a switch on a coil, an input, the firmware scaled, a mode with options; the cards at the side."
        >
          <QueryClientProvider client={MODBUS_GALLERY_CACHE}>
            <MemoryRouter initialEntries={[`/brokers/modbus/templates/${MODBUS_SAMPLE_RELAY_ID}`]}>
              <div className="w-full" data-gallery="modbus-editor">
                <Routes>
                  <Route
                    path="/brokers/modbus/templates/:templateId"
                    element={<ModbusTemplatePage />}
                  />
                </Routes>
              </div>
            </MemoryRouter>
          </QueryClientProvider>
        </Section>

        <BrokerGallery />

        <Section
          title="Add device"
          note="The wizard of integrations v2, state by state as the AD boards draw them: the address with what is heard on the network, recognition, a question, Details, the outcomes, a bridge's button, a cloud account, the options step. The buttons open the real wizard and the change of a connection."
        >
          <AddDeviceGallery />
        </Section>

        <Section
          title="Integration cards"
          note="An integration's card in the Add card picker, offered only when the house has a device it works with, and its settings with the device picker."
        >
          <IntegrationCardsGallery />
        </Section>

        <Section
          title="Trust"
          note="Installing code that isn't official, and an update that adds a card, ask before the API takes them."
        >
          <TrustPromptSample />
        </Section>

        <Section
          title="Matter network"
          note="The fabric as a map: the house in the middle, an access point and a Thread router of another fabric around it, devices round those, a bridge's behind it on dotted links and a silent plug on a dashed red one. Hover a point for its card; drag, zoom and fit."
        >
          <QueryClientProvider client={MATTER_GALLERY_CACHE}>
            <MemoryRouter>
              <div className="w-full">
                <GalleryMatterNetwork />
              </div>
            </MemoryRouter>
          </QueryClientProvider>
        </Section>

        <Section
          title="Pairing and hearing"
          note="Pair devices is the page's primary button; open, it counts down. A listener hearing nothing is a callout with the way to the log."
        >
          <div className="flex w-full flex-col gap-4">
            <div className="flex items-center gap-3">
              <PairingButton pairing={samplePairing(false)} />
              <PairingButton pairing={samplePairing(true)} />
            </div>
            <MemoryRouter>
              <ListenerCallout vendor={SILENT_ZIGBEE} />
              <div className="mt-4 flex flex-col gap-4">
                <PairingPanel vendor={SILENT_ZIGBEE} pairing={samplePairing(true)} devices={[]} />
                <PassedOverPanel vendor={SILENT_ZIGBEE} />
              </div>
            </MemoryRouter>
          </div>
        </Section>

        <Section
          title="Log viewer"
          note="Times in the viewer's zone, levels read from the line, colours the program asked for in the theme's tones."
        >
          <QueryClientProvider client={LOG_CACHE}>
            <div className="w-full">
              <LogViewer
                queryKey={['gallery', 'log']}
                fileName="zigbee2mqtt"
                read={async () =>
                  Promise.resolve({ lines: SAMPLE_LOG, cursor: null, isTruncated: false })
                }
              />
            </div>
          </QueryClientProvider>
        </Section>

        <Section
          title="Install dialog"
          note="Rows of the search, full and compact; an item's own page in two columns, whose left one stays as the rest scrolls; and the models it works with: a few as they are, 131 as a list to search."
        >
          <CatalogueSample />
        </Section>

        <Section
          title="Check mark"
          note="The box of a checkbox for rows that are the control themselves: empty, ticked, partly ticked, warning."
        >
          <PickerKit.CheckMarkSample />
        </Section>

        <Section
          title="Icon well variants"
          note="Each size: neutral, solid (a picker's chosen row), dashed (no room), a tag colour, framed in it, and round (an entity)."
        >
          <PickerKit.IconWellVariantsSample />
        </Section>

        <Section
          title="Hue classes"
          note="Each palette colour as the --hue a tile mixes its wash from, and the neutral grey last."
        >
          <PickerKit.HueClassesSample />
        </Section>

        <Section
          title="Colour swatches with Auto"
          note="A room's eight colours after an Auto choice whose dot is the icon's hue; small and medium. Arrows move through Auto and the swatches as one group."
        >
          <PickerKit.ColorSwatchesVariantsSample />
        </Section>

        <Section
          title="Dialog motion"
          note="Opens out of the button or tile pressed; under 640 px it is a sheet that slides up. Edit room changes the view: the card moves to the form's width and height and the form fades in. The footer's two buttons are laid out evenly."
        >
          <PickerKit.ModalMotionSample />
        </Section>

        <Section
          title="Search box"
          note="The search as a 44 px field for dialogs and panels; in the dialog it sticks under the header rule while the list scrolls, with a fade under it."
        >
          <PickerKit.SearchBoxSample />
        </Section>

        <Section
          title="Group tile"
          note="A room with a reading and eight devices (five and +3, pencil bottom right), a tag (pencil top right), an idle tag with its +, a neutral room that rings when pressed, a tile being dragged."
        >
          <PickerKit.GroupTileSample />
        </Section>

        <Section
          title="Brand tile"
          note="An integration, a package, a container: a logo in place of the glyph and a colour known only at run time, calmed (near-black, near-white and no colour still read); one glyph per kind up to 131 devices, a next step, figures, a failure. Under them the mark at every size."
        >
          <PickerKit.BrandTileSample />
        </Section>

        <Section
          title="Add tile"
          note="Add room, Browse the integrations (a line in place of the dots) and New tag: point at one (or Tab to it) to fill the plus, turn it, drop the icons into the slots one after another and light the dots."
        >
          <PickerKit.AddTileSample />
        </Section>

        <Section
          title="Check group and row"
          note="A foldable group whose heading tick is mixed while some lights are ticked; a plain group naming its rows; rows with a badge, a chosen ground and a button outside the tick."
        >
          <PickerKit.CheckGroupSample />
        </Section>

        <Section
          title="Picker panel"
          note="Single: a None row, floors as sticky headings, arrows from the chosen room, Enter picks, an Add row for a query, the footer's Add room turning the list into a form; the panel fades up and out as it closes. Several: the floors' headings tick their rooms, Clear stays in place when nothing is ticked."
        >
          <PickerKit.PickerPanelSample />
        </Section>

        <Section
          title="Picker trigger"
          note="A field showing the chosen room and its floor (its face fades in after a pick, its chevron turns; type a letter on it to open it searching), and a filter's facet, empty and with a selection and +2."
        >
          <PickerKit.PickerTriggerSample />
        </Section>

        <Section
          title="Picker panel, no search"
          note="Several picks from a short fixed list: the list takes the focus, arrows, Home and End move the light, Space or Enter ticks, Escape closes."
        >
          <PickerKit.PickerNoSearchSample />
        </Section>

        <Section
          title="Row light and icon swap"
          note="Rows that light at once under the pointer and fade out behind it; an icon that grows into place when it changes. The tile ring is in Group tile (press Hall)."
        >
          <PickerKit.RowLitSample />
        </Section>

        <Section
          title="Tinted name and icon"
          note="The icon button in the room's colour (primary while picking); the icon follows the typed name and grows into place, until one is picked."
        >
          <PickerKit.TintedNameIconSample />
        </Section>

        <Section
          title="Lifted choice cards"
          note="Choice cards that lift two pixels under the pointer; the radio's dot grows as one is picked."
        >
          <PickerKit.LiftedChoiceSample />
        </Section>

        <Section
          title="Ticks"
          note="Every selection mark of the app, numbered as in the plan's K19 table: one drawn tick, one growing dot. Status checks (done, copied) stay icons."
        >
          <PickerKit.TicksSample />
        </Section>

        <Section
          title="Segmented, icons only"
          note="Options that show only their icon; each is still named to a screen reader and in its tooltip."
        >
          <PickerKit.IconSegmentedSample />
        </Section>

        <Section
          title="Picker trigger variants"
          note="Medium 38 px dialog triggers with trailing count, note truncation, swap key, invalid monospace state, and facet summaries via pickedSummary."
        >
          <PickerKit.PickerTriggerVariantsSample />
        </Section>

        <Section
          title="Segmented with meta and marker"
          note="Tab or domain counts in tabular numerals and an animated primary marker dot."
        >
          <PickerKit.SegmentedMetaSample />
        </Section>

        <Section
          title="Select field with meta"
          note="Option counts in both the closed field and the end of each dropdown row."
        >
          <PickerKit.SelectFieldMetaSample />
        </Section>

        <Section
          title="Exclude choice chips"
          note="Exclude tone draws chosen chips dashed and struck through, dims their leading mark, and ignores hasCheck."
        >
          <PickerKit.ExcludeChoiceChipsSample />
        </Section>

        <Section
          title="Picker panel, subline note"
          note="noteLayout='subline' puts each option's note underneath its label while keeping meta on the right."
        >
          <PickerKit.PickerPanelSublineSample />
        </Section>

        <Section
          title="Tag form"
          note="One set of fields for the Tags page's dialog and the tag field's form: the icon follows the name until one is picked, a name another tag has is refused, colours keep focus in the name."
        >
          <TagFormSamples />
        </Section>

        <Section
          title="Tag field"
          note="The tag picker: chips folding to two rows with +N, a panel with search, ticks, Add “x” and the Add tag form."
        >
          <TagFieldSamples />
        </Section>

        <Section
          title="Tag tiles"
          note="A tag on many things (the strip folds to +N), one on nothing (fainter, with a + that asks what it groups), one found by a thing it is on (On …), one ringing after a save (Ring plays it again), and the New tag tile: under the pointer its plus turns, glyphs drop into the slots and the colours light up."
        >
          <TagTileSamples />
        </Section>

        <Section
          title="Tags page"
          note="The sample house: a tile per tag, the search finds tags by what they are on, a tile opens its tag out of itself."
        >
          <TagsPageSample />
        </Section>

        <Section
          title="Tags page, no tags"
          note="The empty page: five suggestions, each opening the form filled in, then New tag."
        >
          <TagsPageSample isEmpty />
        </Section>

        <Section
          title="Tag dialogs"
          note="One dialog, its views opened from these buttons: it grows out of the button, moves between views keeping its place, and Escape steps back one."
        >
          <TagsDialogSamples />
        </Section>

        <Section
          title="Room form"
          note="One set of fields for the Areas page's room dialog and the room picker's Add room form: the icon follows the name until one is picked, names already on the floor are not suggested, Auto colours the room in its icon's colour."
        >
          <Areas.RoomFormSamples />
        </Section>

        <Section
          title="Room picker"
          note="The room field: rooms by name under their floors, a search that folds accents and turns into Add “x”, the Add room form in the panel, recents for a device, whole floor and whole house for a scene or a card."
        >
          <Areas.RoomPickerSamples />
        </Section>

        <Section
          title="Room filter"
          note="The Area facet in the Filter sheet: open the sheet, then the facet. Rooms in house order with a tick each, a floor's heading ticks its rooms, No room, a key the house lost under Other, Clear."
        >
          <Areas.RoomFilterSample />
        </Section>

        <Section
          title="Areas page"
          note="The sample house: the house card with its map and ring, a block per floor with room tiles (reading, devices, the Add room tile), the search finds rooms by their devices, a tile opens its room out of itself, tiles drag and move with Alt+arrows."
        >
          <Areas.AreasPageSample />
        </Section>

        <Section
          title="Areas page, no floors"
          note="A house with no floors: the shapes of house that make them in one press."
        >
          <Areas.AreasPageSample variant="new" />
        </Section>

        <Section
          title="Areas page, many devices without a room"
          note="Thirty-six devices in no room: the pill opens them grouped by kind, a heading ticking its group."
        >
          <Areas.AreasPageSample variant="many" />
        </Section>

        <Section
          title="Areas dialogs"
          note="One dialog, its views opened from these buttons: it grows out of the button, moves from a room to its form and back keeping its place, and Escape steps back one."
        >
          <Areas.AreasDialogSamples />
        </Section>

        <Section
          title="Floating windows"
          note="Two packages' windows beside a rail: drag or throw one to a corner, drop it on the other to swap, throw it right to tuck it and click the strip to bring it back, arrows move it, × closes it. A toast tucks the bottom-right one away until it has gone; a reload puts both back where they were."
        >
          <FloatingSample />
        </Section>

        <Section
          title="App windows"
          note="A container's page in a window over the page: drag the bar to an edge or a corner and a frosted zone shows where it lands; let go anywhere else and it stays. Resize from any edge, double-click the bar for Large, reload, hide it as a tab beside the player, open a sixth to be asked which one to close."
        >
          <AppWindowsSample />
        </Section>

        <Section title="Modal" note="Clicking away closes it, unless what it holds is shown once.">
          <Button
            onClick={() => {
              setOpenModal('plain');
            }}
          >
            Open a dialog
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setOpenModal('protected');
            }}
          >
            Open one that keeps a secret
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setOpenModal('device');
            }}
          >
            Open the settings of a device
          </Button>
        </Section>
      </div>

      <QueryClientProvider client={pickerCache}>
        <DeviceDialog
          key={openModal === 'device' ? 'device-open' : 'device-shut'}
          target={openModal === 'device' ? { vendor: SAMPLE_VENDOR, device: aDevice() } : null}
          onClose={() => {
            setOpenModal(null);
          }}
          onSaved={() => {
            setOpenModal(null);
          }}
        />
      </QueryClientProvider>

      <Modal
        isOpen={openModal === 'plain'}
        onClose={() => {
          setOpenModal(null);
        }}
        title="Invite somebody"
        description="They will be able to sign in once they have set a password."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setOpenModal(null);
              }}
            >
              Cancel
            </Button>
            <Button>Send it</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <TextField label="Username" defaultValue="" />
          {/* The dropdown that used to give the whole dialog a scrollbar. */}
          <SelectField
            label="Role"
            options={[
              { value: 'owner', label: 'Owner' },
              { value: 'admin', label: 'Admin' },
              { value: 'member', label: 'Member' },
              { value: 'guest', label: 'Guest' },
            ]}
            value={select}
            onChange={setSelect}
          />
        </div>
      </Modal>

      <Modal
        isOpen={openModal === 'protected'}
        onClose={() => {
          setOpenModal(null);
        }}
        title="Recovery codes"
        description="Shown once. Clicking away will not dismiss this."
        closesOnBackdrop={false}
        footer={
          <Button
            onClick={() => {
              setOpenModal(null);
            }}
          >
            I have saved them
          </Button>
        }
      >
        <p className="font-mono text-ui text-foreground-muted">4f2a-9c71 · 8be3-1d40</p>
      </Modal>
    </div>
  );
}

/** What a swatch needs. */
type SwatchProps = {
  /** The classes under test. */
  readonly className: string;

  /** What the surface is called. */
  readonly children: ReactNode;
};

/**
 * One surface, labelled.
 *
 * @param props - See {@link SwatchProps}.
 * @returns The swatch.
 */
function Swatch(props: SwatchProps) {
  const { className, children } = props;

  return (
    <div
      className={`flex h-16 w-28 items-end rounded-panel p-2 text-caption text-foreground-muted ${className}`}
    >
      {children}
    </div>
  );
}

const root = document.getElementById('root');

if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Gallery />
      <Toaster />
    </StrictMode>,
  );
}
