/**
 * Integration test for migration `0033_alias_values.sql` against an isolated temporary PostgreSQL
 * database (never touches the owner's `nebula` database): what the aliases of a house become.
 */
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applyMigrations, readMigrations } from './migrate.js';

const ADMIN_URL = 'postgres://nebula:nebula@localhost:5432/postgres';
const TEST_DB_NAME = `nebula_m0033_${randomUUID().slice(0, 8)}`;
const TEST_DB_URL = `postgres://nebula:nebula@localhost:5432/${TEST_DB_NAME}`;
const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

let adminSql: ReturnType<typeof postgres> | undefined;
let tempDir: string | undefined;
let testSql: ReturnType<typeof postgres> | undefined;

/** An action of an alias as 0032 left it, or as 0033 makes it. */
type Action = {
  readonly id: string;
  readonly when: Readonly<Record<string, unknown>>;
  readonly then: readonly unknown[];
  readonly isEnabled?: boolean;
};

/** The parts of an alias. */
type Parts = Readonly<
  Record<string, { readonly from: string; readonly actions?: readonly Action[]; value?: unknown }>
>;

/**
 * An action on a command.
 *
 * @param command - The command.
 * @param then - Its steps.
 * @param match - The number it asks for.
 * @returns The action.
 */
const on = (command: string, then: readonly unknown[] = [], match?: object): Action => ({
  id: command,
  when: { kind: 'command', command, ...(match === undefined ? {} : { match }) },
  then,
});

/**
 * A step that sets something by a formula.
 *
 * @param formulas - The formulas, by field.
 * @returns The step.
 */
const sets = (formulas: Readonly<Record<string, string>>): object => ({
  type: 'command',
  commands: [
    {
      capability: 'level',
      params: Object.fromEntries(
        Object.entries(formulas).map(([field, formula]) => [field, { formula }]),
      ),
    },
  ],
});

/** The aliases of the house, by key, before. */
const BEFORE: Readonly<Record<string, Parts>> = {
  stored: {
    on: { from: 'stored', value: false },
    effect: { from: 'stored', value: null },
    brightness: { from: 'stored' },
  },
  light: {
    on: { from: 'entity', actions: [on('turn_on')] },
    brightness: {
      from: 'stored',
      value: 40,
      actions: [
        on('set_level', [
          { type: 'parallel', branches: [[sets({ level: 'min(100,\ncommand.level * 0.6)' })]] },
          { type: 'http_request', url: 'https://command.example.com/hook', body: 'command.level' },
        ]),
      ],
    },
    color: {
      from: 'entities',
      actions: [
        on('set_color', [sets({ hue: 'command.hue + 10', saturation: 'command.saturation' })]),
      ],
    },
  },
  shutter: {
    // The same command moves both, and only one has an action: the other sent it on.
    position: { from: 'entity', actions: [on('open'), on('set_position')] },
    motion: { from: 'entity', actions: [on('open'), on('stop')] },
  },
  range: {
    target_temperature_low: {
      from: 'entity',
      actions: [
        on('set_target_range', [sets({ low: 'command.low', high: 'command.high' })], {
          field: 'high',
          operator: 'gt',
          value: 20,
        }),
      ],
    },
    target_temperature_high: { from: 'stored', value: 24 },
  },
  camera: {
    stream_available: {
      from: 'entity',
      actions: [
        on('record', [sets({ durationSeconds: 'command.durationSeconds' })], {
          field: 'durationSeconds',
          operator: 'gt',
          value: 5,
        }),
      ],
    },
  },
  blind: {
    motion: {
      from: 'entity',
      actions: [on('set_position', [sets({ position: 'command.position' })])],
    },
  },
  lock: { lock_state: { from: 'entity', actions: [on('lock', [sets({ code: 'command.code' })])] } },
};

/** The aliases, after. */
const after = new Map<string, { readonly parts: Parts; readonly values: unknown }>();

beforeAll(async () => {
  adminSql = postgres(ADMIN_URL, { max: 1, connect_timeout: 10 });
  await adminSql.unsafe(`CREATE DATABASE ${TEST_DB_NAME}`);
  tempDir = mkdtempSync(path.join(tmpdir(), 'nebula-m0033-'));

  for (const file of await readMigrations(MIGRATIONS_DIR)) {
    if (file.name < '0033') {
      copyFileSync(path.join(MIGRATIONS_DIR, file.name), path.join(tempDir, file.name));
    }
  }

  testSql = postgres(TEST_DB_URL, { max: 1, connect_timeout: 10 });
  await applyMigrations(testSql, tempDir);

  for (const [key, parts] of Object.entries(BEFORE)) {
    const entityId = randomUUID();

    await testSql`
      INSERT INTO registry.entities (id, entity_id, source, name, is_enabled, is_hidden)
      VALUES (${entityId}, ${`alias.${key}`}, 'derived', ${key}, true, false)
    `;

    await testSql`
      INSERT INTO registry.aliases (id, entity_id, behaves_as, parts)
      VALUES (${randomUUID()}, ${entityId}, 'light', ${testSql.json(parts as never)})
    `;
  }

  await applyMigrations(testSql, MIGRATIONS_DIR);

  const rows = await testSql<{ name: string; parts: Parts; stored_values: unknown }[]>`
    SELECT e.name, a.parts, a.stored_values
      FROM registry.aliases a JOIN registry.entities e ON e.id = a.entity_id
  `;

  for (const row of rows) {
    after.set(row.name, { parts: row.parts, values: row.stored_values });
  }
}, 60_000);

afterAll(async () => {
  await testSql?.end();
  await adminSql?.unsafe(`DROP DATABASE IF EXISTS ${TEST_DB_NAME} WITH (FORCE)`);
  await adminSql?.end();

  if (tempDir !== undefined) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

/**
 * The actions of a part, after.
 *
 * @param alias - The alias.
 * @param part - The part.
 * @returns The actions.
 */
const actionsOf = (alias: string, part: string): readonly Action[] =>
  after.get(alias)?.parts[part]?.actions ?? [];

describe('0033_alias_values.sql', () => {
  it('moves what the stored parts hold, a none among them, and leaves the setup without', () => {
    expect(after.get('stored')).toEqual({
      parts: { on: { from: 'stored' }, effect: { from: 'stored' }, brightness: { from: 'stored' } },
      values: { on: false, effect: null },
    });
    expect(after.get('light')?.values).toEqual({ brightness: 40 });
  });

  it('keeps a command from the devices where its action did, and nowhere else', () => {
    const kept = (alias: string, part: string) =>
      actionsOf(alias, part).map((action) => [action.when['command'], action.when['isInstead']]);

    expect(kept('light', 'on')).toEqual([['turn_on', true]]);
    // Kept by the alias itself: there is no device to keep it from.
    expect(kept('light', 'brightness')).toEqual([['set_level', false]]);
    // Both parts have an action on open; only the position has one on set_position.
    expect(kept('shutter', 'position')).toEqual([
      ['open', true],
      ['set_position', false],
    ]);
    expect(kept('shutter', 'motion')).toEqual([
      ['open', true],
      ['stop', true],
    ]);
  });

  it('rewrites the formulas, on several lines too, and no other text', () => {
    expect(actionsOf('light', 'brightness')[0]?.then).toEqual([
      { type: 'parallel', branches: [[sets({ level: 'min(100,\nvalue * 0.6)' })]] },
      { type: 'http_request', url: 'https://command.example.com/hook', body: 'command.level' },
    ]);
    expect(actionsOf('light', 'color')[0]?.then).toEqual([
      sets({ hue: 'value.hue + 10', saturation: 'value.saturation' }),
    ]);
  });

  it('never takes what is not the part’s own for its value', () => {
    const [range] = actionsOf('range', 'target_temperature_low');

    expect(range?.then).toEqual([sets({ low: 'value', high: 'command.high' })]);
    expect(range?.when['match']).toEqual({ operator: 'gt', value: 20 });
    expect(range?.isEnabled).toBe(false);
    expect(actionsOf('lock', 'lock_state')[0]?.then).toEqual([sets({ code: 'command.code' })]);
    expect(actionsOf('blind', 'motion')[0]?.then).toEqual([sets({ position: 'command.position' })]);
    expect(actionsOf('camera', 'stream_available')[0]).toMatchObject({
      isEnabled: false,
      then: [sets({ durationSeconds: 'command.durationSeconds' })],
    });
  });
});
