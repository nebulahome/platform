/**
 * The live channel's plumbing: one set of bus subscriptions, fanned out to every open socket.
 *
 * Subscribed once per process rather than once per socket. A hundred browsers watching a house
 * is a hundred sockets, not a hundred NATS subscriptions - and with a subscription each, one
 * state change would be decoded a hundred times before anybody could decide who is allowed to
 * see it.
 *
 * Which sockets get which event is decided here too. `core` fans out every change to everyone
 * on the bus; deciding who may see one is `api`'s job and nobody else's.
 */
import type { BusClient, BusSubscription } from '@nebulahome/bus';
import {
  automationEventSchema,
  backupEventSchema,
  brokerEventSchema,
  BUS_PATTERNS,
  busSubjects,
  containerEventSchema,
  deviceEventSchema,
  discoveryEventSchema,
  isDeviceEvent,
  jsonObjectSchema,
  libraryEventSchema,
  packageLiveMessageSchema,
  packagePresenceSyncSchema,
  platformEventSchema,
  stateChangedEventSchema,
  type JsonObject,
  type JsonValue,
  type LibraryKind,
  type PackagePresence,
  type PackageRpcCaller,
  type WsServerMessage,
  integrationEventSchema,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

/** The parts of the library that decide who may read an entity, or whether it is there. */
const SCOPING_KINDS: ReadonlySet<LibraryKind> = new Set([
  'areas',
  'tags',
  'entities',
  'devices',
  'aliases',
]);

/** How many retained live messages one package may have kept at once: the oldest goes first. */
const MAX_RETAINED_TOPICS = 256;

/** One open socket, as the fan-out sees it. */
export type Subscriber = {
  /** Which entity identifiers this socket may be told about. */
  readonly canRead: (entityId: string) => boolean;

  /** Which topics it asked for. */
  readonly topics: Set<string>;

  /** Which packages' live topics it follows, each as {@link liveKey} writes it. */
  readonly packageTopics: Set<string>;

  /** The package pages it holds open, by {@link liveKey} of the package and the page. */
  readonly packagePages?: ReadonlyMap<string, OpenPage>;

  /** Sends one message. */
  readonly send: (message: WsServerMessage) => void;

  /**
   * Decides again which entities it may hear about: one was added, or moved to another room or
   * tag, without a device event.
   */
  readonly registryChanged?: () => void;
};

/** One package page open on a socket, and whose tab it is in. */
export type OpenPage = {
  readonly packageId: string;
  readonly pageId: string;
  readonly caller: PackageRpcCaller;
};

/**
 * How a socket keeps one package's live topic: a package id and a topic cannot hold a space.
 *
 * @param packageId - The package.
 * @param topic - Its topic.
 * @returns The key.
 */
export function liveKey(packageId: string, topic: string): string {
  return `${packageId} ${topic}`;
}

/** Fans bus events out to the sockets that are allowed to see them. */
export class EventFanout {
  /** Every open socket. */
  readonly #subscribers = new Set<Subscriber>();

  /** The bus subscriptions, kept so they can be closed on shutdown. */
  readonly #subscriptions: BusSubscription[] = [];

  /** Each package's last retained live message on each topic, until it stops. */
  readonly #retained = new Map<string, Map<string, JsonValue>>();

  /** Where a failed dispatch is reported. */
  readonly #logger: PlatformLogger;

  /**
   * Creates the fan-out.
   *
   * @param logger - Where failures are reported.
   */
  public constructor(logger: PlatformLogger) {
    this.#logger = logger;
  }

  /**
   * Starts listening to the bus.
   *
   * @param client - The bus client to subscribe on.
   */
  public start(client: BusClient): void {
    this.#subscriptions.push(
      client.subscribe(
        BUS_PATTERNS.allStateChanges,
        stateChangedEventSchema,

        /**
         * Forwards one state change to whoever may see it.
         *
         * @param event - The change `core` published.
         */
        (event): void => {
          this.#dispatch('state', event.entityId, {
            type: 'state_changed',
            entityId: event.entityId,

            // Capability state is JSON by construction - it has just been decoded from the
            // bus - but its type has optional keys, which an index signature cannot accept.
            state: event.current.state as JsonObject,
            attributes: event.current.attributes,
            isAvailable: event.current.isAvailable,
            ...(event.current.isUpdating === true ? { isUpdating: true } : {}),
            changedAt: event.current.lastChanged,
            ...(event.current.context === undefined ? {} : { context: event.current.context }),
          });
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        BUS_PATTERNS.allDeviceEvents,
        deviceEventSchema,

        /**
         * Forwards one device lifecycle event.
         *
         * @param payload - What was published.
         * @param context - The subject, whose last token names the event.
         */
        (payload, context): void => {
          const event = context.subject.split('.').pop() ?? '';

          if (isDeviceEvent(event)) {
            this.#dispatch('devices', null, { type: 'device_event', event, payload });
          }
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        BUS_PATTERNS.allDiscoveryEvents,
        discoveryEventSchema,

        /**
         * Tells the sockets watching discovery that the proposals changed.
         *
         * Only the count travels: whoever wants the list reads it with the permission it takes,
         * and a socket that shows a badge needs nothing more.
         *
         * @param payload - How many devices the hub proposes now.
         * @param context - The subject, whose last token names the event.
         */
        (payload, context): void => {
          if (context.subject.split('.').pop() === 'changed') {
            this.#dispatch('discovery', null, {
              type: 'discovery_event',
              event: 'changed',
              count: payload.count,
            });
          }
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        busSubjects.integrationEvent(),
        integrationEventSchema,

        /**
         * Tells the sockets watching discovery that something an integration's page shows
         * changed: an account signed in, out, or asked to sign in again.
         *
         * Only the vendor travels, on the discovery topic its page already watches.
         *
         * @param payload - Which vendor.
         */
        (payload): void => {
          this.#dispatch('discovery', null, {
            type: 'integration_event',
            vendorId: payload.vendorId,
          });
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        busSubjects.brokerEvent(),
        brokerEventSchema,

        /**
         * Tells the sockets watching discovery that part of what a broker's page shows changed:
         * Matter's nodes, the MQTT broker's clients, a serial port plugged in.
         *
         * On the discovery topic, which takes `device:read` - what every broker read the page
         * makes takes - and which the page already watches. Only the part travels: the page
         * reads it again with the permission that takes.
         *
         * @param payload - Which broker, and which part.
         */
        (payload): void => {
          this.#dispatch('discovery', null, { type: 'broker_event', ...payload });
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        busSubjects.libraryEvent(),
        libraryEventSchema,

        /**
         * Tells every socket that part of the library an owner edits changed, and has each decide
         * again what it may hear when the change moves that: who may read an entity follows its
         * room and its tags.
         *
         * @param payload - Which part.
         */
        (payload): void => {
          if (SCOPING_KINDS.has(payload.kind)) {
            this.#registryChanged();
          }

          this.#dispatch('library', null, { type: 'library_event', kind: payload.kind });
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        busSubjects.containerEvent(),
        containerEventSchema,

        /**
         * Tells the sockets watching the containers that one changed or went away.
         *
         * Only the name travels: the page reads the container again with the permission that
         * takes.
         *
         * @param payload - Which container, and what happened.
         */
        (payload): void => {
          this.#dispatch('containers', null, { type: 'container_event', payload });
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        busSubjects.backupEvent(),
        backupEventSchema,

        /**
         * Tells the sockets watching the backups that a run began, moved on or ended.
         *
         * What travels is the run's id and phase: the page reads the run itself with the
         * permission that takes.
         *
         * @param payload - Which run, and where it stands.
         */
        (payload): void => {
          this.#dispatch('backups', null, { type: 'backup_event', payload });
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        busSubjects.platformEvent(),
        platformEventSchema,

        /**
         * Tells every socket that Nebula Home restarts or updates, or has stopped doing so: each
         * page shows it over whatever it shows, whoever is signed in.
         *
         * @param payload - The operation as it stands.
         */
        (payload): void => {
          this.#dispatch('system', null, { type: 'platform_event', payload });
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        BUS_PATTERNS.allAutomationEvents,
        automationEventSchema,

        /**
         * Tells the sockets watching the automations that a run started or ended, so a list can
         * show its last run and an editor its runs without asking again.
         *
         * @param payload - Which run, and how it ended.
         * @param context - The subject, whose last token names the automation.
         */
        (payload, context): void => {
          const automationId = context.subject.split('.').pop() ?? '';

          this.#dispatch('automations', null, {
            type: 'automation_event',
            automationId,
            payload,
          });
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        BUS_PATTERNS.allPackageEvents,
        jsonObjectSchema,

        /**
         * Forwards one package lifecycle event.
         *
         * @param payload - What was published.
         * @param context - The subject, whose last token names the event.
         */
        (payload, context): void => {
          const event = context.subject.split('.').pop() ?? '';

          // Anything else on this pattern is dropped rather than forwarded as an unknown event.
          if (
            event === 'installed' ||
            event === 'removed' ||
            event === 'started' ||
            event === 'stopped' ||
            event === 'configured'
          ) {
            if (
              (event === 'stopped' || event === 'removed') &&
              typeof payload['packageId'] === 'string'
            ) {
              // What a stopped package last said is no longer so: whoever opens it next waits for
              // it to say something again.
              this.#retained.delete(payload['packageId']);
            }

            this.#dispatch('packages', null, { type: 'package_event', event, payload });
          }
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        BUS_PATTERNS.allPackageLive,
        packageLiveMessageSchema,

        /**
         * Hands a package's live message to the sockets following its topic, and keeps it when
         * it asks to be kept. Only a package's own process speaks under its id.
         *
         * @param message - The topic, the message, whether to keep it.
         * @param context - The subject, whose fourth token names the package.
         */
        (message, context): void => {
          const packageId = context.subject.split('.')[3] ?? '';

          if (context.header.source !== packageId) {
            this.#logger.warn(
              { packageId, source: context.header.source },
              'A live message under another package’s id was dropped',
            );

            return;
          }

          if (message.isRetained) {
            this.#retain(packageId, message.topic, message.data);
          }

          const key = liveKey(packageId, message.topic);
          const forward: WsServerMessage = {
            type: 'package_message',
            packageId,
            topic: message.topic,
            data: message.data,
          };

          for (const subscriber of this.#subscribers) {
            if (subscriber.packageTopics.has(key)) {
              this.#deliver(subscriber, forward);
            }
          }
        },
      ),
    );

    this.#subscriptions.push(
      client.subscribe(
        BUS_PATTERNS.allPackagePresenceSync,
        packagePresenceSyncSchema,

        /**
         * Says `open` again for every page of the package open now: a process that just started
         * heard none of them open.
         *
         * @param request - Nothing.
         * @param context - The subject, whose fourth token names the package.
         */
        (request, context): void => {
          const packageId = context.subject.split('.')[3] ?? '';

          for (const subscriber of this.#subscribers) {
            for (const page of subscriber.packagePages?.values() ?? []) {
              if (page.packageId === packageId) {
                const presence: PackagePresence = {
                  pageId: page.pageId,
                  state: 'open',
                  caller: page.caller,
                };

                client.publish(busSubjects.packagePresence(packageId), presence, {
                  traceId: context.header.traceId,
                });
              }
            }
          }
        },
      ),
    );
  }

  /**
   * A package's last retained live message on a topic.
   *
   * @param packageId - The package.
   * @param topic - The topic.
   * @returns The message, or undefined when none is kept.
   */
  public retained(packageId: string, topic: string): JsonValue | undefined {
    return this.#retained.get(packageId)?.get(topic);
  }

  /**
   * Sends one message to every socket following a topic, for a topic fed from somewhere other than a bus event
   * of its own (the firewall's live list, gathered and paced by its cache).
   *
   * @param topic - The topic.
   * @param message - What to send.
   */
  public broadcast(topic: string, message: WsServerMessage): void {
    this.#dispatch(topic, null, message);
  }

  /**
   * Registers an open socket.
   *
   * @param subscriber - The socket.
   * @returns A function that unregisters it.
   */
  public add(subscriber: Subscriber): () => void {
    this.#subscribers.add(subscriber);

    return (): void => {
      this.#subscribers.delete(subscriber);
    };
  }

  /**
   * How many sockets are open.
   *
   * @returns The count.
   */
  public get size(): number {
    return this.#subscribers.size;
  }

  /**
   * Tells every socket that entities were added or moved without a device event - a derived
   * entity, a room renamed - so that each hears about them from now on rather than from its next
   * connection.
   */
  #registryChanged(): void {
    for (const subscriber of this.#subscribers) {
      subscriber.registryChanged?.();
    }
  }

  /** Stops listening to the bus. */
  public stop(): void {
    for (const subscription of this.#subscriptions) {
      subscription.unsubscribe();
    }

    this.#subscriptions.length = 0;
    this.#subscribers.clear();
    this.#retained.clear();
  }

  /**
   * Keeps a package's live message for whoever follows its topic later.
   *
   * @param packageId - The package.
   * @param topic - The topic.
   * @param data - The message.
   */
  #retain(packageId: string, topic: string, data: JsonValue): void {
    const kept = this.#retained.get(packageId) ?? new Map<string, JsonValue>();

    // Deleted first so a topic said again moves to the end, and the oldest is the first key.
    kept.delete(topic);

    if (kept.size >= MAX_RETAINED_TOPICS) {
      kept.delete(kept.keys().next().value ?? '');
    }

    kept.set(topic, data);
    this.#retained.set(packageId, kept);
  }

  /**
   * Sends one message to one socket.
   *
   * @param subscriber - The socket.
   * @param message - What to send.
   */
  #deliver(subscriber: Subscriber, message: WsServerMessage): void {
    try {
      subscriber.send(message);
    } catch (error: unknown) {
      // One socket failing to accept a message must not stop the others receiving it. The
      // socket itself is cleaned up by its own close handler.
      this.#logger.debug({ err: error }, 'Could not deliver to a socket');
    }
  }

  /**
   * Sends one message to every socket subscribed to a topic and allowed to see it.
   *
   * @param topic - Which subscription the message belongs to.
   * @param entityId - The entity it concerns, or null when it concerns none.
   * @param message - What to send.
   */
  #dispatch(topic: string, entityId: string | null, message: WsServerMessage): void {
    for (const subscriber of this.#subscribers) {
      if (!subscriber.topics.has(topic)) {
        continue;
      }

      if (entityId !== null && !subscriber.canRead(entityId)) {
        continue;
      }

      this.#deliver(subscriber, message);
    }
  }
}
