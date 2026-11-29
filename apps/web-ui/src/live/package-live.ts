/**
 * The packages' live topics this tab follows (`usePackageLive`), the last message heard on each,
 * and the socket they travel on (API.md 7).
 *
 * One follow per topic however many components draw it: a dashboard of five cards of one package
 * is one subscription, and the message each receives is the same object. A topic is followed
 * again every time the socket comes back, so the retained message arrives again too; until it
 * does, what was heard before the drop stands.
 */
import type { JsonValue, WsClientMessage, WsServerMessage } from '@nebulahome/contracts';

/** Sends one message on the socket. */
export type LiveSender = (message: WsClientMessage) => void;

/**
 * How one package's topic is kept: neither a package id nor a topic can hold a space.
 *
 * @param packageId - The package.
 * @param topic - The topic.
 * @returns The key.
 */
function keyOf(packageId: string, topic: string): string {
  return `${packageId} ${topic}`;
}

/**
 * Reads a key back.
 *
 * @param key - What {@link keyOf} wrote.
 * @returns The package and the topic.
 */
function partsOf(key: string): { readonly packageId: string; readonly topic: string } {
  const space = key.indexOf(' ');

  return { packageId: key.slice(0, space), topic: key.slice(space + 1) };
}

/**
 * A new id for one of a package's interfaces: from `getRandomValues`, which, unlike
 * `randomUUID`, an interface served over plain HTTP has too.
 *
 * @returns 24 hex digits.
 */
export function newPageId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** The packages' live topics and open interfaces of one tab. */
export class PackageLive {
  /** Who listens to each followed topic. */
  readonly #listeners = new Map<string, Set<() => void>>();

  /** The last message heard on each followed topic. */
  readonly #data = new Map<string, JsonValue>();

  /** The packages' interfaces open in this tab: page id to package. */
  readonly #pages = new Map<string, string>();

  /** The socket, while it is authenticated. */
  #send: LiveSender | undefined;

  /**
   * Starts sending on an authenticated socket, and opens every page and follows every topic
   * again: a new socket holds nothing, and the server said `closed` for the old one's pages.
   *
   * @param send - Sends on it.
   */
  public attach(send: LiveSender): void {
    this.#send = send;

    for (const [pageId, packageId] of this.#pages) {
      send({ type: 'package_page', packageId, pageId, state: 'open' });
    }

    for (const key of this.#listeners.keys()) {
      send({ type: 'package_subscribe', ...partsOf(key) });
    }
  }

  /** Stops sending: the socket dropped. What was heard stays until it comes back. */
  public detach(): void {
    this.#send = undefined;
  }

  /**
   * Follows a topic for one listener; the first follows it on the socket.
   *
   * @param packageId - The package.
   * @param topic - The topic.
   * @param listener - Told whenever a message arrives on it.
   * @returns What stops listening; the last one leaves the topic.
   */
  public follow(packageId: string, topic: string, listener: () => void): () => void {
    const key = keyOf(packageId, topic);
    const listeners = this.#listeners.get(key) ?? new Set<() => void>();

    if (listeners.size === 0) {
      this.#listeners.set(key, listeners);
      this.#send?.({ type: 'package_subscribe', packageId, topic });
    }

    listeners.add(listener);

    return (): void => {
      listeners.delete(listener);

      if (listeners.size === 0 && this.#listeners.get(key) === listeners) {
        this.#listeners.delete(key);
        this.#data.delete(key);
        this.#send?.({ type: 'package_unsubscribe', packageId, topic });
      }
    };
  }

  /**
   * The last message heard on a topic.
   *
   * @param packageId - The package.
   * @param topic - The topic.
   * @returns It, or undefined before the first.
   */
  public read(packageId: string, topic: string): JsonValue | undefined {
    return this.#data.get(keyOf(packageId, topic));
  }

  /**
   * Holds one of a package's interfaces open, telling its server, on this socket and every one
   * after it.
   *
   * @param packageId - The package.
   * @param pageId - The interface, as {@link newPageId} named it.
   * @returns What closes it.
   */
  public open(packageId: string, pageId: string): () => void {
    this.#pages.set(pageId, packageId);
    this.#send?.({ type: 'package_page', packageId, pageId, state: 'open' });

    return (): void => {
      this.#pages.delete(pageId);
      this.#send?.({ type: 'package_page', packageId, pageId, state: 'closed' });
    };
  }

  /**
   * Sends a package's server a message; one sent while the socket is down is lost, as the SDK
   * says.
   *
   * @param packageId - The package.
   * @param topic - The topic.
   * @param data - The message.
   * @param pageId - The interface it comes from.
   */
  public send(packageId: string, topic: string, data: JsonValue, pageId?: string): void {
    this.#send?.({
      type: 'package_send',
      packageId,
      topic,
      data,
      ...(pageId === undefined ? {} : { pageId }),
    });
  }

  /**
   * Keeps a message on a followed topic and tells its listeners. Anything else is not this
   * registry's business.
   *
   * @param message - What the server sent.
   */
  public apply(message: WsServerMessage): void {
    if (message.type !== 'package_message') {
      return;
    }

    const key = keyOf(message.packageId, message.topic);
    const listeners = this.#listeners.get(key);

    if (listeners === undefined) {
      return;
    }

    this.#data.set(key, message.data);

    for (const listener of listeners) {
      listener();
    }
  }

  /** Forgets every message, for whoever signs out; the listeners go with their components. */
  public reset(): void {
    this.#send = undefined;
    this.#data.clear();
  }
}

/** The tab's one registry. */
export const packageLive = new PackageLive();
