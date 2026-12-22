/**
 * What this service does with the database, against what its role may do: a grant a migration
 * forgot fails here, not in a house.
 */
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

import { missingPrivileges } from '@nebulahome/db/testing';

it('is granted everything it does with the database, but what a restore does', () => {
  const sources = fileURLToPath(new URL('.', import.meta.url));

  // A restore works on the whole database, signed in as its superuser (services/restore-job.ts).
  expect(missingPrivileges(sources, 'nebula_backup')).toEqual([
    'DELETE system.backup_locations',
    'DELETE system.backup_runs',
    'SELECT auth.users',
    'SELECT system.audit_log',
    'UPDATE auth.sessions',
    'UPDATE system.settings',
  ]);
});
