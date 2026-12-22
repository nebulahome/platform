/**
 * A location's backups through the API: who may list, download, upload, delete and keep them; a
 * download's one-use ticket; an upload streamed to a file that never outlives the request.
 *
 * The backup service is a fake on an in-memory bus; the data directory is a folder of the test's.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type * as Config from '@nebulahome/config';

import {
  BACKUP_ARCHIVE,
  backupFake,
  backupRequests,
  bearer,
  buildTestServer,
  stopHub,
} from '../testing/hub-harness.js';

/** What the disk is said to have room for; the true room when null. */
const disk = vi.hoisted(() => ({ room: null as number | null }));

vi.mock('@nebulahome/config', async (importOriginal) => {
  const real = await importOriginal<typeof Config>();

  return {
    ...real,
    roomIn: async (directory: string): Promise<number | null> =>
      disk.room === null ? real.roomIn(directory) : Promise.resolve(disk.room),
  };
});

const LOCATION = BACKUP_ARCHIVE.locationId;
const ARCHIVE = BACKUP_ARCHIVE.name;
const dataDir = mkdtempSync(path.join(tmpdir(), 'nebula-api-backup-'));
let server: FastifyInstance;

beforeAll(async () => {
  // What an earlier start was receiving when it stopped.
  mkdirSync(path.join(dataDir, 'cache/transfers/in'), { recursive: true });
  writeFileSync(path.join(dataDir, 'cache/transfers/in/left-over.part'), 'half a backup');
  server = await buildTestServer(true, undefined, {
    NEBULA_DATA_DIR: dataDir,
    BACKUP_UPLOAD_MAX_BYTES: '2048',
  });
});

afterAll(async () => {
  stopHub();
  await server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

/**
 * What is left in the uploads folder.
 *
 * @returns The file names.
 */
function leftInTransfers(): string[] {
  try {
    return readdirSync(path.join(dataDir, 'cache', 'transfers', 'in'));
  } catch {
    return [];
  }
}

describe("a location's backups", () => {
  it('lists them for anybody who may read the settings', async () => {
    const response = await server.inject({
      method: 'GET',
      url: `/api/v1/backup/locations/${LOCATION}/archives`,
      headers: { authorization: await bearer('settings:read') },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ items: [{ name: ARCHIVE }], problem: null });
    expect(backupRequests.at(-1)).toEqual({
      method: 'location_archives',
      payload: { locationId: LOCATION },
    });
  });

  it('reads a location again, and forgets an emptied one only at the word of who may delete', async () => {
    const scan = `/api/v1/backup/locations/${LOCATION}/scan`;
    const reader = { authorization: await bearer('settings:read') };
    const owner = { authorization: await bearer('settings:read', 'backup:restore') };

    expect((await server.inject({ method: 'POST', url: scan, headers: reader })).statusCode).toBe(
      200,
    );
    expect(backupRequests.at(-1)?.payload).toEqual({ locationId: LOCATION, isEmptied: false });

    const refused = await server.inject({
      method: 'POST',
      url: `${scan}?emptied=true`,
      headers: reader,
    });
    const said = await server.inject({
      method: 'POST',
      url: `${scan}?emptied=true`,
      headers: owner,
    });

    expect(refused.statusCode).toBe(403);
    expect(said.statusCode).toBe(200);
    expect(backupRequests.at(-1)?.payload).toEqual({ locationId: LOCATION, isEmptied: true });
  });

  it('keeps every archive action from somebody without backup:restore', async () => {
    const authorization = await bearer('settings:read', 'settings:write');
    const archive = `/api/v1/backup/locations/${LOCATION}/archives/${ARCHIVE}`;
    const responses = await Promise.all([
      server.inject({ method: 'POST', url: `${archive}/download`, headers: { authorization } }),
      server.inject({ method: 'DELETE', url: archive, headers: { authorization } }),
      server.inject({
        method: 'PUT',
        url: `${archive}/keep`,
        headers: { authorization },
        payload: { isKept: true },
      }),
      server.inject({
        method: 'PUT',
        url: `/api/v1/backup/locations/${LOCATION}/archives?name=mine.nhbk`,
        headers: { authorization, 'content-type': 'application/octet-stream' },
        payload: Buffer.from('ARCHIVE'),
      }),
    ]);

    expect(responses.map((response) => response.statusCode)).toEqual([403, 403, 403, 403]);
  });
});

describe('a download', () => {
  it('is fetched once with its ticket, with no other credential, and released after', async () => {
    const prepared = await server.inject({
      method: 'POST',
      url: `/api/v1/backup/locations/${LOCATION}/archives/${ARCHIVE}/download`,
      headers: { authorization: await bearer('backup:restore') },
    });

    expect(prepared.statusCode).toBe(200);

    const { ticket, bytes } = prepared.json<{ ticket: string; bytes: number }>();

    expect(bytes).toBe(7);

    const looked = await server.inject({
      method: 'HEAD',
      url: `/api/v1/backup/downloads/${ticket}`,
    });
    const fetched = await server.inject({
      method: 'GET',
      url: `/api/v1/backup/downloads/${ticket}`,
    });
    const again = await server.inject({ method: 'GET', url: `/api/v1/backup/downloads/${ticket}` });

    expect(looked.statusCode).toBe(200);
    expect(fetched.statusCode).toBe(200);
    expect(fetched.body).toBe('ARCHIVE');
    expect(fetched.headers['content-disposition']).toBe(`attachment; filename="${ARCHIVE}"`);
    expect(fetched.headers['cache-control']).toBe('no-store');
    expect(again.statusCode).toBe(404);

    await expect
      .poll(() => backupRequests.some(({ method }) => method === 'release_download'))
      .toBe(true);
  });

  it('answers 404 to a ticket nobody issued', async () => {
    const response = await server.inject({
      method: 'GET',
      url: `/api/v1/backup/downloads/${'A'.repeat(43)}`,
    });

    expect(response.statusCode).toBe(404);
  });
});

describe('an upload', () => {
  const url = `/api/v1/backup/locations/${LOCATION}/archives?name=mine.nhbk`;

  it('reaches the backup service as a file, kept, and leaves nothing behind', async () => {
    const response = await server.inject({
      method: 'PUT',
      url,
      headers: {
        authorization: await bearer('backup:restore'),
        'content-type': 'application/octet-stream',
      },
      payload: Buffer.from('NHBACKUP'),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ name: 'mine.nhbk', isKept: true });
    expect(backupRequests.at(-1)).toMatchObject({
      method: 'ingest_upload',
      payload: { locationId: LOCATION, fileName: 'mine.nhbk', text: 'NHBACKUP' },
    });
    expect(leftInTransfers()).toEqual([]);
  });

  it('needs a Content-Length', async () => {
    const response = await server.inject({
      method: 'PUT',
      url,
      headers: {
        authorization: await bearer('backup:restore'),
        'content-type': 'application/octet-stream',
      },
      payload: Readable.from([Buffer.from('NHBACKUP')]),
    });

    expect(response.statusCode).toBe(411);
  });

  it('refuses a file larger than an upload may be', async () => {
    const response = await server.inject({
      method: 'PUT',
      url,
      headers: {
        authorization: await bearer('backup:restore'),
        'content-type': 'application/octet-stream',
      },
      payload: Buffer.alloc(4096),
    });

    expect(response.statusCode).toBe(413);
  });

  it('receives nothing the disk has no room for: the database writes there too', async () => {
    const before = backupRequests.length;

    disk.room = 3;

    const response = await server.inject({
      method: 'PUT',
      url,
      headers: {
        authorization: await bearer('backup:restore'),
        'content-type': 'application/octet-stream',
      },
      payload: Buffer.from('NHBACKUP'),
    });

    disk.room = null;

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { details: { reason: 'no-room-here' } } });
    expect(backupRequests.slice(before)).toEqual([]);
    expect(leftInTransfers()).toEqual([]);
  });

  it('receives one at a time, and says so to the second before it is sent', async () => {
    const headers = {
      authorization: await bearer('backup:restore'),
      'content-type': 'application/octet-stream',
    };
    const [first, second] = await Promise.all([
      server.inject({ method: 'PUT', url, headers, payload: Buffer.from('NHBACKUP') }),
      server.inject({ method: 'PUT', url, headers, payload: Buffer.from('NHBACKUP') }),
    ]);
    const refused = [first, second].find((response) => response.statusCode !== 200);

    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 409]);
    expect(refused?.json()).toMatchObject({ error: { details: { reason: 'busy' } } });

    // And the next one after it.
    expect(
      (await server.inject({ method: 'PUT', url, headers, payload: Buffer.from('NHBACKUP') }))
        .statusCode,
    ).toBe(200);
  });

  it('clears at its start what an earlier one was receiving', () => {
    expect(existsSync(path.join(dataDir, 'cache/transfers/in/left-over.part'))).toBe(false);
  });

  it('stops a body longer than it declared, and removes what it wrote', async () => {
    // Node's HTTP parser never passes more than Content-Length; this is the check behind it.
    const before = backupRequests.length;
    const response = await server.inject({
      method: 'PUT',
      url,
      headers: {
        authorization: await bearer('backup:restore'),
        'content-type': 'application/octet-stream',
        'content-length': '3',
      },
      payload: Readable.from([Buffer.from('NHBACKUP')]),
    });

    expect(response.statusCode).toBe(400);
    await expect.poll(leftInTransfers).toEqual([]);
    expect(backupRequests.slice(before)).toEqual([]);
  });

  it('refuses what is no backup at its first bytes, and has room for the next', async () => {
    const before = backupRequests.length;
    const headers = {
      authorization: await bearer('backup:restore'),
      'content-type': 'application/octet-stream',
    };
    const refused = await server.inject({
      method: 'PUT',
      url,
      headers: { ...headers, 'content-length': '2000' },
      // The rest never comes: it is not waited for.
      payload: Readable.from([Buffer.from('PK a zip')]),
    });

    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ error: { details: { reason: 'not-a-backup' } } });
    expect(backupRequests.slice(before)).toEqual([]);
    expect(leftInTransfers()).toEqual([]);
    expect(
      (await server.inject({ method: 'PUT', url, headers, payload: Buffer.from('NHBACKUP') }))
        .statusCode,
    ).toBe(200);
  });

  it('lets go of one that stops arriving, so the next is not refused for ever', async () => {
    const headers = {
      authorization: await bearer('backup:restore'),
      'content-type': 'application/octet-stream',
    };

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      const stuck = new Readable({ read: () => undefined });
      const upload = server
        .inject({
          method: 'PUT',
          url,
          headers: { ...headers, 'content-length': '2000' },
          payload: stuck,
        })
        .catch((error: unknown) => error);

      stuck.push(Buffer.from('NHBACKUP'));

      while (leftInTransfers().length === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }

      vi.advanceTimersByTime(60_000);
      await upload;
    } finally {
      vi.useRealTimers();
    }

    await expect.poll(leftInTransfers).toEqual([]);
    expect(
      (await server.inject({ method: 'PUT', url, headers, payload: Buffer.from('NHBACKUP') }))
        .statusCode,
    ).toBe(200);
  });

  it('says why the backup service refused it, and removes the file', async () => {
    const response = await server.inject({
      method: 'PUT',
      url: `/api/v1/backup/locations/${LOCATION}/archives?name=not-a-backup.nhbk`,
      headers: {
        authorization: await bearer('backup:restore'),
        'content-type': 'application/octet-stream',
      },
      payload: Buffer.from('NHBACKUP'),
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { details: { reason: 'not-a-backup' } } });
    expect(leftInTransfers()).toEqual([]);
  });
});

describe('deleting and keeping', () => {
  const archive = `/api/v1/backup/locations/${LOCATION}/archives/${ARCHIVE}`;

  it('deletes a backup', async () => {
    const response = await server.inject({
      method: 'DELETE',
      url: archive,
      headers: { authorization: await bearer('backup:restore') },
    });

    expect(response.statusCode).toBe(204);
  });

  it('waits for the backup that is running', async () => {
    backupFake.isBusy = true;

    const response = await server.inject({
      method: 'DELETE',
      url: archive,
      headers: { authorization: await bearer('backup:restore') },
    });

    backupFake.isBusy = false;

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { details: { reason: 'busy' } } });
  });

  it('keeps a backup', async () => {
    const response = await server.inject({
      method: 'PUT',
      url: `${archive}/keep`,
      headers: { authorization: await bearer('backup:restore') },
      payload: { isKept: true },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ isKept: true });
  });
});
