/**
 * Nebula's perimeter, kept up to date (HANDOFF_FIREWALL.md §6.2): the ports its processes listen on, read from
 * `/proc` every 30 seconds; the containers it installed, their published ports and their addresses, asked of the
 * supervisor; and, for a connection going out, which of its processes opened it.
 *
 * The supervisor's answers come over the bus and could be forged by whoever can publish there: they only ever add
 * ports and addresses to what is counted as Nebula's, never take anything out of the rules (that comes with F5).
 */
import type { BusClient } from '@nebulahome/bus';
import {
  SUPERVISOR_METHODS,
  SUPERVISOR_SERVICE,
  busSubjects,
  containerDetailSchema,
  containerListReplySchema,
  dockerStatusSchema,
  type ContainerSummary,
} from '@nebulahome/contracts';
import { normalizeIp } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import type { Perimeter } from './aggregate.js';
import type { Flow } from './conntrack/parse.js';
import {
  TCP_LISTEN,
  UDP_UNCONNECTED,
  ownerOf,
  readSocketInodes,
  readSocketInodesAs,
  readSockets,
  type ProcSocket,
} from './proc/sockets.js';

/** How the platform reaches the network, as the status says it. */
export type NetworkMode = 'host' | 'bridge' | 'unknown';

/** How long a process's owner is remembered: a process id is reused only after a while. */
const OWNER_TTL_MS = 60_000;

/** The least time between two scans of every process's descriptors. */
const RESCAN_MS = 1000;

/** How long one question to the supervisor may take. */
const SUPERVISOR_TIMEOUT_MS = 5000;

/**
 * Whether a container is one Nebula installed: an integration's or a package's, or one of the owner's compose
 * projects. The platform's own container is not.
 *
 * @param container - The container.
 * @returns True when it is Nebula's.
 */
function isNebulas(container: ContainerSummary): boolean {
  return !container.isSelf && (container.managedBy !== null || container.compose !== null);
}

/** Nebula's perimeter, read again on a timer and when a container changes. */
export class PerimeterWatch {
  readonly #procDir: string;
  readonly #users: readonly string[];
  readonly #client: BusClient | undefined;
  readonly #logger: PlatformLogger;
  #value: Perimeter = { listening: new Map(), published: new Map(), containerAddresses: new Map() };
  #network: NetworkMode = 'unknown';
  #sockets: ProcSocket[] = [];
  #inodes = new Map<number, number>();
  #scannedAt = 0;
  readonly #owners = new Map<number, { owner: string | null; at: number }>();

  /**
   * Prepares the watch; {@link PerimeterWatch.refresh} reads it the first time.
   *
   * @param options - Where to read.
   * @param options.procDir - `/proc`.
   * @param options.users - The users Nebula's processes run as, whose descriptors only they can read.
   * @param options.client - The bus, for the supervisor; absent in fake mode.
   * @param options.logger - The logger.
   */
  constructor(options: {
    procDir: string;
    users: readonly string[];
    client: BusClient | undefined;
    logger: PlatformLogger;
  }) {
    this.#procDir = options.procDir;
    this.#users = options.users;
    this.#client = options.client;
    this.#logger = options.logger;
  }

  /**
   * The perimeter as last read.
   *
   * @returns The ports and addresses that are Nebula's.
   */
  get value(): Perimeter {
    return this.#value;
  }

  /**
   * How the platform reaches the network.
   *
   * @returns Host, bridge, or unknown while the supervisor hasn't said.
   */
  get network(): NetworkMode {
    return this.#network;
  }

  /**
   * Replaces the perimeter, for the fake source.
   *
   * @param perimeter - The perimeter.
   * @param network - How the platform reaches the network.
   */
  set(perimeter: Perimeter, network: NetworkMode): void {
    this.#value = perimeter;
    this.#network = network;
  }

  /**
   * Reads the perimeter again.
   *
   * @returns Once read; a part that fails keeps its last value.
   */
  async refresh(): Promise<void> {
    const [listening, containers] = await Promise.all([
      this.#readListening(),
      this.#askSupervisor(),
    ]);
    this.#value = {
      listening,
      published: containers?.published ?? this.#value.published,
      containerAddresses: containers?.addresses ?? this.#value.containerAddresses,
    };
  }

  /**
   * The ports Nebula's processes listen on, from `/proc`. A socket bound to loopback only is left out: nothing
   * from outside reaches it.
   *
   * @returns `tcp:8443` to its owner.
   */
  async #readListening(): Promise<Map<string, string>> {
    await this.#scan(true);
    const listening = new Map<string, string>();
    const listeners = this.#sockets.filter(
      (socket) =>
        (socket.protocol === 'tcp'
          ? socket.state === TCP_LISTEN
          : socket.state === UDP_UNCONNECTED) &&
        socket.local !== '127.0.0.1' &&
        socket.local !== '::1',
    );
    const owners = await Promise.all(listeners.map((socket) => this.#ownerOfInode(socket.inode)));
    listeners.forEach((socket, index) => {
      const owner = owners[index];
      if (owner) listening.set(`${socket.protocol}:${String(socket.localPort)}`, owner);
    });
    return listening;
  }

  /**
   * Asks the supervisor for the containers Nebula installed: their published ports and addresses.
   *
   * @returns Both, or null when the supervisor can't be asked.
   */
  async #askSupervisor(): Promise<{
    published: Map<string, string>;
    addresses: Map<string, string>;
  } | null> {
    const client = this.#client;
    if (!client) return null;
    /**
     * The supervisor's subject for a method.
     *
     * @param method - The method.
     * @returns The subject.
     */
    const subject = (method: string): string => busSubjects.service(SUPERVISOR_SERVICE, method);
    const options = { timeoutMs: SUPERVISOR_TIMEOUT_MS };
    try {
      const status = await client.request(
        subject(SUPERVISOR_METHODS.status),
        {},
        dockerStatusSchema,
        options,
      );
      this.#network =
        status.platformNetwork === 'bridge'
          ? 'bridge'
          : status.platformNetwork === null
            ? 'unknown'
            : 'host';
      if (!status.isAvailable) return { published: new Map(), addresses: new Map() };
      const list = await client.request(
        subject(SUPERVISOR_METHODS.list),
        {},
        containerListReplySchema,
        options,
      );
      const ours = list.containers.filter((each) => isNebulas(each) && each.state === 'running');
      const details = await Promise.all(
        ours.map((each) =>
          client
            .request(
              subject(SUPERVISOR_METHODS.inspect),
              { name: each.name },
              containerDetailSchema,
              options,
            )
            .catch(() => null),
        ),
      );
      const published = new Map<string, string>();
      const addresses = new Map<string, string>();
      for (const detail of details) {
        if (!detail) continue;
        const owner = `container:${detail.name}`;
        for (const port of detail.ports) {
          const hostPort = detail.networkMode === 'host' ? port.containerPort : port.hostPort;
          if (hostPort && (port.protocol === 'tcp' || port.protocol === 'udp')) {
            published.set(`${port.protocol}:${String(hostPort)}`, owner);
          }
        }
        for (const network of detail.networks) {
          const address = network.ipAddress ? normalizeIp(network.ipAddress) : null;
          if (address) addresses.set(address, owner);
        }
      }
      return { published, addresses };
    } catch (error) {
      this.#logger.debug(
        { err: error },
        'The supervisor did not say which containers are Nebula’s',
      );
      return null;
    }
  }

  /**
   * Which of Nebula's processes opened a connection going out from this server.
   *
   * @param flow - A NEW flow going out.
   * @returns Its owner, or null when no process of Nebula holds the socket.
   */
  async openerOf(flow: Flow): Promise<string | null> {
    if (flow.protocol === 'other') return null;
    /**
     * The socket of the flow, among those last read.
     *
     * @returns It, or undefined.
     */
    const find = (): ProcSocket | undefined =>
      this.#sockets.find(
        (socket) =>
          socket.protocol === flow.protocol &&
          socket.localPort === flow.orig.sport &&
          (socket.remotePort === flow.orig.dport || socket.remotePort === 0),
      );
    let socket = find();
    if (socket === undefined || !this.#inodes.has(socket.inode)) {
      await this.#scan(false);
      socket = find();
    }
    return socket === undefined ? null : this.#ownerOfInode(socket.inode);
  }

  /**
   * Reads the sockets and the descriptors again, at most once a second unless forced.
   *
   * @param isForced - Read even when read a moment ago.
   * @returns Once read.
   */
  async #scan(isForced: boolean): Promise<void> {
    const now = Date.now();
    if (!isForced && now - this.#scannedAt < RESCAN_MS) return;
    this.#scannedAt = now;
    const [sockets, own, ...theirs] = await Promise.all([
      readSockets(this.#procDir),
      readSocketInodes(this.#procDir),
      ...this.#users.map((user) => readSocketInodesAs(user, this.#procDir)),
    ]);
    for (const inodes of theirs) for (const [inode, pid] of inodes) own.set(inode, pid);
    this.#sockets = sockets;
    this.#inodes = own;
  }

  /**
   * The owner of the process that holds a socket.
   *
   * @param inode - The socket's inode.
   * @returns The owner, or null when no process here holds it.
   */
  async #ownerOfInode(inode: number): Promise<string | null> {
    const pid = this.#inodes.get(inode);
    if (pid === undefined) return null;
    const now = Date.now();
    const known = this.#owners.get(pid);
    if (known && now - known.at < OWNER_TTL_MS) return known.owner;
    const owner = await ownerOf(this.#procDir, pid);
    this.#owners.set(pid, { owner, at: now });
    if (this.#owners.size > 10_000) this.#owners.clear();
    return owner;
  }
}
