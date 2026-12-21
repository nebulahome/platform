/**
 * Whether anything answers on a port, against a server on this machine: never a real device.
 */
import { createServer, type Server } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { reachHost } from './reach.js';

let server: Server | null = null;

afterEach(async () => {
  const open = server;

  server = null;
  await new Promise<void>((resolve) => {
    if (open === null) {
      resolve();
    } else {
      open.close(() => {
        resolve();
      });
    }
  });
});

/**
 * Starts a server on a free port of this machine.
 *
 * @returns Its port.
 */
async function listen(): Promise<number> {
  server = createServer((socket) => {
    socket.end();
  });

  await new Promise<void>((resolve) => {
    server?.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();

  return typeof address === 'object' && address !== null ? address.port : 0;
}

describe('reachHost', () => {
  it('says how long a connection took when something answers', async () => {
    const port = await listen();
    const ms = await reachHost('127.0.0.1', port);

    expect(ms).toBeGreaterThanOrEqual(0);
    expect(ms).toBeLessThan(5000);
  });

  it('says the port is closed when nothing listens there', async () => {
    const port = await listen();

    await new Promise<void>((resolve) => {
      server?.close(() => {
        resolve();
      });
    });
    server = null;

    await expect(reachHost('127.0.0.1', port)).rejects.toThrow(/refused the connection/u);
  });
});
