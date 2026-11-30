/**
 * Topics of the live channel followed only while a page that shows them is open (HANDOFF_FIREWALL.md §9.4): the
 * firewall's live traffic is heavy and of interest to one page, so it is not among those every tab follows. The
 * first listener subscribes on the socket, the last one leaves; a new socket subscribes again to every topic
 * still followed. Messages go to the listeners as they come: a page that keeps a list builds it itself.
 */
import type { WsClientMessage, WsServerMessage, WsTopic } from '@nebulahome/contracts';

/** Sends a message on the socket. */
type Sender = (message: WsClientMessage) => void;

/** Told of every message of the topics it follows. */
export type PageTopicListener = (message: WsServerMessage) => void;

/** Which message types belong to which page topic. */
const TOPIC_OF: Partial<Record<WsServerMessage['type'], WsTopic>> = {
  firewall_live: 'firewall',
};

/** The topics followed by the pages open. */
export class PageTopics {
  readonly #listeners = new Map<WsTopic, Set<PageTopicListener>>();
  #send: Sender | undefined;

  /**
   * Starts sending on an authenticated socket, and follows again every topic a page follows.
   *
   * @param send - Sends on it.
   */
  public attach(send: Sender): void {
    this.#send = send;
    for (const topic of this.#listeners.keys()) send({ type: 'subscribe', topic });
  }

  /** Stops sending: the socket dropped. */
  public detach(): void {
    this.#send = undefined;
  }

  /**
   * Follows a topic for one listener; the first follows it on the socket.
   *
   * @param topic - The topic.
   * @param listener - Told of each of its messages.
   * @returns What stops listening; the last one leaves the topic.
   */
  public follow(topic: WsTopic, listener: PageTopicListener): () => void {
    let listeners = this.#listeners.get(topic);
    if (listeners === undefined) {
      listeners = new Set();
      this.#listeners.set(topic, listeners);
      this.#send?.({ type: 'subscribe', topic });
    }
    listeners.add(listener);
    const own = listeners;
    return (): void => {
      own.delete(listener);
      if (own.size === 0 && this.#listeners.get(topic) === own) {
        this.#listeners.delete(topic);
        this.#send?.({ type: 'unsubscribe', topic });
      }
    };
  }

  /**
   * Hands a message to the listeners of its topic.
   *
   * @param message - What the server sent.
   */
  public apply(message: WsServerMessage): void {
    const topic = TOPIC_OF[message.type];
    if (topic === undefined) return;
    for (const listener of this.#listeners.get(topic) ?? []) listener(message);
  }

  /** Forgets everything: the session ended. */
  public reset(): void {
    this.#listeners.clear();
    this.#send = undefined;
  }
}

/** The one registry of the tab. */
export const pageTopics = new PageTopics();
