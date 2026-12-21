/**
 * The containers an integration runs: how one is named, labelled, configured and found again.
 *
 * What the bundle declared reaches here with the vendor's settings already put in (by `hub`), and
 * what is left in braces is the platform's: how the container reaches the platform's broker, and
 * the time zone. Only the supervisor knows how the container it makes reaches the rest - on the
 * bridge by the platform container's name, on the host network by its loopback, in development by
 * Docker's name for the machine - so it fills those in here.
 *
 * Where a volume lives is never the bundle's to say: under `containers/<id>/<volume>` of the data
 * directory, so a backup takes it, or under the cache for one the bundle marks as such.
 *
 * Everything the supervisor needs to find a container again is on it, as labels: which vendor
 * runs it, which of its containers it is, and a hash of what it was made from. A container whose
 * hash differs from its declaration's is made again; one that matches is left running.
 *
 * And which installation made it: a development platform and the all-in-one container may share
 * one Docker, each with a supervisor that would otherwise make the other's `nebulahome-<vendor>`
 * again - its broker, its network - every time it looked. A container another installation made
 * is left to it.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';

import { CACHE_DIRECTORY, CONTAINERS_DIRECTORY } from '@nebulahome/config';
import {
  managedName,
  managedOwnedName,
  type JsonObject,
  type ManagedContainerSpec,
  type ManagedOwner,
  type ManagedVolume,
  type PlatformNetworkMode,
} from '@nebulahome/contracts';

/** The labels a managed container carries. */
export const MANAGED_LABELS = {
  managed: 'io.nebulahome.managed',

  /** `vendor` or `package`: who declares it. Absent on containers made before packages had any. */
  ownerKind: 'io.nebulahome.owner-kind',

  /** The vendor that declares it, or the package. */
  vendor: 'io.nebulahome.vendor',
  dependency: 'io.nebulahome.dependency',
  spec: 'io.nebulahome.spec',
  minVersion: 'io.nebulahome.min-version',
  installation: 'io.nebulahome.installation',
} as const;

/** The labels the network the managed containers share carries. */
export const NETWORK_LABELS = { [MANAGED_LABELS.managed]: 'true' } as const;

/** How the platform's own data directory reaches Docker, so a volume can be put inside it. */
export type DataMount =
  /** A named volume - the compose file's `nebula-data` - mounted in part, by `Subpath`. */
  | { readonly kind: 'volume'; readonly volume: string }
  /** A folder of the host: bound in part. The path is the host's. */
  | { readonly kind: 'bind'; readonly hostPath: string }
  /** Neither can be used - an engine too old for `Subpath` - so each volume is a volume. */
  | { readonly kind: 'separate' };

/** What the platform looks like to the containers it makes. */
export type PlatformContext = {
  readonly network: PlatformNetworkMode;

  /** Which installation this is, labelled on every container it makes. */
  readonly installationId: string;

  /** The network the managed containers share, on a bridge or in development. */
  readonly networkName: string;

  /** The name the platform's container has on it. */
  readonly platformAlias: string;

  /** The broker, as the platform's own services reach it; null when there is none. */
  readonly mqtt: {
    readonly url: string;
    readonly username: string | undefined;
    readonly password: string | undefined;
  } | null;
  readonly timezone: string;
  readonly dataMount: DataMount;
};

/**
 * Whether another installation made a managed container, which this one then leaves alone.
 *
 * @param labels - The container's labels.
 * @param installationId - This installation.
 * @returns True for one labelled with another installation; false for this one's, and for one
 *   made before containers were labelled with it, which is taken as this one's.
 */
export function isAnotherInstallations(
  labels: Readonly<Record<string, string>>,
  installationId: string,
): boolean {
  const made = labels[MANAGED_LABELS.installation];

  return made !== undefined && made !== installationId;
}

// In contracts, since `hub` names the container too: the integration's page links to its ingress.
export { managedName };

/**
 * The name the other containers on the network reach a managed container by: a vendor's by its
 * id, as it always was; a package's by its owned name, which no vendor's can be.
 *
 * @param spec - The declaration.
 * @returns The alias.
 */
export function managedAlias(spec: ManagedOwner): string {
  return spec.ownerKind === 'package' ? managedOwnedName(spec) : spec.dependencyId;
}

/**
 * Who declares a managed container, from its labels: a vendor unless they say a package.
 *
 * @param labels - The container's labels.
 * @returns The kind.
 */
export function ownerKindOf(
  labels: Readonly<Record<string, string>>,
): ManagedContainerSpec['ownerKind'] {
  return labels[MANAGED_LABELS.ownerKind] === 'package' ? 'package' : 'vendor';
}

/**
 * The broker's address as a container the platform makes reaches it.
 *
 * @param context - The platform.
 * @returns The URL, or an empty string when there is no broker.
 */
function brokerUrlFor(context: PlatformContext): string {
  if (context.mqtt === null) {
    return '';
  }

  const url = new URL(context.mqtt.url);

  // On the host network a container shares the platform's loopback; on a bridge it reaches the
  // platform's container by its name; a platform that is not in a container is the machine,
  // which Docker names host.docker.internal.
  url.hostname =
    context.network === 'host'
      ? url.hostname
      : context.network === 'bridge'
        ? context.platformAlias
        : 'host.docker.internal';

  return url.href.replace(/\/$/, '');
}

/**
 * What the platform's placeholders stand for.
 *
 * @param context - The platform.
 * @returns Each placeholder's value.
 */
export function platformValues(context: PlatformContext): Readonly<Record<string, string>> {
  return {
    'platform.mqtt.url': brokerUrlFor(context),
    'platform.mqtt.username': context.mqtt?.username ?? '',
    'platform.mqtt.password': context.mqtt?.password ?? '',
    'platform.timezone': context.timezone,
    // Where a page served through the platform listens: on the host's network only its loopback,
    // which the platform shares and the house does not; on the containers' network, everywhere.
    'platform.ingress.host': context.network === 'host' ? '127.0.0.1' : '0.0.0.0',
  };
}

/**
 * The platform as one container sees it. A container with a page served through the platform
 * leaves the host's network for the containers' own, where nothing but the platform reaches the
 * page, and so reaches the platform as one made in development does - unless it must stay for
 * the house's multicast.
 *
 * @param spec - The container.
 * @param context - The platform.
 * @returns The context its network, broker address and placeholders follow.
 */
export function containerContext(
  spec: Pick<ManagedContainerSpec, 'ingress' | 'hostNetwork'>,
  context: PlatformContext,
): PlatformContext {
  return context.network === 'host' && spec.ingress !== undefined && spec.hostNetwork !== true
    ? { ...context, network: 'native' }
    : context;
}

/** What `ingressUrlOf` reads of a container's inspect. */
export type IngressInspect = {
  readonly HostConfig: { readonly NetworkMode?: string | undefined };
  readonly NetworkSettings: {
    readonly Networks: Readonly<
      Record<string, { readonly IPAddress?: string | undefined } | undefined>
    >;
    readonly Ports?: Readonly<
      Record<string, readonly { readonly HostPort?: string | undefined }[] | null>
    > | null;
  };
};

/**
 * Where the platform reaches a container's page: on its loopback for one on the host's network,
 * by the port Docker published on the loopback for a platform outside Docker, and otherwise at
 * the container's address on the containers' network.
 *
 * @param port - The page's container port.
 * @param container - The container, inspected.
 * @param context - The platform.
 * @returns `http://…`, or null while the container has no such address - stopped, or being made.
 */
export function ingressUrlOf(
  port: number,
  container: IngressInspect,
  context: PlatformContext,
): string | null {
  if (container.HostConfig.NetworkMode === 'host') {
    return `http://127.0.0.1:${String(port)}`;
  }

  if (context.network === 'native') {
    const published = container.NetworkSettings.Ports?.[`${String(port)}/tcp`]?.[0]?.HostPort;

    return published === undefined || published === '' ? null : `http://127.0.0.1:${published}`;
  }

  const address = container.NetworkSettings.Networks[context.networkName]?.IPAddress;

  return address === undefined || address === '' ? null : `http://${address}:${String(port)}`;
}

/**
 * Puts the platform's values in place of their placeholders. A placeholder that is not the
 * platform's is left as it is: `hub` put in the vendor's, and a brace in a value is text.
 *
 * @param value - The text.
 * @param values - What each placeholder stands for.
 * @returns The text, filled in.
 */
export function fillPlaceholders(value: string, values: Readonly<Record<string, string>>): string {
  return value.replaceAll(/\{(platform\.[a-z.]+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/**
 * The folder of the data directory a container's volumes live in, relative to the directory; the
 * ones that can be made again are under the cache, in a folder of the same path.
 *
 * @param spec - The container.
 * @returns `containers/<id>`.
 */
export function containerFolder(spec: ManagedOwner): string {
  // A vendor's container keeps the folder it always had, named after its own id.
  return path.posix.join(
    CONTAINERS_DIRECTORY,
    spec.ownerKind === 'package' ? managedOwnedName(spec) : spec.dependencyId,
  );
}

/**
 * The folder of the data directory one volume lives in, relative to the directory.
 *
 * @param spec - Its container.
 * @param volume - The volume.
 * @returns `containers/<id>/<name>`, or `cache/containers/<id>/<name>`.
 */
export function volumeFolder(spec: ManagedOwner, volume: ManagedVolume): string {
  const folder = path.posix.join(containerFolder(spec), volume.name);

  return volume.isCache ? path.posix.join(CACHE_DIRECTORY, folder) : folder;
}

/**
 * How a folder of the data directory is mounted into a container.
 *
 * @param folder - The folder, relative to the data directory.
 * @param target - Where the container sees it.
 * @param dataMount - How the data directory reaches Docker.
 * @param separateName - The volume it is instead, where the data directory cannot be mounted in
 * part.
 * @param isReadOnly - Whether the container may only read it.
 * @returns The entry of `HostConfig.Mounts`.
 */
export function folderMount(
  folder: string,
  target: string,
  dataMount: DataMount,
  separateName: string,
  isReadOnly = false,
): JsonObject {
  const readOnly = isReadOnly ? { ReadOnly: true } : {};

  switch (dataMount.kind) {
    case 'volume': {
      return {
        Type: 'volume',
        Source: dataMount.volume,
        Target: target,
        VolumeOptions: { Subpath: folder },
        ...readOnly,
      };
    }

    case 'bind': {
      return {
        Type: 'bind',
        Source: `${dataMount.hostPath.replace(/[/\\]+$/, '')}/${folder}`,
        Target: target,
        ...readOnly,
      };
    }

    case 'separate': {
      return { Type: 'volume', Source: separateName, Target: target, ...readOnly };
    }
  }
}

/**
 * How one volume is mounted.
 *
 * @param spec - Its container.
 * @param volume - The volume.
 * @param dataMount - How the data directory reaches Docker.
 * @returns The entry of `HostConfig.Mounts`.
 */
function mountOf(
  spec: ManagedContainerSpec,
  volume: ManagedVolume,
  dataMount: DataMount,
): JsonObject {
  return folderMount(
    volumeFolder(spec, volume),
    volume.path,
    dataMount,
    `${managedName(spec)}-${volume.name}`,
  );
}

/** Nanoseconds in a millisecond: Docker counts a healthcheck's times in nanoseconds. */
const NANOSECONDS_PER_MILLISECOND = 1_000_000;

/**
 * A declared healthcheck, in Docker's words.
 *
 * @param healthcheck - The declaration.
 * @returns Docker's `Healthcheck`.
 */
function healthcheckOf(healthcheck: NonNullable<ManagedContainerSpec['healthcheck']>): JsonObject {
  return {
    Test: [...healthcheck.test],
    ...(healthcheck.intervalMs === undefined
      ? {}
      : { Interval: healthcheck.intervalMs * NANOSECONDS_PER_MILLISECOND }),
    ...(healthcheck.timeoutMs === undefined
      ? {}
      : { Timeout: healthcheck.timeoutMs * NANOSECONDS_PER_MILLISECOND }),
    ...(healthcheck.retries === undefined ? {} : { Retries: healthcheck.retries }),
    ...(healthcheck.startPeriodMs === undefined
      ? {}
      : { StartPeriod: healthcheck.startPeriodMs * NANOSECONDS_PER_MILLISECOND }),
  };
}

/**
 * An owner's containers in the order they start: each after those it depends on. The
 * declaration refused a circle, so every container finds its place; one naming a container that
 * is not declared waits for nothing.
 *
 * @param specs - The owner's containers.
 * @returns The same containers, each after what it starts after.
 */
export function startOrder(specs: readonly ManagedContainerSpec[]): ManagedContainerSpec[] {
  const byId = new Map(specs.map((spec) => [spec.dependencyId, spec]));
  const ordered: ManagedContainerSpec[] = [];
  const placed = new Set<string>();

  /**
   * Places a container after what it depends on.
   *
   * @param spec - The container.
   * @param path - The containers that led here, against a circle.
   */
  const place = (spec: ManagedContainerSpec, path: readonly string[]): void => {
    if (placed.has(spec.dependencyId) || path.includes(spec.dependencyId)) {
      return;
    }

    for (const id of Object.keys(spec.dependsOn ?? {})) {
      const before = byId.get(id);

      if (before !== undefined) {
        place(before, [...path, spec.dependencyId]);
      }
    }

    placed.add(spec.dependencyId);
    ordered.push(spec);
  };

  for (const spec of specs) {
    place(spec, []);
  }

  return ordered;
}

/**
 * The body of `POST /containers/create` for a declared container.
 *
 * @param spec - The declaration, the vendor's settings in it.
 * @param tag - The release to run.
 * @param platform - The platform.
 * @returns The body, and the hash it carries.
 */
export function managedCreateBody(
  spec: ManagedContainerSpec,
  tag: string,
  platform: PlatformContext,
): { readonly body: JsonObject; readonly hash: string } {
  const context = containerContext(spec, platform);
  // A platform outside Docker cannot reach the containers' network: the page is published for
  // it, on the loopback only, at a port Docker picks. Anywhere else it is never published.
  const ingressPorts =
    platform.network === 'native' && spec.ingress !== undefined
      ? { [`${String(spec.ingress.port)}/tcp`]: [{ HostIp: '127.0.0.1', HostPort: '' }] }
      : {};
  const values = platformValues(context);
  const env = spec.env.map((entry) => `${entry.name}=${fillPlaceholders(entry.value, values)}`);
  const isHost = context.network === 'host';
  const hash = specHash(spec, env, context);

  const body: JsonObject = {
    Image: `${spec.image}:${tag}`,
    Env: env,
    Labels: {
      [MANAGED_LABELS.managed]: 'true',
      [MANAGED_LABELS.ownerKind]: spec.ownerKind,
      [MANAGED_LABELS.vendor]: spec.vendorId,
      [MANAGED_LABELS.dependency]: spec.dependencyId,
      [MANAGED_LABELS.spec]: hash,
      [MANAGED_LABELS.minVersion]: spec.minVersion,
      [MANAGED_LABELS.installation]: context.installationId,
    },
    ExposedPorts: Object.fromEntries(
      [
        ...spec.ports.map((port) => `${String(port.container)}/${port.protocol}`),
        ...Object.keys(ingressPorts),
      ].map((port) => [port, {}]),
    ),
    ...(spec.command === undefined
      ? {}
      : { Cmd: spec.command.map((argument) => fillPlaceholders(argument, values)) }),
    ...(spec.healthcheck === undefined ? {} : { Healthcheck: healthcheckOf(spec.healthcheck) }),
    HostConfig: {
      RestartPolicy: { Name: 'unless-stopped' },
      Mounts: spec.volumes.map((volume) => mountOf(spec, volume, context.dataMount)),
      Devices: spec.devices.map((device) => ({
        PathOnHost: device.host,
        PathInContainer: device.container,
        CgroupPermissions: 'rwm',
      })),
      NetworkMode: isHost ? 'host' : context.networkName,
      ...(isHost
        ? {}
        : {
            PortBindings: {
              ...Object.fromEntries(
                spec.ports.map((port) => [
                  `${String(port.container)}/${port.protocol}`,
                  [{ HostPort: String(port.host) }],
                ]),
              ),
              ...ingressPorts,
            },
          }),
      ...(context.network === 'native'
        ? { ExtraHosts: ['host.docker.internal:host-gateway'] }
        : {}),
    },
    ...(isHost
      ? {}
      : {
          NetworkingConfig: {
            EndpointsConfig: { [context.networkName]: { Aliases: [managedAlias(spec)] } },
          },
        }),
  };

  return { body, hash };
}

/**
 * The hash of what a container was made from: when it differs from its declaration's, the
 * container is made again.
 *
 * The release is not in it - a container is upgraded when its version falls below the minimum,
 * not whenever the newest release moves - and the password is, because a container still holding
 * the old one could not reach the broker.
 *
 * @param spec - The declaration.
 * @param env - Its environment, filled in.
 * @param context - The platform.
 * @returns A short hex hash.
 */
function specHash(
  spec: ManagedContainerSpec,
  env: readonly string[],
  context: PlatformContext,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        image: spec.image,
        env,
        volumes: spec.volumes,
        devices: spec.devices,
        ports: spec.ports,
        // Present only when declared, so what a container was made from before they existed
        // still hashes the same and is not made again.
        ...(spec.command === undefined ? {} : { command: spec.command }),
        ...(spec.healthcheck === undefined ? {} : { healthcheck: spec.healthcheck }),
        ...(spec.ingress === undefined ? {} : { ingress: spec.ingress }),
        network: context.network,
        dataMount: context.dataMount,
        installation: context.installationId,
      }),
    )
    .digest('hex')
    .slice(0, 16);
}
