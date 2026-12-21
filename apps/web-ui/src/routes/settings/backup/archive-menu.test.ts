import { describe, expect, it, vi } from 'vitest';

import type { BackupArchive } from '@nebulahome/contracts';

import { archiveMenuItems, type ArchiveMenuContext } from '@/routes/settings/backup/archive-menu';

const ARCHIVE: BackupArchive = {
  locationId: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01',
  name: 'nebulahome-20261221T030000Z-aaaaaaaa.nhbk',
  madeAt: new Date('2026-12-21T03:00:00Z'),
  bytes: 1,
  sections: ['configuration'],
  keyId: null,
  platformVersion: null,
  restorable: 'ok',
  isKept: false,
  origin: { kind: 'elsewhere' },
  copies: [],
};

/**
 * The menu of a backup.
 *
 * @param change - What differs from a usual backup on an idle machine.
 * @returns The items, by id.
 */
function menu(
  change: Partial<ArchiveMenuContext> = {},
): Record<string, { disabled?: boolean; description?: string }> {
  const items = archiveMenuItems({
    archive: ARCHIVE,
    locationName: 'This machine',
    isRunActive: false,
    canRestoreHere: true,
    onRestore: vi.fn(),
    onToggleKeep: vi.fn(),
    onDelete: vi.fn(),
    ...change,
  });

  return Object.fromEntries(items.map((item) => [item.id ?? item.label, item]));
}

describe('archiveMenuItems', () => {
  it('offers everything for a usual backup, and says it is the only copy', () => {
    const items = menu();

    expect(items['restore']?.disabled).toBe(false);
    expect(items['delete']?.description).toBe('The only copy of it');
  });

  it.each([
    [
      'another version',
      { archive: { ...ARCHIVE, restorable: 'schema-mismatch' as const } },
      'another version',
    ],
    [
      'another database',
      { archive: { ...ARCHIVE, restorable: 'timescale-mismatch' as const } },
      'TimescaleDB',
    ],
    [
      'a damaged file',
      { archive: { ...ARCHIVE, restorable: 'unreadable' as const } },
      'cannot be read',
    ],
    ['no container', { canRestoreHere: false }, 'NebulaHome container'],
    ['a backup running', { isRunActive: true }, 'Waits for the backup'],
  ])('keeps Restore from %s, saying why', (nothing, change, reason) => {
    const restore = menu(change)['restore'];

    expect(restore?.disabled).toBe(true);
    expect(restore?.description).toContain(reason);
  });

  it('names the locations that keep a copy', () => {
    const copies = [{ locationId: ARCHIVE.locationId, locationName: 'NAS' }];

    expect(menu({ archive: { ...ARCHIVE, copies } })['delete']?.description).toBe(
      'From This machine only; NAS keeps a copy',
    );
  });

  it('waits with Delete while a run is active', () => {
    expect(menu({ isRunActive: true })['delete']?.disabled).toBe(true);
  });
});
