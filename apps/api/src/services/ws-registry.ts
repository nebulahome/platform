/**
 * Registry of authenticated live WebSocket connections keyed by user.
 *
 * A live socket stays open past HTTP requests, so revoking sessions in the database and setting a
 * per-user JWT cutoff in {@link Authenticator} is not enough on its own: active sockets must also
 * be closed immediately when a user is deactivated, deleted, signed out everywhere or cut off by
 * an SSO outage.
 */
import type { WebSocket } from 'ws';

import { WS_CLOSE_TOKEN_EXPIRED } from '@nebulahome/contracts';

/** Minimal socket surface needed to track and close a live connection. */
export type ManagedSocket = Pick<WebSocket, 'close'>;

/** Tracks open authenticated WebSocket connections per user and optional session id. */
export class WsRegistry {
  /** Open sockets grouped by owning `userId`. */
  readonly #byUser = new Map<string, Set<ManagedSocket>>();

  /** Optional `sessionId` associated with each registered socket. */
  readonly #sessionBySocket = new WeakMap<ManagedSocket, string>();

  /**
   * Registers an authenticated socket under its owner.
   *
   * @param userId - Owning user id.
   * @param socket - The authenticated WebSocket connection.
   * @param sessionId - Optional session id for targeted session revocation.
   */
  public register(userId: string, socket: ManagedSocket, sessionId?: string): void {
    let sockets = this.#byUser.get(userId);

    if (sockets === undefined) {
      sockets = new Set<ManagedSocket>();
      this.#byUser.set(userId, sockets);
    }

    sockets.add(socket);

    if (sessionId !== undefined) {
      this.#sessionBySocket.set(socket, sessionId);
    }
  }

  /**
   * Removes a socket from the registry when it closes or errors.
   *
   * @param userId - Owning user id.
   * @param socket - The socket to remove.
   */
  public unregister(userId: string, socket: ManagedSocket): void {
    const sockets = this.#byUser.get(userId);

    if (sockets === undefined) {
      return;
    }

    sockets.delete(socket);

    if (sockets.size === 0) {
      this.#byUser.delete(userId);
    }
  }

  /**
   * Closes every open socket belonging to a user.
   *
   * @param userId - Whose sockets to close.
   * @param code - WebSocket close code, defaulting to {@link WS_CLOSE_TOKEN_EXPIRED}.
   * @param reason - Close frame reason text.
   * @returns How many sockets were closed.
   */
  public closeUser(
    userId: string,
    code: number = WS_CLOSE_TOKEN_EXPIRED,
    reason = 'Session revoked',
  ): number {
    const sockets = this.#byUser.get(userId);

    if (sockets === undefined) {
      return 0;
    }

    // Snapshot and detach first because closing a socket can fire its close handler synchronously.
    const targets = [...sockets];
    this.#byUser.delete(userId);

    for (const socket of targets) {
      closeSafely(socket, code, reason);
    }

    return targets.length;
  }

  /**
   * Closes every open socket bound to a specific session id.
   *
   * @param sessionId - The revoked session id.
   * @param code - WebSocket close code, defaulting to {@link WS_CLOSE_TOKEN_EXPIRED}.
   * @param reason - Close frame reason text.
   * @returns How many sockets were closed.
   */
  public closeSession(
    sessionId: string,
    code: number = WS_CLOSE_TOKEN_EXPIRED,
    reason = 'Session revoked',
  ): number {
    const matched: { readonly userId: string; readonly socket: ManagedSocket }[] = [];

    for (const [userId, sockets] of this.#byUser) {
      for (const socket of sockets) {
        if (this.#sessionBySocket.get(socket) === sessionId) {
          matched.push({ userId, socket });
        }
      }
    }

    for (const entry of matched) {
      this.unregister(entry.userId, entry.socket);
      closeSafely(entry.socket, code, reason);
    }

    return matched.length;
  }

  /**
   * Returns how many open sockets are currently registered for a user.
   *
   * @param userId - User id to inspect.
   * @returns The number of registered sockets.
   */
  public countForUser(userId: string): number {
    return this.#byUser.get(userId)?.size ?? 0;
  }

  /**
   * Total number of registered sockets across all users.
   *
   * @returns Count of tracked sockets.
   */
  public get size(): number {
    let total = 0;

    for (const sockets of this.#byUser.values()) {
      total += sockets.size;
    }

    return total;
  }
}

/**
 * Closes a socket without allowing one faulty handle to interrupt closing the remaining sockets.
 *
 * @param socket - Socket to close.
 * @param code - WebSocket close code.
 * @param reason - Close frame reason text.
 */
function closeSafely(socket: ManagedSocket, code: number, reason: string): void {
  try {
    socket.close(code, reason);
  } catch {
    // Socket may already be closing or torn down by the transport.
  }
}
