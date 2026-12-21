/**
 * What a backup's row says about it: what it holds, where it came from, which other locations
 * keep a copy, and why it cannot be restored when it cannot.
 */
import type { BackupArchive } from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { triggerName } from '@/routes/settings/backup-text';

/**
 * What a backup holds, in a few words.
 *
 * @param sections - Its parts; configuration is always one.
 * @returns "Everything", "Configuration only", "No history", "Configuration and packages"…
 */
export function contentsText(sections: BackupArchive['sections']): string {
  const has = new Set(sections);
  const missing = (['history', 'packages', 'containers'] as const).filter(
    (section) => !has.has(section),
  );

  if (missing.length === 0) {
    return translate('backup.archives.everything', 'Everything');
  }

  if (missing.length === 3) {
    return translate('backup.archives.configurationOnly', 'Configuration only');
  }

  if (missing.length === 1) {
    return {
      history: translate('backup.archives.noHistory', 'No history'),
      packages: translate('backup.archives.noPackages', 'No packages'),
      containers: translate('backup.archives.noContainers', 'No containers'),
    }[missing[0] ?? 'history'];
  }

  return has.has('history')
    ? translate('backup.steps.withHistory', 'Configuration and history')
    : has.has('packages')
      ? translate('backup.steps.withPackages', 'Configuration and packages')
      : translate('backup.steps.withContainers', 'Configuration and containers');
}

/**
 * Where a backup came from: what started it and who, an upload, or another machine.
 *
 * @param origin - Its origin.
 * @returns The words.
 */
export function originText(origin: BackupArchive['origin']): string {
  switch (origin.kind) {
    case 'backup':
      return origin.requestedBy === null
        ? triggerName(origin.trigger)
        : `${triggerName(origin.trigger)} ${translate('backup.by', 'by {{name}}', {
            name: origin.requestedBy.username,
          })}`;
    case 'upload':
      return origin.requestedBy === null
        ? translate('backup.archives.uploaded', 'Uploaded')
        : translate('backup.archives.uploadedBy', 'Uploaded by {{name}}', {
            name: origin.requestedBy.username,
          });
    case 'elsewhere':
      return translate('backup.archives.elsewhere', 'Made elsewhere');
  }
}

/**
 * The other locations that keep a copy, in a few words.
 *
 * @param copies - Them.
 * @returns "also on NAS", "also on 2 others", or null without copies.
 */
export function copiesText(copies: BackupArchive['copies']): string | null {
  const [first] = copies;

  if (first === undefined) {
    return null;
  }

  return copies.length === 1
    ? translate('backup.archives.alsoOn', 'also on {{name}}', { name: first.locationName })
    : translate('backup.archives.alsoOnMany', {
        count: copies.length,
        defaultValue_one: 'also on {{count}} other',
        defaultValue_other: 'also on {{count}} others',
      });
}

/**
 * The second line of a backup's row: why it cannot be restored when it cannot, else where it came
 * from and its copies.
 *
 * @param archive - The backup.
 * @returns The line.
 */
export function archiveLine(archive: BackupArchive): string {
  switch (archive.restorable) {
    case 'needs-key':
      return translate(
        'backup.archives.keyNote',
        'Restoring it needs the key file it was made with',
      );
    case 'schema-mismatch':
      return archive.platformVersion === null
        ? translate(
            'backup.archives.versionNoteUnknown',
            'Made by another version; this Nebula cannot restore it',
          )
        : translate(
            'backup.archives.versionNote',
            'Made by {{version}}; this Nebula cannot restore it',
            { version: archive.platformVersion },
          );
    case 'timescale-mismatch':
      return translate(
        'backup.archives.databaseNote',
        'Made with a TimescaleDB this server cannot install',
      );
    case 'unreadable':
      return translate('backup.archives.unreadableNote', 'Damaged, or not a backup');
    case 'ok':
      return [originText(archive.origin), copiesText(archive.copies)]
        .filter((part) => part !== null)
        .join(' · ');
  }
}
