import { describe, expect, it } from 'vitest';

import type { BackupLocationView } from '@nebulahome/contracts';

import { formOf, isSavedPasswordKept, targetOf } from '@/backup/location-form';

const SAVED: BackupLocationView = {
  id: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01',
  name: 'NAS',
  target: {
    kind: 'smb',
    host: '192.168.1.20',
    share: 'backups',
    path: '',
    username: 'robin',
    hasPassword: true,
    domain: '',
    version: 'auto',
  },
  isEnabled: true,
  retention: { mode: 'count', value: 7 },
  lastResult: null,
  lastError: null,
  lastSuccessAt: null,
  freeBytes: null,
  totalBytes: null,
  spaceCheckedAt: null,
  archiveCount: 0,
  archiveBytes: 0,
  keptBytes: 0,
  scannedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

describe('targetOf', () => {
  it('trims the user, and leaves an empty password out', () => {
    const target = targetOf({ ...formOf(SAVED), username: '  robin ' });

    expect(target).toMatchObject({ kind: 'smb', username: 'robin' });
    expect('password' in target).toBe(false);
  });
});

describe('isSavedPasswordKept', () => {
  it('keeps the saved password for the same server and user', () => {
    expect(isSavedPasswordKept(formOf(SAVED), SAVED)).toBe(true);
  });

  it.each([
    ['another server', { host: '192.168.1.30' }],
    ['another user', { username: 'mallory' }],
    ['another domain', { domain: 'HOME' }],
    ['no user', { username: '' }],
  ])('asks for it again for %s', (nothing, change) => {
    expect(isSavedPasswordKept({ ...formOf(SAVED), ...change }, SAVED)).toBe(false);
  });

  it('has none to keep for a new location', () => {
    expect(isSavedPasswordKept(formOf(null, 'smb'), null)).toBe(false);
  });
});
