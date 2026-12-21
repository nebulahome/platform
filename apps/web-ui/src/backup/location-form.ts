/**
 * A backup location's form, as Add location and Edit location fill it: every kind's fields in one
 * object, and the target the chosen kind's describe.
 */
import {
  canReusePassword,
  type FTP_SECURITY_MODES,
  type NFS_VERSIONS,
  type SMB_VERSIONS,
  type USER_BACKUP_LOCATION_KINDS,
  type BackupLocationView,
  type BackupTargetInput,
} from '@nebulahome/contracts';

import { kindName } from '@/routes/settings/backup-text';

/** The kinds the owner adds. */
export type UserKind = (typeof USER_BACKUP_LOCATION_KINDS)[number];

/** Everything the form holds, for every kind: only the chosen kind's fields are sent. */
export type LocationForm = {
  name: string;
  kind: UserKind;
  path: string;
  host: string;
  share: string;
  exportPath: string;
  username: string;
  password: string;
  domain: string;
  smbVersion: (typeof SMB_VERSIONS)[number];
  nfsVersion: (typeof NFS_VERSIONS)[number];
  port: string;
  security: (typeof FTP_SECURITY_MODES)[number];
  allowSelfSigned: boolean;
  retentionMode: 'count' | 'days';
  retentionValue: number;
  isEnabled: boolean;
};

/**
 * The form for a location, or for a new one of a kind.
 *
 * @param location - The location, when there is one.
 * @param kind - A new one's kind.
 * @returns The form.
 */
export function formOf(
  location: BackupLocationView | null,
  kind: UserKind = 'local',
): LocationForm {
  const target = location?.target;
  const blank: LocationForm = {
    name: location?.name ?? '',
    kind,
    path: '',
    host: '',
    share: '',
    exportPath: '',
    username: '',
    password: '',
    domain: '',
    smbVersion: 'auto',
    nfsVersion: 'auto',
    port: '',
    security: 'explicit',
    allowSelfSigned: false,
    retentionMode: location?.retention.mode ?? 'count',
    retentionValue: location?.retention.value ?? 7,
    isEnabled: location?.isEnabled ?? true,
  };

  if (target === undefined || target.kind === 'system') {
    return blank;
  }

  switch (target.kind) {
    case 'local':
      return { ...blank, kind: 'local', path: target.path };
    case 'smb':
      return {
        ...blank,
        kind: 'smb',
        host: target.host,
        share: target.share,
        path: target.path,
        username: target.username,
        domain: target.domain,
        smbVersion: target.version,
      };
    case 'ftp':
      return {
        ...blank,
        kind: 'ftp',
        host: target.host,
        port: target.port === null ? '' : String(target.port),
        security: target.security,
        allowSelfSigned: target.allowSelfSigned,
        path: target.path,
        username: target.username,
      };
    case 'nfs':
      return {
        ...blank,
        kind: 'nfs',
        host: target.host,
        exportPath: target.export,
        path: target.path,
        nfsVersion: target.version,
      };
  }
}

/**
 * The target the form describes. A password left empty is left out: a saved one is kept, while
 * the server and the user are the saved ones.
 *
 * @param form - The form.
 * @returns The target.
 */
export function targetOf(form: LocationForm): BackupTargetInput {
  const password = form.password === '' ? {} : { password: form.password };

  switch (form.kind) {
    case 'local':
      return { kind: 'local', path: form.path.trim() };
    case 'smb':
      return {
        kind: 'smb',
        host: form.host.trim(),
        share: form.share.trim(),
        path: form.path.trim(),
        username: form.username.trim(),
        domain: form.domain.trim(),
        version: form.smbVersion,
        ...password,
      };
    case 'ftp':
      return {
        kind: 'ftp',
        host: form.host.trim(),
        port: form.port.trim() === '' ? null : Number(form.port),
        security: form.security,
        allowSelfSigned: form.allowSelfSigned,
        path: form.path.trim(),
        username: form.username.trim(),
        ...password,
      };
    case 'nfs':
      return {
        kind: 'nfs',
        host: form.host.trim(),
        export: form.exportPath.trim(),
        path: form.path.trim(),
        version: form.nfsVersion,
      };
  }
}

/**
 * Whether the connection fields say enough to be checked.
 *
 * @param form - The form.
 * @returns True when they do.
 */
export function isConnectionComplete(form: LocationForm): boolean {
  switch (form.kind) {
    case 'local':
      return form.path.trim().startsWith('/');
    case 'smb':
      return form.host.trim() !== '' && form.share.trim() !== '';
    case 'ftp':
      return form.host.trim() !== '';
    case 'nfs':
      return form.host.trim() !== '' && form.exportPath.trim().startsWith('/');
  }
}

/**
 * Whether the saved password still stands for an empty field: there is one, and the server, the
 * user and the domain are the saved ones (D3). Otherwise it must be typed again.
 *
 * @param form - The form.
 * @param location - The saved location; null for a new one.
 * @returns True when it does.
 */
export function isSavedPasswordKept(
  form: LocationForm,
  location: BackupLocationView | null,
): boolean {
  const saved = location?.target;

  return (
    saved !== undefined &&
    (saved.kind === 'smb' || saved.kind === 'ftp') &&
    saved.hasPassword &&
    saved.kind === form.kind &&
    canReusePassword(saved, targetOf(form))
  );
}

/**
 * The name a new location is offered: its kind and server, or its folder's last part.
 *
 * @param form - The form.
 * @returns The name.
 */
export function defaultName(form: LocationForm): string {
  if (form.kind === 'local') {
    return form.path.split('/').filter(Boolean).at(-1) ?? kindName('local');
  }

  return `${kindName(form.kind)} ${form.host.trim()}`.trim();
}
