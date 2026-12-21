import { describe, expect, it } from 'vitest';

import type { BackupArchive } from '@nebulahome/contracts';

import { archiveLine, contentsText, copiesText } from '@/backup/archive-text';

const ARCHIVE: BackupArchive = {
  locationId: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01',
  name: 'nebulahome-20261221T030000Z-aaaaaaaa.nhbk',
  madeAt: new Date('2026-12-21T03:00:00Z'),
  bytes: 1,
  sections: ['configuration', 'history', 'packages', 'containers'],
  keyId: null,
  platformVersion: '2026.12.0',
  restorable: 'ok',
  isKept: false,
  origin: {
    kind: 'upload',
    requestedBy: { id: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e09', username: 'robin' },
  },
  copies: [],
};

describe('contentsText', () => {
  it.each([
    [['configuration', 'history', 'packages', 'containers'], 'Everything'],
    [['configuration'], 'Configuration only'],
    [['configuration', 'packages', 'containers'], 'No history'],
    [['configuration', 'history', 'containers'], 'No packages'],
    [['configuration', 'packages'], 'Configuration and packages'],
  ] as const)('%j', (sections, expected) => {
    expect(contentsText([...sections])).toBe(expected);
  });
});

describe('copiesText', () => {
  it('names one copy, counts more', () => {
    const copy = { locationId: ARCHIVE.locationId, locationName: 'NAS' };

    expect(copiesText([])).toBeNull();
    expect(copiesText([copy])).toBe('also on NAS');
    expect(copiesText([copy, copy])).toBe('also on 2 others');
  });
});

describe('archiveLine', () => {
  it('says where a backup came from, and its copies', () => {
    expect(
      archiveLine({
        ...ARCHIVE,
        copies: [{ locationId: ARCHIVE.locationId, locationName: 'NAS' }],
      }),
    ).toBe('Uploaded by robin · also on NAS');
  });

  it('says why one cannot be restored instead', () => {
    expect(archiveLine({ ...ARCHIVE, restorable: 'schema-mismatch' })).toBe(
      'Made by 2026.12.0; this Nebula cannot restore it',
    );
    expect(archiveLine({ ...ARCHIVE, restorable: 'unreadable' })).toBe('Damaged, or not a backup');
  });
});
