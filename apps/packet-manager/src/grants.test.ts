/**
 * What this service does with the database, against what its role may do: a grant a migration
 * forgot fails here, not in a house.
 */
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

import { missingPrivileges } from '@nebulahome/db/testing';

it('is granted everything it does with the database', () => {
  const sources = fileURLToPath(new URL('.', import.meta.url));

  expect(missingPrivileges(sources, 'nebula_packet_manager')).toEqual([]);
});
