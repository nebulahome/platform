/**
 * What an archive's plain header tells, and whether this machine could restore it: the schema
 * and the TimescaleDB are looked at before the key, and an unreadable archive before all.
 */
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';

import { describe, expect, it, vi } from 'vitest';

import {
  headerFactsOf,
  readHead,
  restorabilityOf,
  startsLikeArchive,
  type RestoreContext,
  type StoredFacts,
} from './header-facts.js';
import { createEncryptStream } from './stream-cipher.js';

const KEY_ID = 'ab'.repeat(16);

/**
 * An archive with a header that says what is given.
 *
 * @param publicData - What the header says.
 * @returns The archive's bytes.
 */
async function archiveSaying(publicData: Record<string, unknown>): Promise<Buffer> {
  const encryptor = createEncryptStream(randomBytes(32), KEY_ID, publicData);
  const [out] = await Promise.all([
    buffer(encryptor),
    pipeline(Readable.from([Buffer.from('plain text')]), encryptor),
  ]);

  return out;
}

describe('headerFactsOf', () => {
  it('reads when, what, by which version and with which key', async () => {
    const facts = headerFactsOf(
      await archiveSaying({
        createdAt: '2026-12-01T03:00:00.000Z',
        sections: ['configuration', 'history', 'nonsense'],
        platformVersion: '2026.12.0',
        schema: { version: 28, latestHash: 'abc' },
        timescaledbVersion: '2.17.2',
        unpackedBytes: 5000,
      }),
    );

    expect(facts).toEqual({
      keyId: KEY_ID,
      madeAt: new Date('2026-12-01T03:00:00.000Z'),
      sections: ['configuration', 'history'],
      platformVersion: '2026.12.0',
      schemaVersion: 28,
      schemaHash: 'abc',
      timescaledbVersion: '2.17.2',
      unpackedBytes: 5000,
    });
  });

  it('takes what it lacks as unknown', async () => {
    const facts = headerFactsOf(await archiveSaying({ createdAt: '2026-12-01T03:00:00.000Z' }));

    expect(facts).toMatchObject({
      sections: [],
      platformVersion: null,
      schemaVersion: null,
      schemaHash: null,
      timescaledbVersion: null,
    });
  });

  it('refuses a header that does not say when the archive was made', async () => {
    await expect(archiveSaying({ sections: [] }).then(headerFactsOf)).rejects.toThrow(
      /when it was made/u,
    );
  });

  it('refuses a header cut short', async () => {
    const whole = await archiveSaying({ createdAt: '2026-12-01T03:00:00.000Z' });

    expect(() => headerFactsOf(whole.subarray(0, 40))).toThrow(/cut short/u);
  });
});

describe('startsLikeArchive', () => {
  it('knows the first word, and the start of it', () => {
    expect(startsLikeArchive(Buffer.from('NHBACKUP and more'))).toBe(true);
    expect(startsLikeArchive(Buffer.from('NHBA'))).toBe(true);
    expect(startsLikeArchive(Buffer.alloc(0))).toBe(true);
  });

  it('says no to anything else', () => {
    expect(startsLikeArchive(Buffer.from('PK\u0003\u0004zip'))).toBe(false);
    expect(startsLikeArchive(Buffer.from('hello'))).toBe(false);
  });
});

describe('readHead', () => {
  it('reads no more than it is asked for, and lets the stream go', async () => {
    const source = Readable.from([Buffer.alloc(10), Buffer.alloc(10), Buffer.alloc(10)]);

    expect((await readHead(source, 15)).length).toBe(15);
    expect(source.destroyed).toBe(true);
  });
});

describe('restorabilityOf', () => {
  const facts: StoredFacts = {
    isReadable: true,
    keyId: KEY_ID,
    schemaVersion: 28,
    schemaHash: 'abc',
    timescaledbVersion: '2.17.2',
  };

  /**
   * What this machine is.
   *
   * @param canInstall - Whether it can install the TimescaleDB.
   * @returns The context, and the question about the TimescaleDB it will be asked.
   */
  function machine(canInstall: boolean): {
    context: RestoreContext;
    ask: ReturnType<typeof vi.fn<RestoreContext['canInstallTimescale']>>;
  } {
    const ask = vi.fn<RestoreContext['canInstallTimescale']>(async () =>
      Promise.resolve(canInstall),
    );

    return {
      context: {
        schema: { version: 28, latestHash: 'abc' },
        hasKey: (keyId) => keyId === KEY_ID,
        canInstallTimescale: ask,
      },
      ask,
    };
  }

  it('is ok for an archive of this schema, this key and a TimescaleDB it can install', async () => {
    await expect(restorabilityOf(facts, machine(true).context)).resolves.toBe('ok');
  });

  it('is unreadable when the header could not be read', async () => {
    await expect(
      restorabilityOf({ ...facts, isReadable: false }, machine(true).context),
    ).resolves.toBe('unreadable');
  });

  it('is a schema mismatch for another version or another hash, without asking the database', async () => {
    const { context, ask } = machine(true);

    await expect(restorabilityOf({ ...facts, schemaVersion: 27 }, context)).resolves.toBe(
      'schema-mismatch',
    );
    await expect(restorabilityOf({ ...facts, schemaHash: 'other' }, context)).resolves.toBe(
      'schema-mismatch',
    );
    await expect(restorabilityOf({ ...facts, schemaVersion: null }, context)).resolves.toBe(
      'schema-mismatch',
    );
    expect(ask).not.toHaveBeenCalled();
  });

  it('is a TimescaleDB mismatch when the server cannot install that version', async () => {
    const { context, ask } = machine(false);

    await expect(restorabilityOf(facts, context)).resolves.toBe('timescale-mismatch');
    expect(ask).toHaveBeenCalledWith('2.17.2');
  });

  it('needs the key when it was made with another, after the other checks pass', async () => {
    await expect(
      restorabilityOf({ ...facts, keyId: 'cd'.repeat(16) }, machine(true).context),
    ).resolves.toBe('needs-key');
    await expect(
      restorabilityOf({ ...facts, keyId: 'cd'.repeat(16) }, machine(false).context),
    ).resolves.toBe('timescale-mismatch');
  });
});
