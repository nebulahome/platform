/**
 * The firewall's script for the kernel, built by a pure function from what was read and checked
 * (HANDOFF_FIREWALL.md §6.3.4, PLAN_FIREWALL.md F5.2). One `nft -f` transaction replaces the whole table.
 *
 * The order of the rules is the firewall's meaning:
 * 1. loopback, replies to what the server opened, related ICMP and IPv6 neighbour discovery always pass;
 * 2. what is not for Nebula - a port no process of Nebula listens on, no address of its containers - passes;
 * 3. your network passes; addresses always allowed pass;
 * 4. a blocked address is counted, then dropped (two rules: in one, a full `stopped` set lets the packet through);
 * 5. the web interface's ports pass: the api decides countries and trusted sessions on the real address;
 * 6. the rest of Nebula's ports follow the policy: some countries, or nobody.
 *
 * The observation chain stays in every case, so conntrack keeps tracking with the firewall off (F0).
 * Every value placed in the script is checked here once more against a strict pattern; nothing read from the
 * database or a file reaches it as text that was not parsed and written back first.
 */

/** The firewall's table in the kernel. */
export const TABLE = 'inet nebulahome';

/** The most elements the `stopped` sets keep: past it new addresses are still dropped, not counted. */
export const STOPPED_SIZE = 65_536;

/** How long an address stays in `stopped` after its last dropped packet. */
const STOPPED_TIMEOUT_S = 60;

/** An element of a set: a range, and how long it lasts; null for always. */
export type SetElement = { readonly cidr: string; readonly timeoutSeconds: number | null };

/** Everything the rules are built from. */
export type RulePlan = {
  /** Your network: always passes. */
  readonly home: readonly string[];
  /** Ports of Nebula: what the firewall looks at. */
  readonly ports: { readonly tcp: readonly number[]; readonly udp: readonly number[] };
  /** The web interface's ports, TCP: blocks with a web-only scope apply here; the api decides the rest. */
  readonly webPorts: readonly number[];
  /** Addresses of Nebula's containers on their own networks. */
  readonly nebulaAddresses: readonly string[];
  /** Ranges always let in. */
  readonly allow: readonly string[];
  /** Ranges blocked on every port of Nebula. */
  readonly block: readonly SetElement[];
  /** Ranges blocked on the web interface only. */
  readonly webBlock: readonly SetElement[];
  /** Who may reach Nebula's other ports from the internet. */
  readonly policy: 'everyone' | 'countries' | 'nobody';
  /** With `countries`: the ranges of the countries admitted. */
  readonly countries: readonly string[];
};

/** A range as the script may carry it: digits, hex, dots, colons and a prefix, nothing else. */
const SAFE_CIDR = /^[0-9a-f.:]{2,39}\/\d{1,3}$/u;

/**
 * Whether a value may go in the script.
 *
 * @param cidr - A range.
 * @returns True when it is made of the characters a range has, and nothing else.
 */
function isSafeCidr(cidr: string): boolean {
  return SAFE_CIDR.test(cidr);
}

/**
 * Whether a port may go in the script.
 *
 * @param port - A port.
 * @returns True for an integer from 1 to 65535.
 */
function isSafePort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65_535;
}

/**
 * Whether a range is IPv6.
 *
 * @param cidr - The range.
 * @returns True when it is.
 */
function isV6(cidr: string): boolean {
  return cidr.includes(':');
}

/**
 * The bytes of a range's first address and its prefix, to compare ranges.
 *
 * @param cidr - A range, canonical.
 * @returns Its first address as a big integer, its width in bits and its prefix.
 */
function bitsOf(cidr: string): { value: bigint; width: number; prefix: number } {
  const [address = '', prefix = '0'] = cidr.split('/');
  if (!isV6(cidr)) {
    const value = address.split('.').reduce((sum, part) => (sum << 8n) + BigInt(Number(part)), 0n);
    return { value, width: 32, prefix: Number(prefix) };
  }
  const [head = '', tail = ''] = address.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail === '' ? [] : address.includes('::') ? tail.split(':') : [];
  const groups = address.includes('::')
    ? [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right]
    : left;
  const value = groups.reduce(
    (sum, group) => (sum << 16n) + BigInt(Number.parseInt(group, 16)),
    0n,
  );
  return { value, width: 128, prefix: Number(prefix) };
}

/**
 * The elements of a set with timeouts, without one inside another: such a set cannot merge them, and the kernel
 * refuses overlapping intervals. The larger range is kept; a smaller one that outlives it comes back when the
 * rules are applied again at the larger one's end.
 *
 * @param elements - The elements.
 * @returns The elements, none inside another, largest ranges first.
 */
export function withoutNested(elements: readonly SetElement[]): SetElement[] {
  // Each range parsed once; then one look per prefix length already kept, not one per range kept: thousands of
  // /64s of an attacker's /48 are many, but their prefix lengths are few.
  const parsed = elements
    .map((element) => ({ element, ...bitsOf(element.cidr) }))
    .sort(
      (a, b) =>
        a.prefix - b.prefix ||
        (b.element.timeoutSeconds ?? Infinity) - (a.element.timeoutSeconds ?? Infinity),
    );
  const keptKeys = new Set<string>();
  const keptPrefixes = new Map<number, Set<number>>();
  const kept: SetElement[] = [];
  for (const each of parsed) {
    const prefixes = keptPrefixes.get(each.width) ?? new Set<number>();
    const isNested = [...prefixes].some(
      (prefix) =>
        prefix <= each.prefix &&
        keptKeys.has(
          `${String(each.width)}|${String(prefix)}|${String(each.value >> BigInt(each.width - prefix))}`,
        ),
    );
    if (isNested) continue;
    kept.push(each.element);
    keptKeys.add(
      `${String(each.width)}|${String(each.prefix)}|${String(each.value >> BigInt(each.width - each.prefix))}`,
    );
    prefixes.add(each.prefix);
    keptPrefixes.set(each.width, prefixes);
  }
  return kept;
}

/**
 * A set of ranges that merges what overlaps.
 *
 * @param name - Its name.
 * @param family - 4 or 6.
 * @param cidrs - Its ranges.
 * @returns Its declaration.
 */
function rangeSet(name: string, family: 4 | 6, cidrs: readonly string[]): string {
  const type = family === 4 ? 'ipv4_addr' : 'ipv6_addr';
  const kept = [
    ...new Set(cidrs.filter((cidr) => isSafeCidr(cidr) && isV6(cidr) === (family === 6))),
  ];
  const elements = kept.length === 0 ? '' : ` elements = { ${kept.join(', ')} };`;
  return `  set ${name} { type ${type}; flags interval; auto-merge;${elements} }`;
}

/**
 * A set of ranges each with its own end: blocks expire in the kernel even when the api is down.
 *
 * @param name - Its name.
 * @param family - 4 or 6.
 * @param elements - Its ranges.
 * @returns Its declaration.
 */
function timedSet(name: string, family: 4 | 6, elements: readonly SetElement[]): string {
  const type = family === 4 ? 'ipv4_addr' : 'ipv6_addr';
  const kept = withoutNested(
    elements.filter(
      (element) =>
        isSafeCidr(element.cidr) &&
        isV6(element.cidr) === (family === 6) &&
        (element.timeoutSeconds === null ||
          (Number.isInteger(element.timeoutSeconds) && element.timeoutSeconds > 0)),
    ),
  );
  const listed = kept.map((element) =>
    element.timeoutSeconds === null
      ? element.cidr
      : `${element.cidr} timeout ${String(element.timeoutSeconds)}s`,
  );
  const body = listed.length === 0 ? '' : ` elements = { ${listed.join(', ')} };`;
  return `  set ${name} { type ${type}; flags interval, timeout;${body} }`;
}

/**
 * A set of ports.
 *
 * @param name - Its name.
 * @param ports - Its ports.
 * @returns Its declaration.
 */
function portSet(name: string, ports: readonly number[]): string {
  const kept = [...new Set(ports.filter(isSafePort))].sort((a, b) => a - b);
  const elements = kept.length === 0 ? '' : ` elements = { ${kept.join(', ')} };`;
  return `  set ${name} { type inet_service;${elements} }`;
}

/** The head every script starts with: the table made if missing, then deleted, in the same transaction. */
const HEAD = [`table ${TABLE}`, `delete table ${TABLE}`, `table ${TABLE} {`];

/** The observation chain: conntrack tracks only while a rule uses it. */
const WATCH = [
  '  chain watch {',
  '    type filter hook prerouting priority -150; policy accept;',
  '    ct state new counter',
  '  }',
];

/**
 * The script with the observation chain alone: the firewall off, paused, or with nothing to apply.
 *
 * @returns The script for `nft -f`.
 */
export function watchScript(): string {
  return [...HEAD, ...WATCH, '}', ''].join('\n');
}

/**
 * Counts a dropped address in `stopped`, then drops it: two rules (F0).
 *
 * @param match - What the two rules match.
 * @param family - Which `stopped` set counts it.
 * @returns The two rules.
 */
function countAndDrop(match: string, family: 4 | 6): string[] {
  const source = family === 4 ? 'ip saddr' : 'ip6 saddr';
  const prefix = match === '' ? '' : `${match} `;
  return [
    `    ${prefix}meta l4proto { tcp, udp } update @stopped${String(family)} { ${source} . meta l4proto . th dport counter }`,
    `    ${prefix}drop`,
  ];
}

/**
 * The whole script.
 *
 * @param plan - What the rules are built from.
 * @returns The script for `nft -f`.
 */
export function buildScript(plan: RulePlan): string {
  /**
   * The IPv4 ranges of a list.
   *
   * @param cidrs - The list.
   * @returns Its IPv4 ranges.
   */
  const v4 = (cidrs: readonly string[]): string[] => cidrs.filter((cidr) => !isV6(cidr));
  /**
   * The IPv6 ranges of a list.
   *
   * @param cidrs - The list.
   * @returns Its IPv6 ranges.
   */
  const v6 = (cidrs: readonly string[]): string[] => cidrs.filter(isV6);
  /**
   * The set that counts the dropped addresses of a family.
   *
   * @param family - 4 or 6.
   * @returns Its declaration.
   */
  const stopped = (family: 4 | 6): string =>
    `  set stopped${String(family)} { type ${family === 4 ? 'ipv4_addr' : 'ipv6_addr'} . inet_proto . inet_service; flags dynamic, timeout; timeout ${String(STOPPED_TIMEOUT_S)}s; size ${String(STOPPED_SIZE)}; }`;

  const sets = [
    rangeSet('home4', 4, v4(plan.home)),
    rangeSet('home6', 6, v6(plan.home)),
    rangeSet('allow4', 4, v4(plan.allow)),
    rangeSet('allow6', 6, v6(plan.allow)),
    timedSet('block4', 4, plan.block),
    timedSet('block6', 6, plan.block),
    timedSet('webblock4', 4, plan.webBlock),
    timedSet('webblock6', 6, plan.webBlock),
    portSet('ports_tcp', plan.ports.tcp),
    portSet('ports_udp', plan.ports.udp),
    portSet('webports', plan.webPorts),
    rangeSet('nebnets4', 4, v4(plan.nebulaAddresses)),
    rangeSet('nebnets6', 6, v6(plan.nebulaAddresses)),
    stopped(4),
    stopped(6),
  ];
  if (plan.policy === 'countries') {
    sets.push(rangeSet('countries4', 4, v4(plan.countries)));
    sets.push(rangeSet('countries6', 6, v6(plan.countries)));
  }

  const filter = [
    '  chain filter {',
    '    type filter hook prerouting priority -149; policy accept;',
    '    iif lo accept',
    '    ct direction reply accept',
    '    ct state related accept',
    '    icmpv6 type { nd-neighbor-solicit, nd-neighbor-advert, nd-router-solicit, nd-router-advert, nd-redirect, packet-too-big } accept',
    '    tcp dport @ports_tcp jump nebula',
    '    udp dport @ports_udp jump nebula',
    '    ip daddr @nebnets4 jump nebula',
    '    ip6 daddr @nebnets6 jump nebula',
    '  }',
  ];

  const nebula = [
    '  chain nebula {',
    '    ip saddr @home4 accept',
    '    ip6 saddr @home6 accept',
    '    ip saddr @allow4 accept',
    '    ip6 saddr @allow6 accept',
    ...countAndDrop('ip saddr @block4', 4),
    ...countAndDrop('ip6 saddr @block6', 6),
    ...countAndDrop('tcp dport @webports ip saddr @webblock4', 4),
    ...countAndDrop('tcp dport @webports ip6 saddr @webblock6', 6),
    '    tcp dport @webports accept',
  ];
  if (plan.policy === 'countries') {
    nebula.push(...countAndDrop('ip saddr != @countries4', 4));
    nebula.push(...countAndDrop('ip6 saddr != @countries6', 6));
  } else if (plan.policy === 'nobody') {
    nebula.push(...countAndDrop('meta nfproto ipv4', 4).slice(0, 1));
    nebula.push(...countAndDrop('meta nfproto ipv6', 6).slice(0, 1));
    nebula.push('    drop');
  }
  nebula.push('  }');

  return [...HEAD, ...sets, '', ...WATCH, '', ...filter, '', ...nebula, '}', ''].join('\n');
}
