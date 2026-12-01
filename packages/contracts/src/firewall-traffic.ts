/**
 * The firewall's traffic as it travels: `netwatch` counts it (`event.firewall.traffic`), `core` names it and keeps
 * it, the page reads it (HANDOFF_FIREWALL.md §6.3.8, §9). Only Nebula's own traffic is kept address by address:
 * its ports, the containers it installed and what it opens. The computer's other programs are only counted, by
 * port (U15, U16).
 */
import { z } from 'zod';

import { GEOIP_STATES, FIREWALL_INTERNET_POLICIES, countryCodeSchema } from './firewall.js';
import { timestampSchema } from './timestamp.js';

/** Which way a connection was opened: `in` towards the server, `out` by the server. */
export const TRAFFIC_DIRECTIONS = ['in', 'out'] as const;

/**
 * What became of a connection:
 * - `let_in`: from the internet, let in;
 * - `stopped`: from the internet, stopped by a rule;
 * - `out`: opened by Nebula towards the internet;
 * - `lan`: to or from your network, either way.
 */
export const TRAFFIC_OUTCOMES = ['let_in', 'stopped', 'out', 'lan'] as const;

/** The transport of a connection. */
export const TRAFFIC_PROTOCOLS = ['tcp', 'udp', 'other'] as const;

/** One of {@link TRAFFIC_DIRECTIONS}. */
export type TrafficDirection = (typeof TRAFFIC_DIRECTIONS)[number];
/** One of {@link TRAFFIC_OUTCOMES}. */
export type TrafficOutcome = (typeof TRAFFIC_OUTCOMES)[number];
/** One of {@link TRAFFIC_PROTOCOLS}. */
export type TrafficProtocol = (typeof TRAFFIC_PROTOCOLS)[number];

/**
 * Who listens on a port or opened a connection: a service of the platform by its s6 name (`proxy`, `hub`), a
 * container Nebula installed (`container:zigbee2mqtt`), or a feature package (`package:music`).
 */
export const trafficOwnerSchema = z
  .string()
  .max(160)
  .regex(
    /^(?:[a-z][a-z0-9-]{0,31}|container:[A-Za-z0-9][A-Za-z0-9_.-]{0,127}|package:[a-z0-9@][a-z0-9@/._-]{0,127})$/,
  );

/** An address written canonically, IPv4 or IPv6. */
const remoteSchema = z.string().min(2).max(45);

/** A port, 0 when the transport has none. */
const portSchema = z.int().min(0).max(65_535);

/** A count of bytes: a JSON number is exact up to 2^53. */
const bytesSchema = z.number().int().min(0);

/** One remote address, one way, one port, one owner, in one window. */
export const firewallTrafficRowSchema = z.object({
  remote: remoteSchema,
  direction: z.enum(TRAFFIC_DIRECTIONS),
  outcome: z.enum(TRAFFIC_OUTCOMES),
  protocol: z.enum(TRAFFIC_PROTOCOLS),

  /** The server's port for `in`, the remote's for `out`. */
  port: portSchema,

  /** Who listens (`in`) or opened it (`out`); null when it could not be told. */
  owner: trafficOwnerSchema.nullable(),

  /** Connections opened in the window. */
  connections: z.int().min(0),

  /** Bytes towards the server and away from it, measured in the window. */
  bytesIn: bytesSchema,
  bytesOut: bytesSchema,
});

/** One of {@link firewallTrafficSchema}'s rows. */
export type FirewallTrafficRow = z.output<typeof firewallTrafficRowSchema>;

/** The most rows one message carries; the rest is summed in `others`. */
export const FIREWALL_TRAFFIC_MAX_ROWS = 400;

/** What `netwatch` counted in a few seconds (`event.firewall.traffic`). */
export const firewallTrafficSchema = z.object({
  /** The end of the window. */
  at: timestampSchema,
  seconds: z.int().min(1).max(600),
  rows: z.array(firewallTrafficRowSchema).max(FIREWALL_TRAFFIC_MAX_ROWS),

  /** Nebula's traffic past the cap, without addresses. */
  others: z
    .array(
      z.object({
        direction: z.enum(TRAFFIC_DIRECTIONS),
        outcome: z.enum(TRAFFIC_OUTCOMES),
        connections: z.int().min(0),
        bytesIn: bytesSchema,
        bytesOut: bytesSchema,
      }),
    )
    .max(8),

  /** The computer's other programs: only counted, by port, never listed by address (U16). */
  other: z
    .array(
      z.object({
        direction: z.enum(TRAFFIC_DIRECTIONS),
        protocol: z.enum(TRAFFIC_PROTOCOLS),
        port: portSchema,
        connections: z.int().min(0),
      }),
    )
    .max(200),
});

/** What `netwatch` counted in a few seconds. */
export type FirewallTraffic = z.output<typeof firewallTrafficSchema>;

/**
 * How Nebula reaches the network: `host`, the usual install, where `netwatch` sees the whole computer's
 * connections; `bridge`, where it sees only the container's.
 */
export const NETWATCH_NETWORKS = ['host', 'bridge', 'unknown'] as const;

/** What `netwatch` can do here, every 30 seconds (`event.firewall.status`). */
export const firewallStatusSchema = z.object({
  at: timestampSchema,

  /** Whether it can change the kernel's firewall: the container has NET_ADMIN. */
  canAdmin: z.boolean(),

  /** Whether it reads the kernel's connections (the `conntrack` tool works). */
  canWatch: z.boolean(),

  /** Whether the computer measures each connection's bytes (`nf_conntrack_acct`). */
  hasBytes: z.boolean(),

  network: z.enum(NETWATCH_NETWORKS),

  /** Started with `FIREWALL_OFF=1`: every rule paused, connections still counted. */
  isPaused: z.boolean(),

  /** Your network: the ranges that always get in. */
  home: z.array(z.string().max(49)).max(64),

  /** Why it can't watch, in English; null when it can. */
  reason: z.string().max(300).nullable(),

  /** Whether the rules are in the kernel now: false when the firewall is off or paused, or the last apply failed. */
  isApplied: z.boolean().default(false),

  /** Why the rules could not be applied, in English; null when they were (or there was nothing to apply). */
  applyError: z.string().max(300).nullable().default(null),

  /** Connections each blocking rule stopped since the last status. */
  hits: z
    .array(z.object({ id: z.uuid(), count: z.int().min(1) }))
    .max(10_000)
    .default([]),
});

/** What `netwatch` can do here. */
export type FirewallStatus = z.output<typeof firewallStatusSchema>;

/** One address of the last five minutes, as the Activity list shows it. */
export const firewallLiveRowSchema = z.object({
  remote: remoteSchema,
  direction: z.enum(TRAFFIC_DIRECTIONS),
  outcome: z.enum(TRAFFIC_OUTCOMES),
  protocol: z.enum(TRAFFIC_PROTOCOLS),
  port: portSchema,

  /** What part of Nebula it was for: `web`, `mqtt`, `integrations`, `container:<name>`, `package:<id>`… */
  service: z.string().max(170),

  country: countryCodeSchema.nullable(),
  asn: z.int().nullable(),
  org: z.string().max(120).nullable(),

  /** A device of the house at that address, by name. */
  device: z.string().max(200).nullable(),

  /** Somebody of the house whose session was last seen at that address. */
  person: z.string().max(200).nullable(),

  /** Connections in the last five minutes, and per 30 seconds, oldest first. */
  connections: z.int().min(0),
  buckets: z.array(z.int().min(0)).length(10),

  bytes: bytesSchema,
  lastAt: timestampSchema,
});

/** One address of the last five minutes. */
export type FirewallLiveRow = z.output<typeof firewallLiveRowSchema>;

/** The most addresses the Activity list holds. */
export const FIREWALL_LIVE_MAX_ROWS = 300;

/**
 * The last five minutes, as they change (`event.firewall.live`): the rows that changed and the addresses that
 * left; `isFull` when `rows` is the whole list.
 */
export const firewallLiveSchema = z.object({
  at: timestampSchema,
  isFull: z.boolean(),
  rows: z.array(firewallLiveRowSchema).max(FIREWALL_LIVE_MAX_ROWS),
  removed: z.array(remoteSchema).max(FIREWALL_LIVE_MAX_ROWS),
});

/** The last five minutes, as they change. */
export type FirewallLive = z.output<typeof firewallLiveSchema>;

/** The periods the page shows. */
export const FIREWALL_PERIODS = ['1h', '24h', '7d', '30d'] as const;

/** One of {@link FIREWALL_PERIODS}. */
export type FirewallPeriod = (typeof FIREWALL_PERIODS)[number];

/** The four kinds of traffic the page's tiles and filters name: your network, let in, going out, stopped. */
export const FIREWALL_KINDS = ['lan', 'in', 'out', 'stopped'] as const;

/** One of {@link FIREWALL_KINDS}. */
export type FirewallKind = (typeof FIREWALL_KINDS)[number];

/** Who the page can narrow to: the people of the house, the trusted sessions and tokens (by their addresses). */
export const FIREWALL_WHO = ['people', 'trusted'] as const;

/** One of {@link FIREWALL_WHO}. */
export type FirewallWho = (typeof FIREWALL_WHO)[number];

/**
 * A comma-separated list in a query string: `country=IT,DE`. Absent is an empty list (no narrowing).
 *
 * @param item - One value.
 * @param max - How many at most.
 * @returns The schema.
 */
function commaList<T extends z.ZodType<unknown, string>>(item: T, max: number) {
  return z
    .string()
    .max(4096)
    .transform((value) => value.split(',').filter((part) => part !== ''))
    .pipe(z.array(item).max(max))
    .optional()
    .transform((list) => list ?? []);
}

/** The query of `GET /api/v1/firewall/summary`: the period, and what narrows it (every list empty: all of it). */
export const firewallSummaryQuerySchema = z.object({
  period: z.enum(FIREWALL_PERIODS).default('24h'),
  kind: commaList(z.enum(FIREWALL_KINDS), FIREWALL_KINDS.length),
  country: commaList(countryCodeSchema, 250),
  service: commaList(z.string().min(1).max(170), 24),
  who: commaList(z.enum(FIREWALL_WHO), FIREWALL_WHO.length),
});

/** What narrows the summary. */
export type FirewallSummaryQuery = z.output<typeof firewallSummaryQuerySchema>;

/** Connections by what became of them. */
const tallySchema = z.object({
  lan: z.int().min(0),
  letIn: z.int().min(0),
  stopped: z.int().min(0),
  out: z.int().min(0),
});

/** What `GET /api/v1/firewall/summary` answers: everything the page draws for a period. */
export const firewallSummarySchema = z.object({
  period: z.enum(FIREWALL_PERIODS),
  from: timestampSchema,
  to: timestampSchema,

  /** The width of one bar of `series`, in seconds. */
  bucketSeconds: z.int().min(1),

  totals: tallySchema.extend({
    bytesIn: bytesSchema,
    bytesOut: bytesSchema,

    /** The same period just before, for "6% more than yesterday". */
    previousConnections: z.int().min(0),

    /** The same period just before, for the let in, stopped and data tiles' comparisons. */
    previousLetIn: z.int().min(0),
    previousStopped: z.int().min(0),
    previousBytesIn: bytesSchema,

    /** The same period just before, for the your network and going out tiles. */
    previousLan: z.int().min(0).default(0),
    previousOut: z.int().min(0).default(0),

    /** Distinct addresses and countries let in, and stopped. */
    addressesIn: z.int().min(0),
    countriesIn: z.int().min(0),
    addressesStopped: z.int().min(0),
    countriesStopped: z.int().min(0),
  }),

  /** One bar per bucket, oldest first. */
  series: z.array(
    tallySchema.extend({ at: timestampSchema, bytesIn: bytesSchema, bytesOut: bytesSchema }),
  ),

  /** Per country, from the internet only. */
  countries: z.array(
    z.object({
      country: countryCodeSchema,
      letIn: z.int().min(0),
      stopped: z.int().min(0),
      out: z.int().min(0),
      addresses: z.int().min(0),
    }),
  ),

  /** The addresses the Who filter stood for, so the live list narrows the same way; null without it. */
  whoAddresses: z.array(z.string().max(64)).max(4000).nullable().default(null),

  /** Connections per part of Nebula, and `other`: the computer's other programs, only counted. */
  services: z.array(
    z.object({
      service: z.string().max(170),
      /** The server's ports it was reached on, the first few; empty for what only goes out. */
      ports: z.array(portSchema).max(8),
      connections: z.int().min(0),
    }),
  ),
});

/** Everything the page draws for a period. */
export type FirewallSummary = z.output<typeof firewallSummarySchema>;

/** What `GET /api/v1/firewall/status` answers: the line under the page's title, and its notices. */
export const firewallOverviewSchema = z.object({
  /** What `netwatch` last said; null when it never did. */
  netwatch: firewallStatusSchema.nullable(),

  /** No word from `netwatch` for a while: the numbers stop at `netwatch.at`. */
  isStale: z.boolean(),

  enabled: z.boolean(),
  offUntil: timestampSchema.nullable(),
  internet: z.enum(FIREWALL_INTERNET_POLICIES),
  countries: z.array(countryCodeSchema),
  geoip: z.enum(GEOIP_STATES),

  /** The country the asking page is connected from; null on your network or without location data. */
  callerCountry: countryCodeSchema.nullable().default(null),

  /** Where the house is, for the map's pin; null when it was never placed. */
  home: z
    .object({ latitude: z.number(), longitude: z.number(), label: z.string().max(120) })
    .nullable(),
});

/** The line under the page's title, and its notices. */
export type FirewallOverview = z.output<typeof firewallOverviewSchema>;

/** A sign-in to the MQTT broker refused (`event.firewall.auth_failed`). */
export const firewallAuthFailedSchema = z.object({
  /** The address as the socket said it: `api` writes it canonically. */
  remote: z.string().min(2).max(64),
  clientId: z.string().max(256),
  username: z.string().max(120).nullable(),
});

/** A sign-in to the MQTT broker refused. */
export type FirewallAuthFailed = z.output<typeof firewallAuthFailedSchema>;
