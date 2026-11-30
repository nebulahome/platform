/**
 * Which process owns a socket, read from `/proc` (HANDOFF_FIREWALL.md §6.2): the sockets of the network namespace
 * from `/proc/net/{tcp,tcp6,udp,udp6}`, their inodes among the descriptors of the processes this container sees
 * (`/proc/<pid>/fd`), and each process's service from its ancestors: the `s6-supervise <name>` that started it, or
 * the feature package whose folder it runs from.
 *
 * In host mode the namespace is the computer's: a socket whose inode no process here holds belongs to one of the
 * computer's other programs, and is never Nebula's.
 */
import { readFile, readdir, readlink } from 'node:fs/promises';
import { join } from 'node:path';

import { formatIp } from '@nebulahome/geoip';

import { runCommand } from '../conntrack/runner.js';

/** A socket of the network namespace. */
export type ProcSocket = {
  readonly protocol: 'tcp' | 'udp';
  readonly local: string;
  readonly localPort: number;
  readonly remote: string;
  readonly remotePort: number;
  /** The kernel's state: `0A` is a TCP socket listening, `07` an unconnected UDP one. */
  readonly state: string;
  readonly inode: number;
};

/** The TCP state of a listening socket. */
export const TCP_LISTEN = '0A';
/** The state of a UDP socket bound and not connected. */
export const UDP_UNCONNECTED = '07';

/**
 * Reads an address as `/proc/net` writes it: 8 hex digits for IPv4, 32 for IPv6, each 32-bit word in the
 * machine's own byte order (little-endian on every computer Nebula runs on).
 *
 * @param hex - The digits.
 * @returns The address, canonical; null when the digits are not one.
 */
export function procAddress(hex: string): string | null {
  if (!/^(?:[0-9A-Fa-f]{8}|[0-9A-Fa-f]{32})$/.test(hex)) return null;
  const bytes: number[] = [];
  for (let word = 0; word < hex.length; word += 8) {
    for (let i = 6; i >= 0; i -= 2)
      bytes.push(Number.parseInt(hex.slice(word + i, word + i + 2), 16));
  }
  return formatIp({ family: hex.length === 8 ? 4 : 6, bytes: Uint8Array.from(bytes) });
}

/**
 * Reads one of `/proc/net/{tcp,tcp6,udp,udp6}`.
 *
 * @param text - The file.
 * @param protocol - Which transport it lists.
 * @returns Its sockets; lines that don't parse are left out.
 */
export function parseProcNet(text: string, protocol: 'tcp' | 'udp'): ProcSocket[] {
  const sockets: ProcSocket[] = [];
  for (const line of text.split('\n').slice(1)) {
    const fields = line.trim().split(/\s+/);
    const [localText = '', remoteText = '', state = '', , , , , , inodeText = ''] = fields.slice(1);
    const [localHex = '', localPortHex = ''] = localText.split(':');
    const [remoteHex = '', remotePortHex = ''] = remoteText.split(':');
    const local = procAddress(localHex);
    const remote = procAddress(remoteHex);
    if (local === null || remote === null || !/^\d+$/.test(inodeText)) continue;
    sockets.push({
      protocol,
      local,
      localPort: Number.parseInt(localPortHex, 16),
      remote,
      remotePort: Number.parseInt(remotePortHex, 16),
      state: state.toUpperCase(),
      inode: Number(inodeText),
    });
  }
  return sockets;
}

/**
 * Every socket of the namespace.
 *
 * @param procDir - `/proc`.
 * @returns The sockets of the four tables; a table that can't be read gives none.
 */
export async function readSockets(procDir: string): Promise<ProcSocket[]> {
  const tables = [
    ['tcp', 'tcp'],
    ['tcp6', 'tcp'],
    ['udp', 'udp'],
    ['udp6', 'udp'],
  ] as const;
  const read = await Promise.all(
    tables.map(async ([file, protocol]) =>
      parseProcNet(await readFile(join(procDir, 'net', file), 'utf8').catch(() => ''), protocol),
    ),
  );
  return read.flat();
}

/**
 * Which process holds each socket inode, among the processes visible here.
 *
 * @param procDir - `/proc`.
 * @returns Inode to process id.
 */
export async function readSocketInodes(procDir: string): Promise<Map<number, number>> {
  const pids = (await readdir(procDir).catch(() => [] as string[])).filter((name) =>
    /^\d+$/.test(name),
  );
  const inodes = new Map<number, number>();
  await Promise.all(
    pids.map(async (pid) => {
      const fdDir = join(procDir, pid, 'fd');
      const fds = await readdir(fdDir).catch(() => [] as string[]);
      const links = await Promise.all(fds.map((fd) => readlink(join(fdDir, fd)).catch(() => '')));
      for (const link of links) {
        const match = /^socket:\[(\d+)\]$/.exec(link);
        if (match?.[1] !== undefined) inodes.set(Number(match[1]), Number(pid));
      }
    }),
  );
  return inodes;
}

/**
 * Reads what `ls -l` of every process's `fd` folder prints: a header per process, then a line per descriptor.
 *
 * @param text - The listing.
 * @returns Inode to process id, for the descriptors that are sockets.
 */
export function parseFdListing(text: string): Map<number, number> {
  const inodes = new Map<number, number>();
  let pid: number | null = null;
  for (const line of text.split('\n')) {
    const header = /^\/[\w/.-]*\/(\d+)\/fd:$/.exec(line.trim());
    if (header?.[1] !== undefined) {
      pid = Number(header[1]);
      continue;
    }
    const socket = /-> socket:\[(\d+)\]\s*$/.exec(line);
    if (pid !== null && socket?.[1] !== undefined) inodes.set(Number(socket[1]), pid);
  }
  return inodes;
}

/**
 * The same as {@link readSocketInodes}, read as another user. Root in a container has no CAP_SYS_PTRACE, so it may
 * list another user's descriptors but not read where they point; the process's own user may. One `ls`, as that
 * user, reads them all.
 *
 * @param user - The user, `nebula` or `nebula-api`.
 * @param procDir - `/proc`.
 * @returns Inode to process id; empty when the helper can't run (development, tests).
 */
export async function readSocketInodesAs(
  user: string,
  procDir: string,
): Promise<Map<number, number>> {
  const result = await runCommand(
    's6-setuidgid',
    [user, 'sh', '-c', 'ls -l "$1"/[0-9]*/fd 2>/dev/null', 'sh', procDir],
    {
      timeoutMs: 10_000,
    },
  );
  return parseFdListing(result.stdout);
}

/** A process's parent and its command line. */
type ProcessFacts = { readonly ppid: number; readonly argv: readonly string[] };

/**
 * Reads what `owner` needs about one process.
 *
 * @param procDir - `/proc`.
 * @param pid - The process.
 * @returns Its parent and command line, or null when it is gone.
 */
async function processFacts(procDir: string, pid: number): Promise<ProcessFacts | null> {
  try {
    const [stat, cmdline] = await Promise.all([
      readFile(join(procDir, String(pid), 'stat'), 'utf8'),
      readFile(join(procDir, String(pid), 'cmdline'), 'utf8'),
    ]);
    // The command name is in parentheses and may hold spaces: the fields after it are safe to split.
    const after = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { ppid: Number(after[1] ?? 0), argv: cmdline.split('\0').filter((arg) => arg !== '') };
  } catch {
    return null;
  }
}

/** How far up a process's ancestors the service is looked for. */
const MAX_ANCESTORS = 12;

/**
 * Which part of Nebula a process belongs to: the feature package it runs from, or the s6 service that started
 * it.
 *
 * @param procDir - `/proc`.
 * @param pid - The process.
 * @returns `package:<id>`, the service's name, or null when neither is found.
 */
export async function ownerOf(procDir: string, pid: number): Promise<string | null> {
  let current = pid;
  for (let depth = 0; depth < MAX_ANCESTORS && current > 1; depth += 1) {
    // One process at a time, by design: each step needs the parent the one before found.
    // eslint-disable-next-line no-await-in-loop
    const facts = await processFacts(procDir, current);
    if (facts === null) return null;
    const packageMatch = facts.argv
      .map((arg) => /\/packages\/([a-z0-9@][a-z0-9@._-]{0,127})\//.exec(arg)?.[1])
      .find((id) => id !== undefined);
    if (packageMatch !== undefined) return `package:${packageMatch}`;
    const [program = '', name = ''] = facts.argv;
    if (program.endsWith('s6-supervise') && /^[a-z][a-z0-9-]{0,31}$/.test(name)) return name;
    current = facts.ppid;
  }
  return null;
}
