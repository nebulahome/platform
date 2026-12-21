/**
 * What a backup setting and a location accept: the shapes the interface sends, and nothing that
 * could turn into an option of the mount command a location ends up in.
 */
import { describe, expect, it } from 'vitest';

import {
  backupArchiveListSchema,
  backupFrequencySchema,
  backupIngestUploadRequestSchema,
  backupLocationTestResultSchema,
  backupLocationCreateSchema,
  backupScheduleSchema,
  backupTargetInputSchema,
  canReusePassword,
  isSameBackupTarget,
  localPathProblem,
  timeOfDaySchema,
  type BackupTargetInput,
} from './backup.js';
import { SETTINGS } from './settings.js';

describe('the backup settings', () => {
  it('parse their own defaults', () => {
    for (const setting of SETTINGS.filter((each) => each.key.startsWith('backup.'))) {
      expect(setting.schema.safeParse(setting.defaultValue).success, setting.key).toBe(true);
    }
  });

  it('take a time on a 24-hour clock and a real time zone', () => {
    expect(timeOfDaySchema.safeParse('03:45').success).toBe(true);
    expect(timeOfDaySchema.safeParse('24:00').success).toBe(false);
    expect(timeOfDaySchema.safeParse('3:45').success).toBe(false);
    expect(
      backupScheduleSchema.safeParse({ mode: 'fixed', time: '02:30', timezone: 'Europe/Rome' })
        .success,
    ).toBe(true);
    expect(
      backupScheduleSchema.safeParse({ mode: 'fixed', time: '02:30', timezone: 'Mars/Olympus' })
        .success,
    ).toBe(false);
  });

  it('take each day of a custom week once', () => {
    expect(
      backupFrequencySchema.safeParse({ mode: 'custom', days: ['monday', 'thursday'] }).success,
    ).toBe(true);
    expect(
      backupFrequencySchema.safeParse({ mode: 'custom', days: ['monday', 'monday'] }).success,
    ).toBe(false);
    expect(backupFrequencySchema.safeParse({ mode: 'custom', days: [] }).success).toBe(false);
  });
});

describe('a backup location', () => {
  it('fills what the owner left out', () => {
    const location = backupLocationCreateSchema.parse({
      name: 'NAS',
      target: { kind: 'smb', host: 'nas.local', share: 'backups' },
    });

    expect(location.isEnabled).toBe(true);
    expect(location.retention).toEqual({ mode: 'count', value: 7 });
    expect(location.target).toMatchObject({ path: '', username: '', version: 'auto' });
  });

  it.each([
    ['a host carrying a mount option', { kind: 'smb', host: 'nas,uid=0', share: 'b' }],
    ['a host with a space', { kind: 'nfs', host: 'nas local', export: '/x' }],
    ['a share with a slash', { kind: 'smb', host: 'nas', share: 'a/b' }],
    ['a path that climbs out', { kind: 'ftp', host: 'nas', path: 'a/../../etc' }],
    ['a relative local folder', { kind: 'local', path: 'backups' }],
    ['a local folder with ..', { kind: 'local', path: '/mnt/../etc' }],
    ['an export that is not absolute', { kind: 'nfs', host: 'nas', export: 'volume1' }],
  ])('refuses %s', (nothing, target) => {
    expect(backupTargetInputSchema.safeParse(target).success).toBe(false);
  });

  it('never takes the system location from the owner', () => {
    expect(backupTargetInputSchema.safeParse({ kind: 'system' }).success).toBe(false);
  });
});

describe('localPathProblem', () => {
  it.each([
    ['/mnt/usb/backups', null],
    ['/media/disk', null],
    ['/data/backups', 'The data directory'],
    ['/data', 'The data directory'],
    ['/proc/self', 'A system folder'],
    ['/etc', 'A system folder'],
    ['/', 'Choose a folder'],
    ['//etc', 'A system folder'],
    ['/./etc/x', 'A system folder'],
    ['/data/./backups', 'The data directory'],
  ])('%s', (folder, expected) => {
    const problem = localPathProblem(folder, '/data');

    if (expected === null) {
      expect(problem).toBeNull();
    } else {
      expect(problem).toContain(expected);
    }
  });
});

describe('a local folder', () => {
  it('is stored normalised', () => {
    expect(backupTargetInputSchema.parse({ kind: 'local', path: '//mnt/./usb//' })).toEqual({
      kind: 'local',
      path: '/mnt/usb',
    });
  });

  it('refuses a trailing /.', () => {
    expect(backupTargetInputSchema.safeParse({ kind: 'local', path: '/mnt/usb/.' }).success).toBe(
      false,
    );
  });
});

describe('canReusePassword', () => {
  const STORED = { host: 'nas', username: 'robin', domain: 'HOME', password: 'sealed' };
  const SMB = backupTargetInputSchema.parse({
    kind: 'smb',
    host: 'nas',
    share: 'b',
    username: 'robin',
    domain: 'HOME',
  });

  it('reuses it for the same server, user and domain', () => {
    expect(canReusePassword(STORED, SMB)).toBe(true);
  });

  it.each([
    ['another host', { host: 'evil' }],
    ['another user', { username: 'mallory' }],
    ['another domain', { domain: 'WORK' }],
    ['the user emptied', { username: '' }],
  ])('forgets it for %s', (nothing, change) => {
    expect(canReusePassword(STORED, { ...SMB, ...change })).toBe(false);
  });

  it('knows the place a location writes to already, whatever its password', () => {
    const stored = {
      kind: 'smb',
      config: {
        version: 'auto',
        host: 'nas',
        share: 'b',
        path: '',
        username: 'robin',
        domain: 'HOME',
        password: { $sealed: 'v1:x' },
      },
    };

    /**
     * The target as typed again.
     *
     * @param change - What differs from the stored one.
     * @returns The target.
     */
    const typed = (change: Record<string, string>): BackupTargetInput =>
      backupTargetInputSchema.parse({ ...SMB, ...change });

    expect(isSameBackupTarget(stored, typed({ password: 'typed again' }))).toBe(true);
    expect(isSameBackupTarget(stored, typed({ host: '192.168.1.20' }))).toBe(false);
    expect(isSameBackupTarget(stored, typed({ path: 'casa' }))).toBe(false);
    expect(isSameBackupTarget({ kind: 'local', config: { path: '/mnt/usb' } }, SMB)).toBe(false);
  });

  it('ignores the domain for FTP', () => {
    const ftp = backupTargetInputSchema.parse({ kind: 'ftp', host: 'nas', username: 'robin' });

    expect(canReusePassword({ host: 'nas', username: 'robin' }, ftp)).toBe(true);
  });
});

describe('an archive list', () => {
  const ARCHIVE = {
    locationId: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01',
    name: 'nebulahome-20261221T030000Z-aaaaaaaa.nhbk',
    madeAt: '2026-12-21T03:00:00.000Z',
    bytes: 1024,
    sections: ['configuration', 'history'],
    keyId: null,
    platformVersion: '2026.12.0',
    restorable: 'ok',
    isKept: false,
    origin: { kind: 'upload', requestedBy: null },
    copies: [{ locationId: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e02', locationName: 'NAS' }],
  };

  it('carries each archive with where it came from and its copies', () => {
    const list = backupArchiveListSchema.parse({
      items: [ARCHIVE],
      scannedAt: null,
      problem: null,
      isDisconnected: false,
    });

    expect(list.items[0]?.madeAt).toBeInstanceOf(Date);
    expect(list.items[0]?.origin).toEqual({ kind: 'upload', requestedBy: null });
  });

  it('refuses an origin it does not know', () => {
    expect(
      backupArchiveListSchema.safeParse({
        items: [{ ...ARCHIVE, origin: { kind: 'stolen' } }],
        scannedAt: null,
        problem: null,
      }).success,
    ).toBe(false);
  });
});

describe('a test result', () => {
  it('lists its steps', () => {
    expect(
      backupLocationTestResultSchema.safeParse({
        isReachable: false,
        message: 'The server turned down the user, password or domain.',
        freeBytes: null,
        archiveCount: null,
        totalBytes: null,
        steps: [
          { id: 'reach', status: 'ok', detail: '4 ms', message: null },
          { id: 'authenticate', status: 'failed', detail: null, message: 'Refused' },
          { id: 'write', status: 'skipped', detail: null, message: null },
        ],
      }).success,
    ).toBe(true);
  });
});

describe('an upload handed to the backup service', () => {
  it.each(['../../etc/passwd', 'a/b.nhbk', 'x.nhbk'])('never names a path: %s', (tempName) => {
    expect(
      backupIngestUploadRequestSchema.safeParse({
        locationId: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01',
        fileName: 'mine.nhbk',
        tempName,
      }).success,
    ).toBe(false);
  });
});
