/**
 * What a service does with the database, against what its role may do.
 *
 * Published from `@nebulahome/db/testing` rather than from the package root, so that nothing a
 * service ships imports it. It reads the code and the migrations as text, so it runs with the unit
 * tests, where there is no database: a query it cannot follow - a table handed over in a variable -
 * is left to the integration tests, which work as the service's role too.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { getTableName, getViewName, isTable, isView } from 'drizzle-orm';

import type { DatabaseRole } from './client.js';
import * as schema from './schema/index.js';

const MIGRATIONS = fileURLToPath(new URL('../migrations', import.meta.url));

/** The schemas, as SQL and the Drizzle schema both call them. */
const SCHEMAS = 'auth|registry|history|system';

/** The operations as Drizzle and SQL write them; what else names a table reads it. */
const WRITES = [
  { privilege: 'INSERT', method: 'insert', statement: 'INSERT\\s+INTO' },
  { privilege: 'UPDATE', method: 'update', statement: 'UPDATE' },
  { privilege: 'DELETE', method: 'delete', statement: 'DELETE\\s+FROM' },
] as const;

/**
 * Reads the files of a folder, in the order of their names.
 *
 * @param folder - Where.
 * @param isWanted - Which of them.
 * @returns Their text, joined.
 */
function textOf(folder: string, isWanted: (name: string) => boolean): string {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter(isWanted)
    .sort()
    .map((name) => readFileSync(`${folder}/${name}`, 'utf8'))
    .join('\n');
}

/**
 * Reads what a role is granted, following the migrations in order.
 *
 * @param role - Whose.
 * @returns Every table there is, by its full name, with the role's privileges on it. One granted on
 *   some columns counts: which columns, only the database can say.
 */
function privilegesOf(role: DatabaseRole): ReadonlyMap<string, ReadonlySet<string>> {
  const tables = new Map<string, Set<string>>();
  const sql = textOf(MIGRATIONS, (name) => name.endsWith('.sql'))
    .replaceAll(/--.*$/gm, '')
    .replaceAll(/ALTER DEFAULT PRIVILEGES[^;]*;/g, '');
  const statements = sql.matchAll(
    /\b(CREATE|DROP)\s+(?:TABLE|VIEW|MATERIALIZED VIEW)\s+(?:IF (?:NOT )?EXISTS\s+)?([\w.]+)|\bGRANT\s([^;]*?)\sON\s([^;]*?)\sTO\s([^;]*);/g,
  );

  for (const [, change, table = '', privileges = '', objects = '', roles = ''] of statements) {
    if (change === 'CREATE') {
      tables.set(table, new Set());
    } else if (change === 'DROP') {
      tables.delete(table);
    } else if (roles.split(',').some((each) => each.trim() === role)) {
      const whole = /ALL TABLES IN SCHEMA (\w+)/.exec(objects)?.[1];
      const granted = objects.split(',').map((each) => each.trim());

      for (const [name, held] of tables) {
        if (whole === undefined ? granted.includes(name) : name.startsWith(`${whole}.`)) {
          for (const privilege of privileges.replaceAll(/\([^)]*\)/g, '').split(',')) {
            held.add(privilege.trim());
          }
        }
      }
    }
  }

  return tables;
}

/**
 * Names the tables as code does, by the full name SQL has for them.
 *
 * @returns `registry.infraredButtons` to `registry.infrared_buttons`, for every table and view.
 */
function namesInCode(): ReadonlyMap<string, string> {
  return new Map(
    [schema.auth, schema.registry, schema.history, schema.system].flatMap((tables, place) => {
      const namespace = SCHEMAS.split('|')[place] ?? '';

      return Object.entries(tables).flatMap(([name, table]: [string, unknown]) => {
        const sqlName = isTable(table)
          ? getTableName(table)
          : isView(table)
            ? getViewName(table)
            : undefined;

        return sqlName === undefined
          ? []
          : [[`${namespace}.${name}`, `${namespace}.${sqlName}`] as const];
      });
    }),
  );
}

/**
 * Finds what a service's code does that its role is not granted.
 *
 * @param sources - The service's `src` folder.
 * @param role - The role it works as.
 * @returns Each missing privilege, `UPDATE system.packages`, in alphabetical order.
 */
export function missingPrivileges(sources: string, role: DatabaseRole): string[] {
  const granted = privilegesOf(role);
  const inCode = namesInCode();
  const needed = new Set<string>();

  /**
   * Notes that the code names a table.
   *
   * @param table - Its full name; one the migrations do not make is something else's.
   * @param privilege - What it does with it.
   */
  const need = (table: string | undefined, privilege: string): void => {
    if (table !== undefined && granted.get(table)?.has(privilege) === false) {
      needed.add(`${privilege} ${table}`);
    }
  };

  for (const file of readdirSync(sources, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) {
      continue;
    }

    const code = readFileSync(`${sources}/${file}`, 'utf8')
      .replaceAll(/\/\*[\s\S]*?\*\//g, '')
      .replaceAll(/^\s*\/\/.*$/gm, '');
    // `const { icons } = schema.registry` or `const rules = schema.system.firewallRules`, and from
    // there on the short name alone.
    const short = new Map([
      ...[...code.matchAll(/const \{([^}]*)\} = schema\.(\w+);/g)].flatMap(
        ([, names = '', namespace = '']) =>
          names.split(',').map((name) => [name.trim(), `${namespace}.${name.trim()}`] as const),
      ),
      ...[...code.matchAll(/const (\w+) = schema\.(\w+\.\w+);/g)].map(
        ([, name = '', table = '']) => [name, table] as const,
      ),
    ]);
    // What is written is taken out as it is found: a table only ever inserted into is not read.
    let reads = code;

    for (const { privilege, method, statement } of WRITES) {
      reads = reads
        .replaceAll(
          new RegExp(`\\.${method}\\(\\s*(?:schema\\.(\\w+\\.\\w+)|(\\w+))`, 'g'),
          (unused, long: string | undefined, name: string | undefined) => {
            need(inCode.get(long ?? short.get(name ?? '') ?? ''), privilege);

            return '';
          },
        )
        .replaceAll(
          new RegExp(`\\b${statement}\\s+(\\w+\\.\\w+)`, 'g'),
          (unused, table: string) => {
            need(table, privilege);

            return '';
          },
        );
    }

    for (const table of short.values()) {
      need(inCode.get(table), 'SELECT');
    }

    for (const [, inDrizzle, table = ''] of reads.matchAll(
      new RegExp(`\\b(schema\\.)?((?:${SCHEMAS})\\.\\w+)`, 'g'),
    )) {
      need(inDrizzle === undefined ? table : inCode.get(table), 'SELECT');
    }
  }

  return [...needed].sort();
}
