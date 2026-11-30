/**
 * The firewall's addresses and their requests (HANDOFF_FIREWALL.md §9.2, §10.3; boards FW-Addresses, FW-Address,
 * FW-Address-States, FW-Requests), and its rules (§10.4; FWS-Settings, FWS-Rule, FW-Block).
 */
import { z } from 'zod';

import { FIREWALL_PERIODS } from './firewall-traffic.js';
import { countryCodeSchema } from './firewall.js';
import { timestampSchema } from './timestamp.js';

/**
 * What the firewall does with an address, the first thing its dialog says:
 * - `lan`: your network, never blocked; `device` when it is a device of the house;
 * - `person`: somebody of the house signed in from it; `trusted`: a trusted session or token was last seen there;
 * - `let_in`: let in from the internet; `country`: stopped by the country rule (or Nobody);
 * - `rule`: blocked by a rule; `auto`: blocked automatically; `allowed`: always allowed by a rule;
 * - `opened`: only ever reached by Nebula, going out.
 */
export const ADDRESS_STATES = [
  'lan',
  'device',
  'person',
  'trusted',
  'let_in',
  'country',
  'rule',
  'auto',
  'allowed',
  'opened',
] as const;

/** One of {@link ADDRESS_STATES}. */
export type AddressState = (typeof ADDRESS_STATES)[number];

/** An address written canonically; an IPv6 /64 is written with its prefix. */
export const firewallAddressSchema = z.string().min(2).max(49);

/** What the firewall does with an address, and why. */
export const firewallAddressStatusSchema = z.object({
  state: z.enum(ADDRESS_STATES),
  /** The rule that decides it, for `rule`, `auto` and `allowed`. */
  ruleId: z.uuid().nullable(),
  /** What that rule names: an address, a range, or a network as `AS<number>`. */
  ruleTarget: z.string().max(60).nullable(),
  /** When the rule ends; null for always. */
  until: timestampSchema.nullable(),
  /** The rule's note, or why it was made automatically. */
  note: z.string().max(200).nullable(),
  /** The person, device or trusted session or token named. */
  name: z.string().max(200).nullable(),
  /** Failed sign-ins from it in the last 10 minutes. */
  failedSignIns: z.int().min(0),
  /** For `trusted`: the session or token, to stop trusting it. */
  trusted: z
    .object({ kind: z.enum(['session', 'token']), id: z.uuid() })
    .nullable()
    .default(null),
});

/** What the firewall does with an address. */
export type FirewallAddressStatus = z.output<typeof firewallAddressStatusSchema>;

/** One address of the list. */
export const firewallAddressRowSchema = z.object({
  remote: firewallAddressSchema,
  country: countryCodeSchema.nullable(),
  asn: z.int().nullable(),
  org: z.string().max(120).nullable(),
  person: z.string().max(200).nullable(),
  state: z.enum(ADDRESS_STATES),
  /** The parts of Nebula it reached or that reached it, by `core`'s keys. */
  services: z.array(z.string().max(170)).max(8),
  connections: z.int().min(0),
  bytes: z.number().int().min(0),
  firstAt: timestampSchema,
  lastAt: timestampSchema,
});

/** One address of the list. */
export type FirewallAddressRow = z.output<typeof firewallAddressRowSchema>;

/** The query of `GET /api/v1/firewall/addresses`. */
export const firewallAddressesQuerySchema = z.object({
  period: z.enum(FIREWALL_PERIODS).default('24h'),
  q: z.string().max(100).optional(),
  country: countryCodeSchema.optional(),
  asn: z.coerce.number().int().min(1).optional(),
  state: z.enum(ADDRESS_STATES).optional(),
  /** Where the page starts: how many rows to skip. */
  cursor: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

/** What `GET /api/v1/firewall/addresses` answers. */
export const firewallAddressesSchema = z.object({
  items: z.array(firewallAddressRowSchema),
  /** How many match, and how many there are in the period. */
  total: z.int().min(0),
  all: z.int().min(0),
  nextCursor: z.int().nullable(),
});

/** What `GET /api/v1/firewall/addresses` answers. */
export type FirewallAddresses = z.output<typeof firewallAddressesSchema>;

/**
 * One line of an address's requests: a call to the API (a run of repeats), something the firewall did, or
 * connections to a port that carries no request the server could read.
 */
export const firewallRequestItemSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('request'),
    time: timestampSchema,
    lastAt: timestampSchema,
    method: z.string().max(10),
    path: z.string().max(300),
    status: z.int(),
    repeats: z.int().min(1),
    bytes: z.int().min(0),
    durationMs: z.int().min(0),
    userAgent: z.string().max(200).nullable(),
    username: z.string().max(120).nullable(),
  }),
  z.object({
    kind: z.literal('event'),
    time: timestampSchema,
    event: z.string().max(40),
    details: z.record(z.string(), z.unknown()),
  }),
  z.object({
    kind: z.literal('connection'),
    time: timestampSchema,
    lastAt: timestampSchema,
    service: z.string().max(170),
    port: z.int().nullable(),
    outcome: z.string().max(20),
    connections: z.int().min(0),
  }),
]);

/** One line of an address's requests. */
export type FirewallRequestItem = z.output<typeof firewallRequestItemSchema>;

/** Which requests a chip keeps: answered (2xx, 3xx), refused by the server (4xx, 5xx), stopped by the firewall. */
export const REQUEST_RESULTS = ['all', 'answered', 'refused', 'stopped'] as const;

/** The query of `GET /api/v1/firewall/addresses/:ip/requests`. */
export const firewallRequestsQuerySchema = z.object({
  q: z.string().max(100).optional(),
  result: z.enum(REQUEST_RESULTS).default('all'),
  /** Only what came before this moment: the `nextCursor` of the page before. */
  cursor: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/** What `GET /api/v1/firewall/addresses/:ip/requests` answers. */
export const firewallRequestsSchema = z.object({
  items: z.array(firewallRequestItemSchema),
  totals: z.object({
    all: z.int().min(0),
    answered: z.int().min(0),
    refused: z.int().min(0),
    stopped: z.int().min(0),
  }),
  nextCursor: z.string().nullable(),
});

/** What `GET /api/v1/firewall/addresses/:ip/requests` answers. */
export type FirewallRequests = z.output<typeof firewallRequestsSchema>;

/** What `GET /api/v1/firewall/addresses/:ip` answers: the address's dialog. */
export const firewallAddressDetailSchema = z.object({
  remote: firewallAddressSchema,
  country: countryCodeSchema.nullable(),
  asn: z.int().nullable(),
  org: z.string().max(120).nullable(),
  /** The network the operator announces it in, for "Its whole range". */
  range: z.object({ cidr: z.string().max(49), size: z.number().min(0) }).nullable(),
  status: firewallAddressStatusSchema,
  /** Whether it is the address the asking page is connected from. */
  isYours: z.boolean(),
  firstAt: timestampSchema.nullable(),
  lastAt: timestampSchema.nullable(),
  requests: z.int().min(0),
  stopped: z.int().min(0),
  ports: z.array(z.int()).max(8),
  /** The last two hours, 24 bars of five minutes, oldest first. */
  bars: z.array(
    z.object({ at: timestampSchema, connections: z.int().min(0), stopped: z.int().min(0) }),
  ),
  latest: z.array(firewallRequestItemSchema).max(5),
  /** Other addresses of the same network seen today. */
  network: z.object({ asn: z.int(), org: z.string().max(120), others: z.int().min(0) }).nullable(),
});

/** The address's dialog. */
export type FirewallAddressDetail = z.output<typeof firewallAddressDetailSchema>;

// ---------------------------------------------------------------------------------------------
// Rules (HANDOFF_FIREWALL.md §9.2)
// ---------------------------------------------------------------------------------------------

/** What a rule does: block, always allow, or a block made automatically. */
export const FIREWALL_RULE_KINDS = ['block', 'allow', 'auto'] as const;

/** Where a rule applies: every port of Nebula, or only the web interface. */
export const FIREWALL_RULE_SCOPES = ['nebula', 'web'] as const;

/** How long a rule made by hand lasts. */
export const FIREWALL_RULE_DURATIONS = ['1h', '1d', '1w', 'always'] as const;

/** A rule, as the settings and the page show it. */
export const firewallRuleSchema = z.object({
  id: z.uuid(),
  kind: z.enum(FIREWALL_RULE_KINDS),
  /** An address or a range; null for a network. */
  target: z.string().max(49).nullable(),
  /** A network by AS number; null for an address or a range. */
  asn: z.int().nullable(),
  /** The network's name, from the location data. */
  org: z.string().max(120).nullable(),
  /** How many addresses a range covers, or how many ranges a network announces. */
  size: z.number().min(0),
  scope: z.enum(FIREWALL_RULE_SCOPES),
  until: timestampSchema.nullable(),
  note: z.string().max(200),
  createdBy: z.string().max(200).nullable(),
  autoLevel: z.int().nullable(),
  hits: z.number().int().min(0),
  createdAt: timestampSchema,
});

/** A rule. */
export type FirewallRule = z.output<typeof firewallRuleSchema>;

/** What `GET /api/v1/firewall/rules` answers. */
export const firewallRulesSchema = z.object({ items: z.array(firewallRuleSchema) });

/** The body of `POST /api/v1/firewall/rules` and of `POST /api/v1/firewall/block`. */
export const firewallRuleCreateSchema = z.strictObject({
  kind: z.enum(['block', 'allow']),
  /** An address, a range, or a network as `AS<number>`. */
  target: z.string().trim().min(2).max(60),
  scope: z.enum(FIREWALL_RULE_SCOPES).default('nebula'),
  duration: z.enum(FIREWALL_RULE_DURATIONS).default('always'),
  note: z.string().trim().max(200).default(''),
  /** An end that wins over `duration`: putting back a rule just deleted (Undo). */
  until: z.iso.datetime({ offset: true }).nullable().optional(),
});

/** The body of `POST /api/v1/firewall/rules`. */
export type FirewallRuleCreate = z.output<typeof firewallRuleCreateSchema>;

/** The body of `PATCH /api/v1/firewall/rules/:id`. */
export const firewallRuleUpdateSchema = z.strictObject({
  scope: z.enum(FIREWALL_RULE_SCOPES).optional(),
  note: z.string().trim().max(200).optional(),
  /** A new end; null makes it permanent. */
  until: z.iso.datetime({ offset: true }).nullable().optional(),
});

/** The body of `POST /api/v1/firewall/rules/check`. */
export const firewallRuleCheckRequestSchema = z.strictObject({
  kind: z.enum(['block', 'allow']),
  target: z.string().trim().max(60),
});

/** Why a rule can't be added. */
export const RULE_PROBLEMS = ['invalid', 'home'] as const;

/** What `POST /api/v1/firewall/rules/check` answers, while the owner types. */
export const firewallRuleCheckSchema = z.object({
  /** The target written canonically: `203.0.113.0/24`, `AS9009`. */
  canonical: z.string().max(60).nullable(),
  problem: z.enum(RULE_PROBLEMS).nullable(),
  /** Addresses covered, or ranges a network announces. */
  size: z.number().min(0),
  isNetwork: z.boolean(),
  org: z.string().max(120).nullable(),
  country: countryCodeSchema.nullable(),
  /** A rule that already covers it. */
  covered: z
    .object({ id: z.uuid(), target: z.string().max(60), until: timestampSchema.nullable() })
    .nullable(),
  /** Whether the asking page is connected from inside it. */
  isYours: z.boolean(),
  /** What the firewall saw from it today. */
  seen: z.object({ addresses: z.int().min(0), connections: z.int().min(0) }),
  /** Networks whose name matches, when the text is a name. */
  networks: z
    .array(z.object({ asn: z.int(), org: z.string().max(120), ranges: z.int().min(0) }))
    .max(8),
});

/** What the rule field says while the owner types. */
export type FirewallRuleCheck = z.output<typeof firewallRuleCheckSchema>;

/** The body of `POST /api/v1/firewall/unblock`. */
export const firewallUnblockSchema = z.strictObject({ target: z.string().trim().min(2).max(60) });

/** The body of `POST /api/v1/firewall/off`. */
export const firewallOffSchema = z.strictObject({ for: z.enum(['1h', 'until-on']) });

/** A session or token that may be trusted (HANDOFF_FIREWALL.md §6.8). */
export const firewallTrustedSchema = z.object({
  kind: z.enum(['session', 'token']),
  id: z.uuid(),
  /** The token's name, or the browser and system of the session. */
  name: z.string().max(200),
  person: z.string().max(200),
  trusted: z.boolean(),
  lastIp: z.string().max(49).nullable(),
  country: countryCodeSchema.nullable(),
  org: z.string().max(120).nullable(),
  lastSeenAt: timestampSchema.nullable(),
  /** Whether it is the session of the asking page. */
  isThis: z.boolean(),
});

/** A session or token that may be trusted. */
export type FirewallTrusted = z.output<typeof firewallTrustedSchema>;

/** What `GET /api/v1/firewall/trusted` answers. */
export const firewallTrustedListSchema = z.object({ items: z.array(firewallTrustedSchema) });

/** The body of `PUT /api/v1/firewall/trusted/:kind/:id`. */
export const firewallTrustSchema = z.strictObject({ trusted: z.boolean() });

/** What the firewall did that every page says in a toast (HANDOFF_FIREWALL.md §9.4, topic `firewall-events`). */
export const firewallToastSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('blocked_auto'),
    remote: firewallAddressSchema,
    /** What the block names: the address, or its /64. */
    target: z.string().max(60),
    ruleId: z.uuid(),
    until: timestampSchema,
    reason: z.string().max(200),
    /** What it did: wrong passwords, kept sending after being slowed down, failed MQTT sign-ins. */
    cause: z.enum(['passwords', 'requests', 'mqtt']),
    /** How many, for passwords and MQTT. */
    count: z.int().min(0),
  }),
  z.object({ kind: z.literal('geoip_failed'), error: z.string().max(300) }),
]);

/** What the firewall did that every page says in a toast. */
export type FirewallToast = z.output<typeof firewallToastSchema>;
