/**
 * A Backup page with something on it, for the gallery and the tests: a cache already holding the
 * state, the locations, the runs and the settings, so the page renders without an API.
 */
import { QueryClient } from '@tanstack/react-query';

import {
  PERMISSIONS,
  type BackupArchive,
  type BackupLocationView,
  type BackupRunView,
  type BackupStatusView,
  type SessionUser,
  type SettingsResponse,
} from '@nebulahome/contracts';

import { archivesOf, BACKUP_QUERY_KEYS } from '@/backup/api';
import { SETTINGS_QUERY_KEYS } from '@/settings/api';

/** A quiet night: low load from 02:00 to 05:00, busy evenings. */
const PROFILE = Array.from({ length: 96 }, (nothing, slot) => {
  const hour = slot / 4;

  return (
    Math.round(
      (hour >= 2 && hour < 5 ? 4 : hour >= 18 && hour < 23 ? 38 : 18 + 6 * Math.sin(slot / 9)) * 10,
    ) / 10
  );
});

/** The owner, who may do everything on the page. */
export const SAMPLE_OWNER: SessionUser = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'owner',
  displayName: 'Owner',
  role: 'owner',
  permissions: PERMISSIONS.map((permission) => ({
    key: permission.key,
    scope: '*',
    effect: 'allow',
  })),
  avatarUrl: null,
  locale: 'en',
  houseLocale: 'en',
  timezone: 'Europe/Rome',
  mustChangePassword: false,
} as unknown as SessionUser;

/** What the backup service says. */
export const SAMPLE_STATUS: BackupStatusView = {
  isEnabled: true,
  schedule: {
    mode: 'quietest',
    time: '03:15',
    timezone: 'Europe/Rome',
    nextRunAt: new Date('2026-09-28T01:15:00Z'),
  },
  quietTime: {
    state: 'ready',
    time: '03:15',
    quietFrom: '01:15',
    quietTo: '05:30',
    daysOfData: 21,
    daysNeeded: 3,
    profile: PROFILE,
    reason: null,
  },
  estimates: {
    configuration: 48_200_000,
    history: 1_310_000_000,
    packages: 0,
    containers: 2_400_000,
    basis: 'last-backup',
    measuredAt: new Date(),
  },
  lastBackup: {
    runId: '00000000-0000-4000-8000-00000000aa01',
    status: 'success',
    archiveBytes: 1_290_000_000,
    finishedAt: new Date(Date.now() - 20 * 3600_000),
    sections: ['configuration', 'history', 'packages'],
  },
  active: null,
  key: {
    keyId: '490abf8d7cc4e08fc12333d9937bc41a',
    source: 'file',
    createdAt: new Date('2026-09-01T00:00:00Z'),
    downloadedAt: null,
  },
  capabilities: { canMount: true, mountProblem: null, nfsProblem: null },
  problems: [],
  maintenance: {
    state: 'normal',
    runId: null,
    phase: null,
    percent: null,
    outcome: null,
    message: null,
    tokensInvalidBefore: null,
  },
  canRestore: true,
  maxUploadBytes: 68_719_476_736,
};

/** What every sample location's catalog and room default to. */
const NO_SPACE = {
  freeBytes: null,
  totalBytes: null,
  spaceCheckedAt: null,
  archiveCount: 0,
  archiveBytes: 0,
  keptBytes: 0,
  scannedAt: null,
} as const;

/** A gigabyte, for the room figures. */
const GB = 1_000_000_000;

/**
 * A moment some hours ago: when the samples were read.
 *
 * @param count - How many hours ago.
 * @returns The moment.
 */
const HOURS = (count: number): Date => new Date(Date.now() - count * 3600_000);

/**
 * The locations, as the boards draw them: the system one, a NAS share that works, a USB stick
 * with little room, an FTP server that does not answer.
 */
export const SAMPLE_LOCATIONS: BackupLocationView[] = [
  {
    ...NO_SPACE,
    id: '00000000-0000-4000-8000-0000000000b1',
    name: 'This machine',
    target: { kind: 'system' },
    isEnabled: true,
    retention: { mode: 'count', value: 3 },
    lastResult: 'success',
    lastError: null,
    lastSuccessAt: HOURS(20),
    freeBytes: 182 * GB,
    totalBytes: 256 * GB,
    spaceCheckedAt: HOURS(20),
    archiveCount: 3,
    archiveBytes: Math.round(3.9 * GB),
    scannedAt: HOURS(20),
    createdAt: new Date('2026-09-01T00:00:00Z'),
    updatedAt: new Date('2026-09-01T00:00:00Z'),
  },
  {
    ...NO_SPACE,
    id: '00000000-0000-4000-8000-0000000000b2',
    name: 'Synology',
    target: {
      kind: 'smb',
      host: '192.168.1.20',
      share: 'backups',
      path: 'nebulahome',
      username: 'nebula',
      hasPassword: true,
      domain: '',
      version: 'auto',
    },
    isEnabled: true,
    retention: { mode: 'days', value: 30 },
    lastResult: 'success',
    lastError: null,
    lastSuccessAt: HOURS(20),
    freeBytes: 1_210 * GB,
    totalBytes: 4_000 * GB,
    spaceCheckedAt: HOURS(20),
    archiveCount: 5,
    archiveBytes: Math.round(6.6 * GB),
    keptBytes: Math.round(1.3 * GB),
    scannedAt: HOURS(2),
    createdAt: new Date('2026-09-02T00:00:00Z'),
    updatedAt: new Date('2026-09-02T00:00:00Z'),
  },
  {
    ...NO_SPACE,
    id: '00000000-0000-4000-8000-0000000000b4',
    name: 'USB stick',
    target: { kind: 'local', path: '/mnt/usb/backups' },
    isEnabled: true,
    retention: { mode: 'count', value: 7 },
    lastResult: 'success',
    lastError: null,
    lastSuccessAt: HOURS(20),
    freeBytes: Math.round(2.4 * GB),
    totalBytes: 16 * GB,
    spaceCheckedAt: HOURS(20),
    archiveCount: 2,
    archiveBytes: Math.round(2.6 * GB),
    scannedAt: HOURS(20),
    createdAt: new Date('2026-09-04T00:00:00Z'),
    updatedAt: new Date('2026-09-04T00:00:00Z'),
  },
  {
    ...NO_SPACE,
    id: '00000000-0000-4000-8000-0000000000b3',
    name: 'Offsite FTP',
    target: {
      kind: 'ftp',
      host: 'ftp.example.org',
      port: null,
      security: 'explicit',
      allowSelfSigned: false,
      path: 'house',
      username: 'robin',
      hasPassword: true,
    },
    isEnabled: true,
    retention: { mode: 'count', value: 7 },
    lastResult: 'failure',
    lastError: 'The server cannot be reached. — connect ECONNREFUSED',
    lastSuccessAt: HOURS(72),
    archiveCount: 1,
    archiveBytes: Math.round(1.3 * GB),
    scannedAt: HOURS(72),
    createdAt: new Date('2026-09-03T00:00:00Z'),
    updatedAt: new Date('2026-09-03T00:00:00Z'),
  },
];

/**
 * One archive of a location, for the samples.
 *
 * @param locationId - Its location.
 * @param index - Which, newest first: it was made that many days ago.
 * @param change - What differs from a usual scheduled backup.
 * @returns The archive.
 */
function sampleArchive(
  locationId: string,
  index: number,
  change: Partial<BackupArchive> = {},
): BackupArchive {
  const madeAt = new Date(Date.now() - (index * 24 + 20) * 3600_000);

  return {
    locationId,
    name: `nebulahome-${madeAt.toISOString().slice(0, 10).replaceAll('-', '')}T031500Z-aa0${String(index)}0000.nhbk`,
    madeAt,
    bytes: 1_290_000_000,
    sections: ['configuration', 'history', 'containers'],
    keyId: 'ab'.repeat(16),
    platformVersion: '2026.12.0-alpha.8',
    restorable: 'ok',
    isKept: false,
    origin: { kind: 'backup', trigger: 'schedule', requestedBy: null },
    copies: [],
    ...change,
  };
}

/** Each location's backups, as the catalog lists them: every kind of row. */
export const SAMPLE_ARCHIVES: Readonly<Record<string, BackupArchive[]>> = {
  '00000000-0000-4000-8000-0000000000b1': [0, 1, 2].map((index) =>
    sampleArchive('00000000-0000-4000-8000-0000000000b1', index, {
      copies: [{ locationId: '00000000-0000-4000-8000-0000000000b2', locationName: 'Synology' }],
    }),
  ),
  '00000000-0000-4000-8000-0000000000b2': [
    sampleArchive('00000000-0000-4000-8000-0000000000b2', 0),
    sampleArchive('00000000-0000-4000-8000-0000000000b2', 1, {
      isKept: true,
      origin: {
        kind: 'upload',
        requestedBy: { id: '00000000-0000-4000-8000-000000000001', username: 'robin' },
      },
    }),
    sampleArchive('00000000-0000-4000-8000-0000000000b2', 4, {
      restorable: 'needs-key',
      keyId: 'cd'.repeat(16),
      origin: { kind: 'elsewhere' },
    }),
    sampleArchive('00000000-0000-4000-8000-0000000000b2', 9, {
      restorable: 'schema-mismatch',
      platformVersion: '2027.1.0',
      origin: { kind: 'elsewhere' },
    }),
    sampleArchive('00000000-0000-4000-8000-0000000000b2', 12, {
      restorable: 'timescale-mismatch',
      origin: { kind: 'elsewhere' },
    }),
    sampleArchive('00000000-0000-4000-8000-0000000000b2', 15, {
      restorable: 'unreadable',
      sections: ['configuration'],
      platformVersion: null,
      bytes: 4096,
      origin: { kind: 'elsewhere' },
    }),
  ],
  '00000000-0000-4000-8000-0000000000b4': [0, 1].map((index) =>
    sampleArchive('00000000-0000-4000-8000-0000000000b4', index),
  ),
  '00000000-0000-4000-8000-0000000000b3': [
    sampleArchive('00000000-0000-4000-8000-0000000000b3', 3),
  ],
};

/** The state while a backup runs, a third of the way through. */
export const SAMPLE_STATUS_RUNNING: BackupStatusView = {
  ...SAMPLE_STATUS,
  active: {
    runId: '00000000-0000-4000-8000-00000000aa09',
    kind: 'backup',
    phase: 'uploading',
    startedAt: new Date(Date.now() - 90_000),
    bytesDone: 430_000_000,
    bytesTotal: 1_290_000_000,
  },
};

/** The latest runs. */
export const SAMPLE_RUNS: BackupRunView[] = [
  {
    id: '00000000-0000-4000-8000-00000000aa01',
    kind: 'backup',
    trigger: 'schedule',
    status: 'partial',
    sections: ['configuration', 'history'],
    archiveName: 'nebulahome-20260926T011500Z-aa010000.nhbk',
    archiveBytes: 1_290_000_000,
    destinations: [
      {
        locationId: '00000000-0000-4000-8000-0000000000b2',
        name: 'Synology',
        kind: 'smb',
        status: 'success',
        error: null,
        bytes: 1_290_000_000,
        durationMs: 61_000,
        pruned: 1,
      },
      {
        locationId: '00000000-0000-4000-8000-0000000000b3',
        name: 'Offsite FTP',
        kind: 'ftp',
        status: 'failure',
        error: '530 Login authentication failed',
        bytes: null,
        durationMs: 900,
        pruned: 0,
      },
    ],
    error: null,
    startedAt: new Date(Date.now() - 20 * 3600_000 - 180_000),
    finishedAt: new Date(Date.now() - 20 * 3600_000),
    requestedBy: null,
  },
];

/**
 * A cache holding what the Backup page reads.
 *
 * @returns The cache.
 */
export function backupSampleCache(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchInterval: false } },
  });
  const settings: SettingsResponse = {
    items: [
      ['backup.enabled', true],
      ['backup.sections', { history: true, packages: false, containers: true }],
      ['backup.schedule', { mode: 'quietest', time: '03:00', timezone: 'Europe/Rome' }],
      ['backup.frequency', { mode: 'custom', days: ['monday', 'wednesday', 'friday'] }],
    ].map(([key, value]) => ({
      key: key as string,
      value: value as never,
      defaultValue: null,
      description: '',
      updatedAt: new Date(),
      updatedBy: null,
    })),
  };

  client.setQueryData(BACKUP_QUERY_KEYS.status, SAMPLE_STATUS);
  client.setQueryData(BACKUP_QUERY_KEYS.locations, SAMPLE_LOCATIONS);

  for (const [locationId, items] of Object.entries(SAMPLE_ARCHIVES)) {
    client.setQueryData(archivesOf(locationId), {
      items,
      scannedAt: new Date(Date.now() - 2 * 3600_000),
      problem: null,
      isDisconnected: false,
    });
  }

  client.setQueryData(BACKUP_QUERY_KEYS.runs, SAMPLE_RUNS);
  client.setQueryData(SETTINGS_QUERY_KEYS.server, settings);

  return client;
}
