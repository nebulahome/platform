/**
 * The hub's database role against what the hub reads: in development every service is the
 * superuser, so a table read without a grant fails only in a house.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { getTableName, isTable } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { schema } from '@nebulahome/db';

const sources = fileURLToPath(new URL('..', import.meta.url));
const migrations = fileURLToPath(new URL('../../../../packages/db/migrations', import.meta.url));

/**
 * The files of a folder, read.
 *
 * @param folder - Where.
 * @param isWanted - Which of them.
 * @returns Their text, joined.
 */
function textOf(folder: string, isWanted: (name: string) => boolean): string {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter(isWanted)
    .map((name) => readFileSync(`${folder}/${name}`, 'utf8'))
    .join('\n');
}

describe('the hub’s database role', () => {
  it('may read every registry table the hub names', () => {
    const code = textOf(sources, (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'));
    const granted = [
      ...textOf(migrations, (name) => name.endsWith('.sql')).matchAll(
        /^GRANT SELECT[^;]*?\sON\s([^;]*?)\sTO nebula_hub;/gm,
      ),
    ].flatMap(([, tables]) => (tables ?? '').split(',').map((table) => table.trim()));
    const named = new Set([
      ...[...code.matchAll(/schema\.registry\.(\w+)/g)].map(([, name]) => name ?? ''),
      ...[...code.matchAll(/const \{([^}]*)\} = schema\.registry;/g)].flatMap(([, names]) =>
        (names ?? '').split(',').map((name) => name.trim()),
      ),
    ]);
    const tables = Object.entries(schema.registry).flatMap(([name, table]) =>
      named.has(name) && isTable(table) ? [`registry.${getTableName(table)}`] : [],
    );

    expect(tables).toContain('registry.entities');
    expect(tables.filter((table) => !granted.includes(table))).toEqual([]);
  });
});
