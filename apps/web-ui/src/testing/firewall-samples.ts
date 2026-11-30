/**
 * A day of a home server's firewall, for the gallery and the tests: the shapes of the boards FW-Page and FW-Local,
 * with addresses of public services and documentation ranges.
 */
import type {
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
  },
  isStale: false,
  enabled: true,
  offUntil: null,
  internet: 'countries',
  countries: ['IT', 'CH'],
  geoip: 'ready',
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
