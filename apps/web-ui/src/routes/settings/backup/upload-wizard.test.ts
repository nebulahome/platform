import { describe, expect, it } from 'vitest';

import { checkUploadFile } from '@/routes/settings/backup/upload-wizard';
import { SAMPLE_ARCHIVES } from '@/testing/backup-samples';

const THERE = Object.values(SAMPLE_ARCHIVES)[0]?.[0];

/**
 * A file as the browser hands it over.
 *
 * @param text - What it holds.
 * @param name - What it is called.
 * @returns The file.
 */
function fileOf(text: string, name = 'mine.nhbk'): File {
  return new File([text], name);
}

describe('checkUploadFile', () => {
  it('refuses a file that does not start like a Nebula backup', async () => {
    expect(
      await checkUploadFile(fileOf('PK\u0003\u0004zip'), { archives: [], freeBytes: null }),
    ).toEqual({
      kind: 'not-a-backup',
    });
  });

  it('says a backup is there already, by its name', async () => {
    const archive = THERE;

    if (archive === undefined) {
      throw new Error('The samples hold no archive');
    }

    expect(
      await checkUploadFile(fileOf('NHBACKUP…', archive.name), {
        archives: [archive],
        freeBytes: null,
      }),
    ).toEqual({ kind: 'already', archive });
  });

  it('says a backup does not fit, and that one fits', async () => {
    const file = fileOf('NHBACKUP and the rest');

    expect(await checkUploadFile(file, { archives: [], freeBytes: 4 })).toEqual({
      kind: 'too-big',
    });
    expect(await checkUploadFile(file, { archives: [], freeBytes: 1024 })).toEqual({
      kind: 'fits',
    });
    expect(await checkUploadFile(file, { archives: [], freeBytes: null })).toEqual({
      kind: 'fits',
    });
  });
});
