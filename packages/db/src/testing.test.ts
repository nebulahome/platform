/** The check of a service's code against its role, on code made for it. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { missingPrivileges } from './testing.js';

let sources = '';

beforeEach(() => {
  sources = mkdtempSync(path.join(tmpdir(), 'nebula-grants-'));
});

afterEach(() => {
  rmSync(sources, { recursive: true, force: true });
});

/**
 * Checks one file of code.
 *
 * @param code - What is in it.
 * @returns What `logger`, which only writes the log lines and reads the settings, is not granted.
 */
function missingIn(code: string): string[] {
  writeFileSync(path.join(sources, 'store.ts'), code);

  return missingPrivileges(sources, 'nebula_logger');
}

describe('missingPrivileges', () => {
  it('finds what Drizzle reads and writes, however the table is named', () => {
    expect(
      missingIn(`
        const { users } = schema.auth;
        await db.select().from(schema.registry.infraredButtons);
        await db.update(schema.system.settings).set({ value });
        await db.delete(users);
        const rules = schema.system.firewallRules;
        await db.insert(rules).values(rule);
      `),
    ).toEqual([
      'DELETE auth.users',
      'INSERT system.firewall_rules',
      'SELECT auth.users',
      'SELECT registry.infrared_buttons',
      'SELECT system.firewall_rules',
      'UPDATE system.settings',
    ]);
  });

  it('finds what plain SQL reads and writes', () => {
    expect(
      missingIn(
        'sql`WITH gone AS (DELETE FROM history.logs) SELECT name FROM registry.serial_ports`',
      ),
    ).toEqual(['DELETE history.logs', 'SELECT registry.serial_ports']);
  });

  it('asks no read of a table only ever inserted into', () => {
    writeFileSync(
      path.join(sources, 'store.ts'),
      'await db.insert(schema.system.auditLog).values(entry);',
    );

    expect(missingPrivileges(sources, 'nebula_backup')).toEqual([]);
  });

  it('takes a comment for no code, and a name like a table’s for no table', () => {
    expect(
      missingIn('// reads auth.users\n/* registry.areas */ const field = system.colour;'),
    ).toEqual([]);
  });
});
