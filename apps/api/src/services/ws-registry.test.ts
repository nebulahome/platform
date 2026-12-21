/**
 * Active WebSocket registry tracking, cleanup and targeted user/session disconnection.
 */
import { describe, expect, it, vi } from 'vitest';

import { WS_CLOSE_TOKEN_EXPIRED } from '@nebulahome/contracts';

import { WsRegistry, type ManagedSocket } from './ws-registry.js';

/**
 * Creates a fake socket recording close calls.
 *
 * @param onClose - Optional callback fired synchronously on close.
 * @returns The socket handle and recorded close calls.
 */
function fakeSocket(onClose?: () => void): {
  socket: ManagedSocket;
  closed: { code: number | undefined; reason: string | Buffer | undefined }[];
} {
  const closed: { code: number | undefined; reason: string | Buffer | undefined }[] = [];

  return {
    socket: {
      close: vi.fn((code?: number, reason?: string | Buffer) => {
        closed.push({ code, reason });
        onClose?.();
      }),
    },
    closed,
  };
}

describe('WsRegistry', () => {
  it('registers, counts and removes empty user buckets cleanly', () => {
    const registry = new WsRegistry();
    const first = fakeSocket();
    const second = fakeSocket();

    registry.register('user-1', first.socket, 'sess-1');
    registry.register('user-1', second.socket, 'sess-2');

    expect(registry.countForUser('user-1')).toBe(2);
    expect(registry.size).toBe(2);

    registry.unregister('user-1', first.socket);
    expect(registry.countForUser('user-1')).toBe(1);

    registry.unregister('user-1', second.socket);
    expect(registry.countForUser('user-1')).toBe(0);
    expect(registry.size).toBe(0);
  });

  it('closes all sockets for one user without disturbing others and tolerates throwing closes', () => {
    const registry = new WsRegistry();
    const a1 = fakeSocket(() => {
      registry.unregister('user-a', a1.socket);
    });
    const a2: ManagedSocket = {
      close: vi.fn(() => {
        throw new Error('already closing');
      }),
    };
    const a3 = fakeSocket();
    const b1 = fakeSocket();

    registry.register('user-a', a1.socket);
    registry.register('user-a', a2);
    registry.register('user-a', a3.socket);
    registry.register('user-b', b1.socket);

    const closed = registry.closeUser('user-a');

    expect(closed).toBe(3);
    expect(a1.closed).toEqual([{ code: WS_CLOSE_TOKEN_EXPIRED, reason: 'Session revoked' }]);
    expect(a3.closed).toEqual([{ code: WS_CLOSE_TOKEN_EXPIRED, reason: 'Session revoked' }]);
    expect(b1.closed).toEqual([]);
    expect(registry.countForUser('user-a')).toBe(0);
    expect(registry.countForUser('user-b')).toBe(1);
  });

  it('closes only sockets bound to a specific revoked session', () => {
    const registry = new WsRegistry();
    const s1 = fakeSocket();
    const s2 = fakeSocket();
    const other = fakeSocket();

    registry.register('user-a', s1.socket, 'sess-old');
    registry.register('user-a', s2.socket, 'sess-new');
    registry.register('user-b', other.socket, 'sess-other');

    expect(registry.closeSession('sess-old', 4001, 'Logged out')).toBe(1);
    expect(s1.closed).toEqual([{ code: 4001, reason: 'Logged out' }]);
    expect(s2.closed).toEqual([]);
    expect(other.closed).toEqual([]);
    expect(registry.countForUser('user-a')).toBe(1);
  });
});
