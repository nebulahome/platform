/**
 * The containers the integrations run.
 *
 * `hub` says, whole, which containers the loaded vendors declare (`reconcile`), and again for one
 * vendor when its settings change (`ensure`). Each declared container is then made to exist and to
 * run: pulled at the newest release the vendor accepts when it is missing or too old, made again
 * when what it was made from changed, started when it stopped. The work is done after the reply - a
 * pull can take minutes - one container at a time for each owner, whose containers may wait for
 * each other, and side by side for different ones: a slow pull holds up nobody else's. Where each
 * stands is kept for the vendor's page to show.
 *
 * A managed container is locked: the owner cannot start, stop or update it, because the vendor
 * does. One no vendor declares any more - its bundle is gone - is **released** once `hub` has said
 * so, and is the owner's again. Until `hub` has spoken after a start, every managed container
 * stays locked: not having heard is not the same as having been told. An integration or a package
 * uninstalled takes its containers with it ({@link ManagedContainers.remove}), and what they kept
 * when the owner says so.
 *
 * A container that speaks MQTT is not made while the house's broker has not answered - at boot,
 * before the hub runs it, or while it cannot listen. Made then, it would be given an empty
 * broker address, and zigbee2mqtt reads an empty address as `localhost:1883`, its own container,
 * where nothing listens; a container already made would even be made again with it, since what it
 * is made from changed. It waits instead, as it is, and the broker is asked again every 15 seconds
 * until it answers.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { CACHE_DIRECTORY } from '@nebulahome/config';
import {
  errorMessage,
  NotFoundError,
  type ContainerManager,
  type ContainerOwnerKind,
  type IngressReply,
  type ManagedContainerSpec,
  type ManagedOwner,
  type ManagedReply,
  type ManagedStatus,
  type JsonObject,
  type ReconcileRequest,
  type RemoveManagedRequest,
  type VendorContainers,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { InspectedContainer, ListedContainer } from '../docker/engine-schemas.js';
import type { DockerEngine } from '../docker/engine.js';
import { containerNameOf } from '../domain/container-name.js';
import { parseImageReference } from '../domain/image-ref.js';
import {
  containerContext,
  containerFolder,
  fillPlaceholders,
  ingressUrlOf,
  MANAGED_LABELS,
  managedCreateBody,
  managedName,
  ownerKindOf,
  NETWORK_LABELS,
  isAnotherInstallations,
  platformValues,
  startOrder,
  volumeFolder,
  type PlatformContext,
} from '../domain/managed.js';
import { withCarriedVolumes } from '../domain/recreate.js';
import { newestSatisfying, satisfiesMinimum, versionOf } from '../domain/versions.js';
import { isAnonymousVolume } from '../domain/volumes.js';
import type { RegistryClient } from '../registry/registry-client.js';

import { speaksMqtt } from './broker-credentials.js';
import { pullImage } from './pull-image.js';
import { removeUnusedImage } from './remove-unused-image.js';
import { removeWithVolumes } from './remove-with-volumes.js';
import { replaceContainer } from './replace-container.js';
import { stopAll } from './stop-all.js';
import { waitUntilUp } from './wait-until-up.js';

/** What the managed containers need. */
export type ManagedContainersOptions = {
  readonly engine: DockerEngine;
  readonly registry: RegistryClient;
  readonly logger: PlatformLogger;

  /** The data directory, as this process reaches it: the volumes' folders are made in it. */
  readonly dataRoot: string;

  /** The platform as the containers see it; null while Docker cannot be reached. */
  readonly context: () => PlatformContext | null;

  /** Which installation this is: a managed container another one made is left to it. */
  readonly installationId: string;

  /** The platform's own container, to put on the shared network. */
  readonly selfId: () => string | null;

  /** Told whenever a container was made, replaced or started, so the lists read again. */
  readonly onChange: (name: string) => void;

  /**
   * The broker one container reaches, with a username of its own; undefined for the platform's.
   *
   * @param spec - The container's declaration.
   * @returns The broker, or undefined to keep the platform's.
   */
  readonly brokerFor?: (spec: ManagedContainerSpec) => Promise<PlatformContext['mqtt'] | undefined>;

  /** How long a container that speaks MQTT waits before the broker is asked again; 15 s. */
  readonly brokerRetryMs?: number;

  /** How long a container another waits for as healthy is given; two minutes when not said. */
  readonly healthTimeoutMs?: number;

  /**
   * Whether something besides a declaration declares a container: a package's compose project,
   * whose services are the package's as much as its declared containers are.
   *
   * @param ownerKind - Who the container says declares it.
   * @param vendorId - The vendor, or the package.
   * @param dependencyId - The container, or the service.
   * @returns True when it is declared there.
   */
  readonly isDeclaredElsewhere?: (
    ownerKind: ContainerOwnerKind,
    vendorId: string,
    dependencyId: string,
  ) => boolean;
};

/** How long a container waited for as healthy is given. */
const HEALTH_TIMEOUT_MS = 120_000;

/** How long a container that speaks MQTT waits, when no broker answered, before it asks again. */
const BROKER_RETRY_MS = 15_000;

/** What a container waiting for the broker says on its vendor's page. */
export const WAITING_FOR_BROKER =
  'Waiting for the house’s MQTT broker, which the hub runs (Brokers → MQTT)';

/** The key an owner's declarations are kept under. */
type OwnerKey = `${ContainerOwnerKind}:${string}`;

/** The key a declared container is kept under. */
type Key = `${OwnerKey}/${string}`;

/**
 * The key of an owner: a vendor, or a package.
 *
 * @param ownerKind - Which kind.
 * @param vendorId - The vendor's id, or the package's.
 * @returns `vendor:<id>` or `package:<id>`.
 */
function ownerKeyOf(ownerKind: ContainerOwnerKind, vendorId: string): OwnerKey {
  return `${ownerKind}:${vendorId}`;
}

/**
 * The key of a declared container.
 *
 * @param ownerKind - Who declares it.
 * @param vendorId - Its vendor, or its package.
 * @param dependencyId - Its id among the owner's.
 * @returns `vendor:<id>/<dependency>`.
 */
function keyOf(ownerKind: ContainerOwnerKind, vendorId: string, dependencyId: string): Key {
  return `${ownerKeyOf(ownerKind, vendorId)}/${dependencyId}`;
}

/** The containers the integrations run. */
export class ManagedContainers {
  readonly #options: ManagedContainersOptions;
  readonly #desired = new Map<OwnerKey, ManagedContainerSpec[]>();
  readonly #status = new Map<Key, ManagedStatus>();

  /** The kinds of owner whose whole set was handed over: `hub`'s vendors, the packages. */
  readonly #reconciled = new Set<ContainerOwnerKind>();
  #isSuspended = false;
  #suspended: string[] = [];

  /** The work queued for each owner, and what cuts its pull short once it is uninstalled. */
  readonly #queues = new Map<OwnerKey, Promise<void>>();
  readonly #pulls = new Map<OwnerKey, AbortController>();

  /** Making the network the containers share, one owner's work after another's. */
  #networkWork: Promise<void> = Promise.resolve();

  /** The owners with a container that waits for the broker, and the timer that asks again. */
  readonly #awaitingBroker = new Set<OwnerKey>();
  #brokerRetry: ReturnType<typeof setTimeout> | null = null;

  /**
   * Creates the set, empty until `hub` says what it holds.
   *
   * @param options - The engine, the registry, the logger, the data directory and the platform.
   */
  public constructor(options: ManagedContainersOptions) {
    this.#options = options;
  }

  /**
   * Takes in every container every owner of one kind declares - every loaded vendor, from `hub`,
   * or every installed package, from the packet-manager - and sets to work on them. The other
   * kind's are left as they are.
   *
   * @param request - The whole set of one kind.
   * @returns Where each declared container stands now.
   */
  public reconcile(request: ReconcileRequest): ManagedReply {
    const { ownerKind } = request;

    for (const key of [...this.#desired.keys()]) {
      if (key.startsWith(`${ownerKind}:`)) {
        this.#desired.delete(key);
      }
    }

    for (const vendor of request.vendors) {
      this.#desired.set(
        ownerKeyOf(ownerKind, vendor.vendorId),
        vendor.containers.map((spec) => ({ ...spec, ownerKind })),
      );
    }

    this.#reconciled.add(ownerKind);

    for (const vendor of request.vendors) {
      this.#schedule(ownerKeyOf(ownerKind, vendor.vendorId));
    }

    return {
      containers: request.vendors.flatMap((vendor) => this.statusesOf(vendor.vendorId, ownerKind)),
    };
  }

  /**
   * Takes in one owner's containers, after its settings changed.
   *
   * @param request - The owner's containers.
   * @returns Where they stand now.
   */
  public ensure(
    request: VendorContainers & { readonly ownerKind?: ContainerOwnerKind },
  ): ManagedReply {
    const ownerKind = request.ownerKind ?? 'vendor';
    const key = ownerKeyOf(ownerKind, request.vendorId);

    this.#desired.set(
      key,
      request.containers.map((spec) => ({ ...spec, ownerKind })),
    );
    this.#schedule(key);

    return { containers: this.statusesOf(request.vendorId, ownerKind) };
  }

  /**
   * Stops and removes everything an owner runs, once it is uninstalled: its containers, their
   * images when nothing else uses them, the volumes nobody named - and, when asked, what they kept.
   * A container still being pulled is given up on first.
   *
   * @param request - Whose, and whether their data goes too.
   * @returns Once they are gone.
   * @throws {ConflictError} When Docker refuses to remove one.
   */
  public async remove(request: RemoveManagedRequest): Promise<void> {
    const { ownerKind, vendorId, isDataRemoved } = request;
    const { engine, logger, installationId } = this.#options;
    const key = ownerKeyOf(ownerKind, vendorId);
    const declared = this.#desired.get(key) ?? [];

    this.#desired.delete(key);
    this.#awaitingBroker.delete(key);
    this.#pulls.get(key)?.abort(new Error(`${vendorId} was uninstalled`));
    await this.#queues.get(key);

    const containers = (await engine.listContainers()).filter(
      ({ Labels: labels }) =>
        labels[MANAGED_LABELS.managed] === 'true' &&
        labels[MANAGED_LABELS.vendor] === vendorId &&
        ownerKindOf(labels) === ownerKind &&
        !isAnotherInstallations(labels, installationId),
    );

    await Promise.all(
      containers.map(async (container) => {
        const name = containerNameOf(container.Names);

        await this.#removeContainer(container, isDataRemoved);
        logger.info(
          { container: name, isDataRemoved },
          'Removed the container of something uninstalled',
        );
        this.#options.onChange(name);
      }),
    );

    const dependencyIds = new Set([
      ...request.dependencyIds,
      ...declared.map((spec) => spec.dependencyId),
      ...containers.flatMap((container) => container.Labels[MANAGED_LABELS.dependency] ?? []),
    ]);

    for (const dependencyId of dependencyIds) {
      this.#status.delete(keyOf(ownerKind, vendorId, dependencyId));

      if (isDataRemoved) {
        // eslint-disable-next-line no-await-in-loop -- a handful of folders, one after another
        await this.#removeFolders({ ownerKind, vendorId, dependencyId });
      }
    }
  }

  /**
   * Starts the work again for every vendor: after Docker came back, or a restore ended.
   */
  public retry(): void {
    for (const key of this.#desired.keys()) {
      this.#schedule(key);
    }
  }

  /**
   * Starts the work again for the owners whose containers wait for the broker, which may listen
   * now. Nothing at all when none waits.
   */
  public retryAwaitingBroker(): void {
    if (this.#brokerRetry !== null) {
      clearTimeout(this.#brokerRetry);
      this.#brokerRetry = null;
    }

    const keys = [...this.#awaitingBroker];

    this.#awaitingBroker.clear();

    for (const key of keys) {
      if (this.#desired.has(key)) {
        this.#schedule(key);
      }
    }
  }

  /** Stops asking the broker again. */
  public stop(): void {
    if (this.#brokerRetry !== null) {
      clearTimeout(this.#brokerRetry);
      this.#brokerRetry = null;
    }

    this.#awaitingBroker.clear();
  }

  /**
   * Where each container a vendor, or a package, declares stands.
   *
   * @param vendorId - The vendor, or the package.
   * @param ownerKind - Which of the two.
   * @returns One status per declared container, in the declaration's order.
   */
  public statusesOf(vendorId: string, ownerKind: ContainerOwnerKind = 'vendor'): ManagedStatus[] {
    return (this.#desired.get(ownerKeyOf(ownerKind, vendorId)) ?? []).map(
      (spec) =>
        this.#status.get(keyOf(ownerKind, vendorId, spec.dependencyId)) ?? {
          ownerKind,
          vendorId,
          dependencyId: spec.dependencyId,
          containerName: null,
          state: 'missing',
          version: null,
          error: null,
        },
    );
  }

  /**
   * Which integration runs a container, from its labels.
   *
   * @param labels - The container's labels.
   * @returns The manager, or null for a container no integration made.
   */
  public managerOf(labels: Readonly<Record<string, string>>): ContainerManager | null {
    const vendorId = labels[MANAGED_LABELS.vendor];
    const dependencyId = labels[MANAGED_LABELS.dependency];

    if (
      labels[MANAGED_LABELS.managed] !== 'true' ||
      vendorId === undefined ||
      dependencyId === undefined ||
      isAnotherInstallations(labels, this.#options.installationId)
    ) {
      return null;
    }

    const ownerKind = ownerKindOf(labels);
    const isDeclared =
      (this.#desired.get(ownerKeyOf(ownerKind, vendorId)) ?? []).some(
        (spec) => spec.dependencyId === dependencyId,
      ) || this.#options.isDeclaredElsewhere?.(ownerKind, vendorId, dependencyId) === true;

    return {
      ownerKind,
      vendorId,
      dependencyId,
      isReleased: this.#reconciled.has(ownerKind) && !isDeclared,
    };
  }

  /**
   * What the integration running a container calls it, from its labels.
   *
   * @param labels - The container's labels.
   * @returns The declared name - `Zigbee2MQTT` - or null for a container no declaration names.
   */
  public nameOf(labels: Readonly<Record<string, string>>): string | null {
    const manager = this.managerOf(labels);

    return (
      (manager === null
        ? []
        : (this.#desired.get(ownerKeyOf(manager.ownerKind, manager.vendorId)) ?? [])
      ).find((spec) => spec.dependencyId === manager?.dependencyId)?.name ?? null
    );
  }

  /**
   * The web page a managed container serves on the machine, when its vendor published one.
   *
   * @param labels - The container's labels.
   * @returns The host port, or null.
   */
  public webPortOf(labels: Readonly<Record<string, string>>): number | null {
    const manager = this.managerOf(labels);
    const spec = (
      manager === null
        ? []
        : (this.#desired.get(ownerKeyOf(manager.ownerKind, manager.vendorId)) ?? [])
    ).find((each) => each.dependencyId === manager?.dependencyId);

    if (spec?.webPort === null || spec?.webPort === undefined) {
      return null;
    }

    return spec.ports.find((port) => port.container === spec.webPort)?.host ?? null;
  }

  /**
   * Where `api` forwards a request for a managed container's page.
   *
   * @param name - The container's name.
   * @returns Its address and whose it is, or null when no declared container of that name has a
   *   page, or while it has no address - stopped, or being made.
   */
  public async ingressOf(name: string): Promise<IngressReply['target']> {
    const context = this.#options.context();
    const spec = [...this.#desired.values()].flat().find((each) => managedName(each) === name);

    if (context === null || spec?.ingress === undefined) {
      return null;
    }

    const container = await this.#inspect(name);

    if (
      container === undefined ||
      isAnotherInstallations(container.Config.Labels, this.#options.installationId)
    ) {
      return null;
    }

    const url = ingressUrlOf(spec.ingress.port, container, context);

    return url === null ? null : { url, ownerKind: spec.ownerKind };
  }

  /**
   * Stops every container an integration runs, before a restore swaps the folders their volumes
   * are in. Nothing is started again until {@link resume}.
   *
   * @param running - Every container's name, labels and whether it runs.
   * @throws {Error} When one does not stop, once every other was asked to: the folders must not be
   *   swapped under it.
   */
  public async suspend(
    running: readonly {
      name: string;
      labels: Readonly<Record<string, string>>;
      isRunning: boolean;
    }[],
  ): Promise<void> {
    this.#isSuspended = true;
    this.#suspended = running
      .filter((container) => container.isRunning && this.managerOf(container.labels) !== null)
      .map((container) => container.name);

    await stopAll(this.#options.engine, this.#suspended, this.#options.logger);

    for (const name of this.#suspended) {
      this.#options.onChange(name);
    }

    this.#options.logger.info({ containers: this.#suspended }, 'Stopped the managed containers');
  }

  /**
   * Starts again what {@link suspend} stopped, and looks at every declaration again.
   */
  public async resume(): Promise<void> {
    const names = this.#suspended;

    this.#isSuspended = false;
    this.#suspended = [];

    for (const name of names) {
      // eslint-disable-next-line no-await-in-loop -- one at a time, as they were stopped
      await this.#options.engine.control(name, 'start').catch((error: unknown) => {
        this.#options.logger.warn({ err: error, container: name }, 'Could not start it again');
      });
      this.#options.onChange(name);
    }

    this.retry();
  }

  /**
   * Removes one container with the volumes nobody named: stopped first, as `docker stop` would,
   * when what it keeps is kept.
   *
   * @param container - The container.
   * @param isDataRemoved - Whether its own named volumes go too.
   */
  async #removeContainer(container: ListedContainer, isDataRemoved: boolean): Promise<void> {
    const { engine, logger } = this.#options;
    const mount = this.#options.context()?.dataMount;
    const dataVolume = mount?.kind === 'volume' ? mount.volume : null;
    // Where the data directory cannot be mounted in part, each volume is one of its own.
    const ownVolumes = isDataRemoved
      ? (await engine.inspectContainer(container.Id)).Mounts.flatMap(
          ({ Type: type, Name: name }) =>
            type === 'volume' && name !== undefined && name !== dataVolume ? [name] : [],
        )
      : [];

    if (!isDataRemoved) {
      await engine.control(container.Id, 'stop');
    }

    await removeWithVolumes(engine, container.Id, logger);
    await removeUnusedImage(engine, container.ImageID, logger);

    for (const volume of ownVolumes) {
      // eslint-disable-next-line no-await-in-loop -- a handful of volumes, one after another
      await engine.removeVolume(volume).catch((error: unknown) => {
        logger.warn({ err: error, volume }, 'Could not remove a volume of a removed container');
      });
    }
  }

  /**
   * Deletes the folders a removed container kept in the data directory, and in its cache.
   *
   * @param owner - The container.
   */
  async #removeFolders(owner: ManagedOwner): Promise<void> {
    const folder = containerFolder(owner);
    // A vendor's folder is named after the container alone: another vendor may declare the same.
    const isShared = [...this.#desired.values()]
      .flat()
      .some((spec) => containerFolder(spec) === folder);

    if (isShared) {
      return;
    }

    await Promise.all(
      [folder, path.join(CACHE_DIRECTORY, folder)].map(async (each) =>
        rm(path.join(this.#options.dataRoot, each), { recursive: true, force: true }),
      ),
    );
  }

  /**
   * Queues the work for one owner behind what is already queued for it.
   *
   * @param key - The owner.
   */
  #schedule(key: OwnerKey): void {
    const previous = this.#queues.get(key) ?? Promise.resolve();
    const next = previous.then(async () => {
      const specs = startOrder(this.#desired.get(key) ?? []);

      for (const spec of specs) {
        if (!this.#isWanted(spec)) {
          continue;
        }

        // eslint-disable-next-line no-await-in-loop -- one container at a time, one pull at a time
        await this.#ensureOne(spec);

        if (specs.some((other) => other.dependsOn?.[spec.dependencyId] === 'healthy')) {
          // eslint-disable-next-line no-await-in-loop -- what depends on it starts after it
          await this.#waitHealthy(spec);
        }
      }
    });

    this.#queues.set(key, next);
  }

  /**
   * Whether a container is still to be run: its owner may have been uninstalled, or a restore have
   * begun, while an image was being pulled.
   *
   * @param spec - The declaration the work was begun with.
   * @returns True while it is declared and nothing is suspended.
   */
  #isWanted(spec: ManagedContainerSpec): boolean {
    return (
      !this.#isSuspended &&
      (this.#desired.get(ownerKeyOf(spec.ownerKind, spec.vendorId)) ?? []).some(
        (each) => each.dependencyId === spec.dependencyId,
      )
    );
  }

  /**
   * Waits for a container to say it is healthy, for as long as it is given: what depends on it
   * starts after. One that never does is logged, and what depends on it is started regardless.
   *
   * @param spec - The container.
   * @returns Once healthy, or once its time is up.
   */
  async #waitHealthy(spec: ManagedContainerSpec): Promise<void> {
    const container = managedName(spec);
    const failure = await waitUntilUp(this.#options.engine, container, {
      settleMs: 0,
      healthTimeoutMs: this.#options.healthTimeoutMs ?? HEALTH_TIMEOUT_MS,
      // It may have run, and been restarted, long before this.
      allowedRestarts: Number.POSITIVE_INFINITY,
    }).catch((error: unknown) => errorMessage(error));

    if (failure !== null) {
      this.#options.logger.warn(
        { container, failure },
        'A container others wait for did not become healthy; starting them regardless',
      );
    }
  }

  /**
   * Remembers an owner whose container waits for the broker, and asks again in a while.
   *
   * @param key - The owner.
   */
  #awaitBroker(key: OwnerKey): void {
    this.#awaitingBroker.add(key);

    if (this.#brokerRetry === null) {
      this.#brokerRetry = setTimeout(() => {
        this.#brokerRetry = null;
        this.retryAwaitingBroker();
      }, this.#options.brokerRetryMs ?? BROKER_RETRY_MS);
      this.#brokerRetry.unref();
    }
  }

  /**
   * Makes one declared container exist, at a release the vendor accepts, made from what the
   * vendor declared, and running.
   *
   * @param spec - The declaration.
   */
  async #ensureOne(spec: ManagedContainerSpec): Promise<void> {
    const key = keyOf(spec.ownerKind, spec.vendorId, spec.dependencyId);
    const name = managedName(spec);
    const platform = this.#options.context();
    // A broker the environment names is the one; the house's is asked only without it.
    const broker = platform?.mqtt === null ? await this.#options.brokerFor?.(spec) : undefined;
    const context =
      platform === null || broker === undefined ? platform : { ...platform, mqtt: broker };

    /**
     * Records where it stands.
     *
     * @param fields - What changed.
     */
    const record = (fields: Partial<ManagedStatus>): void => {
      this.#status.set(key, {
        ownerKind: spec.ownerKind,
        vendorId: spec.vendorId,
        dependencyId: spec.dependencyId,
        containerName: name,
        state: 'missing',
        version: null,
        error: null,
        ...this.#status.get(key),
        ...fields,
      });
    };

    if (context === null) {
      record({ state: 'missing', error: 'Docker cannot be reached' });

      return;
    }

    try {
      // Before anything else, the container up to date too: the platform's own container made
      // again - a new image - is no longer on the network, and a container already running would
      // then look for the broker under a name nothing answers to.
      if (containerContext(spec, context).network !== 'host') {
        await this.ensureNetwork(context);
      }

      const existing = await this.#inspect(name);

      if (
        existing !== undefined &&
        isAnotherInstallations(existing.Config.Labels, this.#options.installationId)
      ) {
        record({
          state: 'missing',
          error: `Another NebulaHome on this Docker runs ${name}, so this one leaves it alone. Stop that one, or remove its container, to run it from here.`,
        });

        return;
      }

      // No broker, and the container needs one: it is not made, made again or started with an
      // empty address - see the header. One that exists is left exactly as it is.
      if (context.mqtt === null && this.#options.brokerFor !== undefined && speaksMqtt(spec)) {
        if (this.#status.get(key)?.error !== WAITING_FOR_BROKER) {
          this.#options.logger.info(
            { container: name, vendor: spec.vendorId },
            'A container waits for the house’s MQTT broker',
          );
        }

        record({
          state: existing?.State.Running === true ? 'running' : 'missing',
          error: WAITING_FOR_BROKER,
        });
        this.#awaitBroker(ownerKeyOf(spec.ownerKind, spec.vendorId));

        return;
      }

      const installedTag =
        existing === undefined ? null : parseImageReference(existing.Config.Image).tag;
      const labels =
        existing === undefined
          ? {}
          : ((await this.#options.engine.inspectImage(existing.Image))?.Config?.Labels ?? {});
      const installedVersion = installedTag === null ? null : versionOf(labels, installedTag);
      const isTooOld = !satisfiesMinimum(installedVersion ?? installedTag, spec.minVersion);
      const tag = installedTag !== null && !isTooOld ? installedTag : await this.#releaseFor(spec);
      const { body, hash } = managedCreateBody(spec, tag, context);

      if (
        existing !== undefined &&
        !isTooOld &&
        existing.Config.Labels[MANAGED_LABELS.spec] === hash
      ) {
        if (existing.State.Running !== true) {
          await this.#options.engine.control(existing.Id, 'start');
          this.#options.onChange(name);
        }

        record({ state: 'running', version: installedVersion ?? tag, error: null });

        return;
      }

      // Only what is not on the machine: a setting changed must reach the container without the
      // internet too.
      if ((await this.#options.engine.inspectImage(`${spec.image}:${tag}`)) === undefined) {
        record({ state: 'pulling', error: null });
        await this.#pull(spec, tag);
      }

      if (!this.#isWanted(spec)) {
        return;
      }

      await this.#prepareVolumes(spec, containerContext(spec, context));

      if (existing === undefined) {
        const id = await this.#options.engine.createContainer(name, body);

        await this.#options.engine.control(id, 'start');
      } else {
        await replaceContainer({
          engine: this.#options.engine,
          logger: this.#options.logger,
          id: existing.Id,
          name,
          wasRunning: true,
          body: {
            ...body,
            // What the image keeps where the declaration names no volume follows too; only that:
            // the data directory's own volume is never mounted whole.
            HostConfig: withCarriedVolumes(
              existing.Mounts.filter((mount) => isAnonymousVolume(mount.Name ?? '')),
              body['HostConfig'] as JsonObject,
            ),
          },
        });
      }

      this.#options.logger.info(
        { container: name, vendor: spec.vendorId, image: `${spec.image}:${tag}` },
        existing === undefined ? 'Made a container an integration runs' : 'Made it again',
      );
      record({ state: 'running', version: tag, error: null });
      this.#options.onChange(name);
    } catch (error: unknown) {
      if (!this.#isWanted(spec)) {
        // Cut short: its owner was uninstalled, or a restore began.
        return;
      }

      const message = errorMessage(error);

      this.#options.logger.error(
        { err: error, container: name, vendor: spec.vendorId },
        'Could not run a container an integration needs',
      );
      record({ state: 'missing', error: message.slice(0, 1000) });
    }
  }

  /**
   * Pulls one release of a container's image, until its owner is uninstalled.
   *
   * @param spec - The declaration.
   * @param tag - The release.
   */
  async #pull(spec: ManagedContainerSpec, tag: string): Promise<void> {
    const key = ownerKeyOf(spec.ownerKind, spec.vendorId);
    const abort = new AbortController();

    this.#pulls.set(key, abort);

    try {
      await pullImage({
        engine: this.#options.engine,
        image: spec.image,
        tag,
        signal: abort.signal,
      });
    } finally {
      this.#pulls.delete(key);
    }
  }

  /**
   * Reads a container by name.
   *
   * @param name - Its name.
   * @returns It, or undefined when there is none.
   */
  async #inspect(name: string): Promise<InspectedContainer | undefined> {
    try {
      return await this.#options.engine.inspectContainer(name);
    } catch (error: unknown) {
      if (error instanceof NotFoundError) {
        return undefined;
      }

      throw error;
    }
  }

  /**
   * The release to install: the newest the vendor accepts, or its minimum when the registry
   * cannot be asked - a pull of a release that does not exist then says so.
   *
   * @param spec - The declaration.
   * @returns The tag.
   */
  async #releaseFor(spec: ManagedContainerSpec): Promise<string> {
    try {
      const tags = await this.#options.registry.tags(parseImageReference(spec.image));

      return newestSatisfying(spec.minVersion, tags) ?? spec.minVersion;
    } catch (error: unknown) {
      this.#options.logger.warn(
        { err: error, image: spec.image },
        'Could not list the releases; installing the minimum',
      );

      return spec.minVersion;
    }
  }

  /**
   * Makes the network the managed containers share, and puts the platform on it under its name.
   * A container the owner installs on the platform's network joins the same one.
   *
   * Asked every time, not only when a container is made: the platform's container made again - a
   * new image - starts off the network, and one put on it by hand may lack the name the others
   * reach it by. Either way the containers already running look for the broker under a name that
   * answers nothing, or answers wrong.
   *
   * @param context - The platform.
   * @returns Once the platform is on it.
   */
  public async ensureNetwork(context: PlatformContext): Promise<void> {
    // One at a time: two owners' work side by side would both find it missing, and both make it.
    const work = this.#networkWork.then(async () => this.#ensureNetwork(context));

    this.#networkWork = work.catch(() => undefined);

    return work;
  }

  /**
   * See {@link ensureNetwork}.
   *
   * @param context - The platform.
   */
  async #ensureNetwork(context: PlatformContext): Promise<void> {
    const { engine, logger } = this.#options;
    const network = await engine.inspectNetwork(context.networkName);

    if (network === undefined) {
      await engine.createNetwork(context.networkName, NETWORK_LABELS);
    }

    const selfId = this.#options.selfId();

    if (context.network !== 'bridge' || selfId === null) {
      return;
    }

    const self = await this.#inspect(selfId);
    const endpoint = self?.NetworkSettings.Networks[context.networkName];

    if (endpoint?.Aliases.includes(context.platformAlias) === true) {
      return;
    }

    // On the network under other names only: off, and on again under the one the others use.
    if (endpoint !== undefined) {
      await engine.disconnectNetwork(context.networkName, selfId);
    }

    await engine.connectNetwork(context.networkName, selfId, [context.platformAlias]);
    logger.info(
      { network: context.networkName, alias: context.platformAlias },
      'Put the platform on the network its containers reach it by',
    );
  }

  /**
   * Makes each volume's folder, and writes the files a first start needs.
   *
   * @param spec - The declaration.
   * @param context - The platform: a volume kept apart has no folder here.
   */
  async #prepareVolumes(spec: ManagedContainerSpec, context: PlatformContext): Promise<void> {
    if (context.dataMount.kind === 'separate') {
      return;
    }

    await Promise.all(
      spec.volumes.map(async (volume) =>
        mkdir(path.join(this.#options.dataRoot, volumeFolder(spec, volume)), { recursive: true }),
      ),
    );

    // A first configuration may name the broker the way the container reaches it.
    const values = platformValues(context);

    await Promise.all(
      spec.seed.map(async (seed) => {
        const volume = spec.volumes.find((each) => each.name === seed.volume);

        if (volume === undefined) {
          return;
        }

        const file = path.join(this.#options.dataRoot, volumeFolder(spec, volume), seed.path);

        await mkdir(path.dirname(file), { recursive: true });

        try {
          // `wx`: written once, never over what the container has since made of it.
          await writeFile(file, fillPlaceholders(seed.content, values), { flag: 'wx' });
        } catch (error: unknown) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
            throw error;
          }
        }
      }),
    );
  }
}
