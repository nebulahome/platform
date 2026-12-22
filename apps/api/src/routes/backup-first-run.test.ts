/**
 * What the first run may ask with no credential: only while there is no account. The upload and the
 * restore need rows to answer from, and are tried against a real database in
 * `tests/integration/setup.test.ts`.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import {
  backupRequests,
  buildTestServer,
  databaseAnswering,
  emptyDatabase,
  stopHub,
} from '../testing/hub-harness.js';

const HEAD = Buffer.from('NHBACKUP and the rest of its header').toString('base64');
let server: FastifyInstance;

afterEach(async () => {
  stopHub();
  await server.close();
});

describe('the first run', () => {
  it('has a file judged by its first bytes, beside what this machine runs', async () => {
    server = await buildTestServer(true, emptyDatabase());

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/backup/first-run/check',
      payload: { head: HEAD },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      restorable: 'needs-key',
      keyId: 'cd'.repeat(16),
      machineVersion: expect.any(String) as string,
      maxUploadBytes: expect.any(Number) as number,
    });
    expect(backupRequests.at(-1)).toEqual({ method: 'inspect', payload: { head: HEAD } });
  });

  it('takes no more than the longest header there is', async () => {
    server = await buildTestServer(true, emptyDatabase());

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/backup/first-run/check',
      payload: { head: Buffer.alloc(100_000).toString('base64') },
    });

    expect(response.statusCode).toBe(400);
  });

  it('finds the towns called so, or the one a position is in', async () => {
    server = await buildTestServer(true, emptyDatabase());

    const typed = await server.inject({ url: '/api/v1/setup/towns?q=vicenza' });
    const placed = await server.inject({
      url: '/api/v1/setup/towns?latitude=45.6&longitude=11.62',
    });
    const neither = await server.inject({ url: '/api/v1/setup/towns?latitude=45.6' });

    expect(typed.json<{ items: unknown[] }>().items[0]).toMatchObject({
      name: 'Vicenza',
      region: 'Veneto',
    });
    expect(placed.json<{ items: unknown[] }>().items).toHaveLength(1);
    expect(neither.statusCode).toBe(400);
  });

  it('is asked nothing any more once there is an account', async () => {
    // One account, found by every question.
    server = await buildTestServer(
      true,
      databaseAnswering(...Array.from({ length: 20 }, () => [{ id: 'owner' }])),
    );

    const before = backupRequests.length;
    const responses = await Promise.all([
      server.inject({ url: '/api/v1/setup/towns?q=vicenza' }),
      server.inject({
        method: 'POST',
        url: '/api/v1/backup/first-run/check',
        payload: { head: HEAD },
      }),
      server.inject({
        method: 'PUT',
        url: '/api/v1/backup/first-run/archive?name=mine.nhbk',
        headers: { 'content-type': 'application/octet-stream' },
        payload: Buffer.from('NHBACKUP'),
      }),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([409, 409, 409]);
    expect(backupRequests.slice(before)).toEqual([]);
  });
});
