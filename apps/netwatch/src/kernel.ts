/**
 * What `netwatch` asks of the kernel's firewall today: whether it may (NET_ADMIN), whether the computer measures
 * each connection's bytes, and the observation chain that keeps conntrack tracking (HANDOFF_FIREWALL.md §6.3.3,
 * §6.3.7). Conntrack tracks nothing in a network namespace until a rule uses it (F0), so the chain is always
 * there, firewall on or off: one `ct state new` counter that lets everything through.
 *
 * The rules themselves come with PLAN_FIREWALL.md F5; the chain will then live in the same table.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { runCommand } from './conntrack/runner.js';

/** The firewall's table in the kernel. */
export const TABLE = 'inet nebulahome';

/**
 * The script that puts the table in place in one transaction: made if missing, emptied, defined again.
 *
 * @returns The script for `nft -f -`.
 */
export function watchScript(): string {
  return [
    `table ${TABLE}`,
    `delete table ${TABLE}`,
    `table ${TABLE} {`,
    '  chain watch {',
    '    type filter hook prerouting priority -150; policy accept;',
    '    ct state new counter',
    '  }',
    '}',
    '',
  ].join('\n');
}

/** What the kernel lets `netwatch` do here. */
export type KernelAbilities = {
  readonly canAdmin: boolean;
  readonly canWatch: boolean;
  readonly hasBytes: boolean;
  readonly reason: string | null;
};

/**
 * Finds out what the kernel lets `netwatch` do.
 *
 * @param tools - The commands and `/proc`.
 * @param tools.nft - The `nft` command.
 * @param tools.conntrack - The `conntrack` command.
 * @param tools.procDir - `/proc`.
 * @returns The abilities, with the reason when it can't watch.
 */
export async function probeKernel(tools: {
  readonly nft: string;
  readonly conntrack: string;
  readonly procDir: string;
}): Promise<KernelAbilities> {
  const [nft, conntrack, acct] = await Promise.all([
    runCommand(tools.nft, ['list', 'tables'], { timeoutMs: 10_000 }),
    runCommand(tools.conntrack, ['-C'], { timeoutMs: 10_000 }),
    readFile(join(tools.procDir, 'sys', 'net', 'netfilter', 'nf_conntrack_acct'), 'utf8').catch(
      () => '',
    ),
  ]);
  const canAdmin = nft.code === 0;
  const canWatch = conntrack.code === 0;
  let reason: string | null = null;
  if (!canAdmin) reason = `nft: ${(nft.stderr.trim() || 'not available').slice(0, 200)}`;
  else if (!canWatch)
    reason = `conntrack: ${(conntrack.stderr.trim() || 'not available').slice(0, 200)}`;
  return { canAdmin, canWatch, hasBytes: acct.trim() === '1', reason };
}

/**
 * Puts the observation chain in place, unless it is there already.
 *
 * @param nft - The `nft` command.
 * @returns True when the table is there now.
 */
export async function ensureWatchChain(nft: string): Promise<boolean> {
  const present = await runCommand(nft, ['list', 'table', 'inet', 'nebulahome'], {
    timeoutMs: 10_000,
  });
  if (present.code === 0 && present.stdout.includes('ct state new counter')) return true;
  const applied = await runCommand(nft, ['-f', '-'], { input: watchScript(), timeoutMs: 10_000 });
  return applied.code === 0;
}
