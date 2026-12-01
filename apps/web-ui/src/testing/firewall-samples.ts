/**
 * A day of a home server's firewall, for the gallery and the tests: the shapes of the boards FW-Page and FW-Local,
 * with addresses of public services and documentation ranges.
 */
import type {
  FirewallAddressDetail,
  FirewallAddresses,
  FirewallRule,
  FirewallTrusted,
  SettingsResponse,
  FirewallLiveRow,
  FirewallOverview,
  FirewallSummary,
  GeoipStatus,
} from '@nebulahome/contracts';

import { EMPTY_ACTIVITY, takeLive, type ActivityState } from '@/firewall/live-activity';

/** The moment the samples are taken at. */
export const SAMPLE_NOW = Date.parse('2026-11-30T21:30:00Z');

/** The state the page's title line reads. */
export const SAMPLE_OVERVIEW: FirewallOverview = {
  netwatch: {
    at: new Date(SAMPLE_NOW - 10_000),
    canAdmin: true,
    canWatch: true,
    hasBytes: true,
    network: 'host',
    isPaused: false,
    home: ['192.168.1.0/24'],
    reason: null,
    isApplied: true,
    applyError: null,
    hits: [],
  },
  isStale: false,
  enabled: true,
  offUntil: null,
  internet: 'countries',
  countries: ['IT', 'CH'],
  geoip: 'ready',
  callerCountry: 'IT',
  home: { latitude: 45.46, longitude: 9.19, label: 'Home · Milan' },
};

/**
 * A wave over the day, so the bars look like a day of a house.
 *
 * @param index - The bar.
 * @param base - The middle of the wave.
 * @param swing - How far it swings.
 * @returns The value.
 */
const wave = (index: number, base: number, swing: number): number =>
  Math.max(0, Math.round(base + swing * Math.sin((index / 48) * Math.PI * 2 - 1.2)));

/** The last 24 hours. */
export const SAMPLE_SUMMARY: FirewallSummary = {
  period: '24h',
  from: new Date(SAMPLE_NOW - 86_400_000),
  to: new Date(SAMPLE_NOW),
  bucketSeconds: 1800,
  totals: {
    lan: 41_100,
    letIn: 1712,
    stopped: 1629,
    out: 3780,
    bytesIn: 2_410_000_000,
    bytesOut: 612_000_000,
    previousConnections: 45_400,
    previousLetIn: 1_590,
    previousStopped: 1_410,
    previousBytesIn: 2_180_000_000,
    previousLan: 39_400,
    previousOut: 3_900,
    addressesIn: 4,
    countriesIn: 3,
    addressesStopped: 150,
    countriesStopped: 18,
  },
  series: [...Array<number>(48).keys()].map((index) => ({
    at: new Date(SAMPLE_NOW - 86_400_000 + index * 1_800_000),
    lan: wave(index, 856, 300),
    letIn: wave(index, 36, 18),
    stopped: index === 11 || index === 12 ? 142 : wave(index, 30, 12),
    out: wave(index, 79, 30),
    bytesIn: wave(index, 50_000_000, 30_000_000),
    bytesOut: wave(index, 12_000_000, 6_000_000),
  })),
  countries: [
    { country: 'IT', letIn: 1035, stopped: 367, out: 0, addresses: 9 },
    { country: 'US', letIn: 0, stopped: 398, out: 2140, addresses: 41 },
    { country: 'DE', letIn: 14, stopped: 212, out: 310, addresses: 19 },
    { country: 'NL', letIn: 0, stopped: 166, out: 0, addresses: 12 },
    { country: 'CN', letIn: 0, stopped: 141, out: 0, addresses: 22 },
    { country: 'RU', letIn: 0, stopped: 88, out: 0, addresses: 9 },
    { country: 'FR', letIn: 0, stopped: 61, out: 120, addresses: 6 },
    { country: 'GB', letIn: 640, stopped: 44, out: 610, addresses: 6 },
    { country: 'BR', letIn: 0, stopped: 37, out: 0, addresses: 4 },
    { country: 'VN', letIn: 0, stopped: 29, out: 0, addresses: 3 },
    { country: 'CH', letIn: 23, stopped: 0, out: 0, addresses: 1 },
    { country: 'SE', letIn: 0, stopped: 0, out: 600, addresses: 0 },
    { country: 'IE', letIn: 0, stopped: 0, out: 340, addresses: 0 },
  ],
  whoAddresses: null,
  services: [
    { service: 'mqtt', ports: [1883], connections: 31_400 },
    { service: 'integrations', ports: [], connections: 7930 },
    { service: 'web', ports: [8080, 8443], connections: 4318 },
    { service: 'cloud', ports: [], connections: 3780 },
    { service: 'container:zigbee2mqtt', ports: [8099], connections: 371 },
    { service: 'other', ports: [], connections: 412 },
  ],
};

/** Nothing from the internet: the honest, most common first state (board FW-Local). */
export const SAMPLE_LOCAL_SUMMARY: FirewallSummary = {
  ...SAMPLE_SUMMARY,
  totals: {
    ...SAMPLE_SUMMARY.totals,
    letIn: 0,
    stopped: 0,
    addressesIn: 0,
    countriesIn: 0,
    addressesStopped: 0,
    countriesStopped: 0,
  },
  series: SAMPLE_SUMMARY.series.map((bar) => ({ ...bar, letIn: 0, stopped: 0 })),
  countries: SAMPLE_SUMMARY.countries
    .filter((each) => each.out > 0)
    .map((each) => ({ ...each, letIn: 0, stopped: 0, addresses: 0 })),
};

/**
 * One address of the live list.
 *
 * @param remote - The address.
 * @param ago - How long ago it was last seen, in milliseconds.
 * @param extra - What differs from a visitor of the web interface.
 * @returns The row.
 */
function live(remote: string, ago: number, extra: Partial<FirewallLiveRow>): FirewallLiveRow {
  return {
    remote,
    direction: 'in',
    outcome: 'let_in',
    protocol: 'tcp',
    port: 8443,
    service: 'web',
    country: null,
    asn: null,
    org: null,
    device: null,
    person: null,
    connections: 1,
    buckets: [0, 1, 0, 2, 1, 0, 3, 1, 2, 1],
    bytes: 90_000,
    lastAt: new Date(SAMPLE_NOW - ago),
    ...extra,
  };
}

/** The last five minutes, one row per address. */
export const SAMPLE_LIVE: readonly FirewallLiveRow[] = [
  live('151.38.112.7', 0, {
    country: 'IT',
    org: 'WIND TRE S.P.A.',
    person: 'bobby',
    connections: 61,
    bytes: 9_800_000,
    buckets: [2, 3, 4, 5, 6, 5, 7, 8, 9, 12],
  }),
  live('192.168.1.30', 2000, {
    outcome: 'lan',
    service: 'mqtt',
    port: 1883,
    device: 'Shelly Pro 3EM · Panel',
    connections: 1204,
    bytes: 2_100_000,
    buckets: [120, 118, 121, 119, 122, 120, 121, 119, 122, 122],
  }),
  live('46.37.14.9', 20_000, {
    country: 'IT',
    org: 'Seeweb',
    connections: 31,
    bytes: 14_000,
    buckets: [0, 0, 3, 6, 9, 7, 4, 2, 0, 0],
  }),
  live('5.75.140.22', 180_000, {
    country: 'DE',
    org: 'Hetzner Online',
    connections: 14,
    buckets: [3, 0, 0, 4, 0, 0, 4, 0, 3, 0],
  }),
  live('192.168.1.41', 1000, {
    direction: 'out',
    outcome: 'lan',
    service: 'integrations',
    port: 80,
    device: 'Shelly Plus 1 · Kitchen',
    connections: 96,
    bytes: 140_000,
    buckets: [10, 9, 10, 9, 10, 9, 10, 9, 10, 10],
  }),
  live('35.186.224.25', 3000, {
    direction: 'out',
    outcome: 'out',
    service: 'package:music',
    port: 443,
    country: 'SE',
    org: 'Spotify',
    connections: 18,
    bytes: 6_200_000,
  }),
  live('93.41.200.18', 120_000, {
    country: 'IT',
    org: 'Fastweb',
    person: 'giulia',
    connections: 12,
    bytes: 1_100_000,
  }),
  live('192.168.1.57', 4000, {
    direction: 'out',
    outcome: 'lan',
    service: 'integrations',
    port: 6638,
    device: 'SLZB-06 · Zigbee coordinator',
    connections: 1,
    bytes: 48_000_000,
    buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  }),
  live('192.168.1.12', 12_000, {
    outcome: 'lan',
    service: 'container:zigbee2mqtt',
    port: 8099,
    device: 'Hallway tablet',
    connections: 38,
    bytes: 4_400_000,
  }),
  live('140.82.121.6', 240_000, {
    direction: 'out',
    outcome: 'out',
    service: 'updates',
    port: 443,
    country: 'US',
    org: 'GitHub',
    connections: 2,
    bytes: 380_000,
    buckets: [0, 0, 1, 0, 0, 0, 0, 1, 0, 0],
  }),
  live('2001:db8:a1b2:7e00:1234:5678:9abc:23', 300_000 - 10_000, {
    outcome: 'lan',
    device: 'bobby’s iPhone',
    connections: 214,
    bytes: 18_200_000,
  }),
];

/** The live list as the Activity card starts from it. */
export const SAMPLE_ACTIVITY: ActivityState = takeLive(EMPTY_ACTIVITY, {
  at: new Date(SAMPLE_NOW),
  isFull: true,
  rows: [...SAMPLE_LIVE],
  removed: [],
});

/** The location data, up to date, updating at the quietest time. */
export const SAMPLE_GEOIP: GeoipStatus = {
  state: 'ready',
  updatedAt: new Date(SAMPLE_NOW - 17 * 3_600_000),
  sizeBytes: 84_091_975,
  error: null,
  errorAt: null,
  nextAt: new Date(SAMPLE_NOW + 7 * 3_600_000),
  auto: true,
  schedule: { mode: 'quietest', time: '04:00', timezone: 'Europe/Rome' },
  quietTime: {
    state: 'ready',
    time: '04:10',
    quietFrom: '02:30',
    quietTo: '05:40',
    daysOfData: 14,
    daysNeeded: 3,
    profile: [...Array<number>(96).keys()].map(
      (index) => 10 + 40 * Math.max(0, Math.sin(((index - 24) / 96) * Math.PI * 2)),
    ),
    reason: null,
    timezone: 'Europe/Rome',
  },
};

/** An address blocked automatically, as its dialog shows it (board FW-Address). */
export const SAMPLE_ADDRESS: FirewallAddressDetail = {
  remote: '46.37.14.9',
  country: 'IT',
  asn: 12_637,
  org: 'Seeweb',
  range: { cidr: '46.37.0.0/18', size: 16_384 },
  status: {
    state: 'auto',
    ruleId: '00000000-0000-4000-8000-000000000002',
    ruleTarget: '46.37.14.9',
    until: new Date(SAMPLE_NOW + 41 * 60_000),
    note: 'It kept sending after being slowed down for 5 minutes.',
    name: null,
    failedSignIns: 6,
    trusted: null,
  },
  isYours: false,
  firstAt: new Date(SAMPLE_NOW - 43 * 60_000),
  lastAt: new Date(SAMPLE_NOW - 20_000),
  requests: 254,
  stopped: 31,
  ports: [8443, 1883],
  bars: Array.from({ length: 24 }, (empty, index) => ({
    at: new Date(SAMPLE_NOW - (23 - index) * 300_000),
    connections: [0, 0, 0, 0, 0, 0, 3, 41, 63, 22, 9][index - 7] ?? 0,
    stopped: index >= 13 ? 2 : 0,
  })),
  latest: [
    {
      kind: 'connection',
      time: new Date(SAMPLE_NOW - 38 * 60_000),
      lastAt: new Date(SAMPLE_NOW - 8000),
      service: 'web',
      port: 8443,
      outcome: 'stopped',
      connections: 19,
    },
    {
      kind: 'event',
      time: new Date(SAMPLE_NOW - 38 * 60_000),
      event: 'blocked_auto',
      details: { note: 'It kept sending after being slowed down for 5 minutes.' },
    },
    {
      kind: 'request',
      time: new Date(SAMPLE_NOW - 42 * 60_000),
      lastAt: new Date(SAMPLE_NOW - 38 * 60_000),
      method: 'GET',
      path: '/api/v1/devices',
      status: 429,
      repeats: 223,
      bytes: 22_300,
      durationMs: 1,
      userAgent: 'python-requests/2.31',
      username: null,
    },
    {
      kind: 'request',
      time: new Date(SAMPLE_NOW - 43 * 60_000),
      lastAt: new Date(SAMPLE_NOW - 42 * 60_000),
      method: 'POST',
      path: '/api/v1/auth/login',
      status: 401,
      repeats: 6,
      bytes: 1200,
      durationMs: 310,
      userAgent: 'python-requests/2.31',
      username: 'admin',
    },
  ],
  network: { asn: 12_637, org: 'Seeweb', others: 2 },
};

/** The address list of the last 24 hours (board FW-Addresses). */
export const SAMPLE_ADDRESSES: FirewallAddresses = {
  total: 5,
  all: 214,
  nextCursor: null,
  items: [
    ['151.38.112.7', 'IT', 'Vodafone Italia', 'bobby', 'person', ['web'], 612, 42e6, 0],
    ['2.228.10.44', 'IT', 'Aruba', null, 'rule', ['web'], 204, 31e3, 18],
    ['46.37.14.9', 'IT', 'Seeweb', null, 'auto', ['web', 'mqtt'], 285, 14e3, 0.3],
    ['5.75.140.22', 'DE', 'Hetzner Online', null, 'trusted', ['web'], 14, 2e5, 3],
    [
      '2001:db8:4f8:3a1e::17',
      'DE',
      'Hetzner Online',
      null,
      'country',
      ['container:zigbee2mqtt'],
      9,
      0,
      41,
    ],
  ].map(([remote, country, org, person, state, services, connections, bytes, minutes]) => ({
    remote: String(remote),
    country: String(country),
    asn: null,
    org: String(org),
    person: person === null ? null : String(person),
    state: state as FirewallAddresses['items'][number]['state'],
    services: services as string[],
    connections: Number(connections),
    bytes: Number(bytes),
    firstAt: new Date(SAMPLE_NOW - 3_600_000),
    lastAt: new Date(SAMPLE_NOW - Number(minutes) * 60_000),
  })),
};

/** The rules in force (board FWS-Settings). */
export const SAMPLE_RULES: FirewallRule[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'block',
    target: '2.228.10.0/24',
    asn: null,
    org: 'Aruba',
    size: 256,
    scope: 'nebula',
    until: new Date(SAMPLE_NOW + 86_400_000),
    note: 'Aruba hosting, sign-in attempts',
    createdBy: 'bobby',
    autoLevel: null,
    hits: 312,
    createdAt: new Date(SAMPLE_NOW - 86_400_000),
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    kind: 'auto',
    target: '46.37.14.9',
    asn: null,
    org: 'Seeweb',
    size: 1,
    scope: 'nebula',
    until: new Date(SAMPLE_NOW + 41 * 60_000),
    note: 'Kept sending after being slowed down',
    createdBy: null,
    autoLevel: 1,
    hits: 31,
    createdAt: new Date(SAMPLE_NOW - 19 * 60_000),
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    kind: 'block',
    target: null,
    asn: 9009,
    org: 'M247 Europe',
    size: 1894,
    scope: 'web',
    until: null,
    note: 'A hosting network used by VPNs',
    createdBy: 'bobby',
    autoLevel: null,
    hits: 88,
    createdAt: new Date(SAMPLE_NOW - 7 * 86_400_000),
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    kind: 'allow',
    target: '81.2.69.160',
    asn: null,
    org: null,
    size: 1,
    scope: 'nebula',
    until: null,
    note: 'bobby, office in London',
    createdBy: 'bobby',
    autoLevel: null,
    hits: 640,
    createdAt: new Date(SAMPLE_NOW - 30 * 86_400_000),
  },
];

/** The sessions and tokens that may be trusted. */
export const SAMPLE_TRUSTED: FirewallTrusted[] = [
  {
    kind: 'token',
    id: '00000000-0000-4000-8000-0000000000a1',
    name: 'Solar forecast script',
    person: 'bobby',
    trusted: true,
    lastIp: '5.75.140.22',
    country: 'DE',
    org: 'Hetzner Online',
    lastSeenAt: new Date(SAMPLE_NOW - 3 * 60_000),
    isThis: false,
  },
  {
    kind: 'session',
    id: '00000000-0000-4000-8000-0000000000a2',
    name: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
    person: 'bobby',
    trusted: false,
    lastIp: '192.168.1.20',
    country: null,
    org: null,
    lastSeenAt: new Date(SAMPLE_NOW),
    isThis: true,
  },
];

/** The firewall's settings, as the settings page reads them. */
export const SAMPLE_FIREWALL_SETTINGS: SettingsResponse = {
  items: [
    ['firewall.internet', 'countries'],
    ['firewall.countries', ['CH', 'IT']],
    ['firewall.auto.passwords', { enabled: true, threshold: 10 }],
    ['firewall.auto.requests', { enabled: true }],
    ['firewall.auto.mqtt', { enabled: true }],
    [
      'firewall.proxies',
      [{ address: '192.168.1.6', header: 'forwarded', name: 'traefik on the server' }],
    ],
  ].map(([key, value]) => ({
    key: key as string,
    value: value as SettingsResponse['items'][number]['value'],
    defaultValue: null,
    description: '',
    updatedAt: new Date(SAMPLE_NOW),
    updatedBy: null,
  })),
};
