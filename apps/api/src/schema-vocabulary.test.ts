/**
 * Every fixed vocabulary this service writes into a constrained column.
 *
 * Written after two of them turned out to be wrong in production and in different ways. An
 * `actor_type` the audit table does not allow was swallowed, because a failed audit write is
 * logged rather than thrown - it emitted one error line per sign-in and broke nothing visible. A
 * `revoked_reason` the sessions table does not allow was not swallowed, and surfaced as a 500 on
 * signing out, which had otherwise worked.
 *
 * Both are the same mistake: a set of strings invented in TypeScript that the database has its
 * own opinion about. The cases below read the migration and compare, so the next one fails here
 * instead of at three in the afternoon.
 */
import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  AREA_KINDS,
  AUTOMATION_RUN_RESULTS,
  BACKUP_LOCATION_KINDS,
  BACKUP_LOCATION_RESULTS,
  BACKUP_RETENTION_MODES,
  BACKUP_RUN_KINDS,
  BACKUP_RUN_STATUSES,
  BACKUP_RUN_TRIGGERS,
  BACKUP_SECTIONS,
  INTEGRATION_STATES,
  SCENE_RUN_RESULTS,
  SETTINGS,
  WEBHOOK_CALL_OUTCOMES,
} from '@nebulahome/contracts';

import { SESSION_REVOKED_REASONS } from './auth/repository.js';
import { ACTOR_TYPES, AUDIT_RESULTS } from './services/audit.js';

/** Every migration in order, stripped of SQL line comments so rollback docs do not shadow live SQL. */
const MIGRATIONS_DIR = new URL('../../../packages/db/migrations/', import.meta.url);
const ALL_MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) =>
    readFileSync(new URL(name, MIGRATIONS_DIR), 'utf8')
      .split(/\r?\n/u)
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n'),
  )
  .join('\n');

/**
 * Reads the values the latest definition of a CHECK constraint allows across all migrations.
 *
 * @param constraint - The constraint's name.
 * @returns The literals it lists.
 */
function allowedValues(constraint: string): string[] {
  const matches = [
    ...ALL_MIGRATIONS.matchAll(
      new RegExp(`CONSTRAINT ${constraint}\\s+CHECK \\([^)]*IN \\(([^)]*)\\)`, 'g'),
    ),
  ];
  const clause = matches.at(-1);

  return [...(clause?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((match) => match[1] ?? '');
}

describe('the vocabularies the database constrains', () => {
  it('lets a backup run record every part a backup takes', () => {
    // The last definition wins: 0004 widened the one 0001 made, after alpha.13 refused backups.
    const arrays = [
      ...ALL_MIGRATIONS.matchAll(
        /CONSTRAINT backup_runs_sections\s+CHECK \(sections <@ ARRAY\[([^\]]*)\]/g,
      ),
    ];
    const allowed = [...(arrays.at(-1)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map(
      (match) => match[1] ?? '',
    );

    expect(allowed.sort()).toEqual([...BACKUP_SECTIONS].sort());
  });

  it.each([
    ['audit_log_actor_type', ACTOR_TYPES],
    ['audit_log_result', AUDIT_RESULTS],
    ['sessions_revoked_reason', SESSION_REVOKED_REASONS],
    ['integrations_state', INTEGRATION_STATES],
    ['areas_kind', AREA_KINDS],
    ['backup_locations_kind', BACKUP_LOCATION_KINDS],
    ['backup_locations_retention_mode', BACKUP_RETENTION_MODES],
    ['backup_locations_last_result', BACKUP_LOCATION_RESULTS],
    ['backup_runs_kind', BACKUP_RUN_KINDS],
    ['backup_runs_trigger', BACKUP_RUN_TRIGGERS],
    ['backup_runs_status', BACKUP_RUN_STATUSES],
    ['automation_runs_result', AUTOMATION_RUN_RESULTS],
    ['scene_runs_result', SCENE_RUN_RESULTS],
    ['webhook_calls_outcome', WEBHOOK_CALL_OUTCOMES],
  ])('matches %s exactly', (constraint, values) => {
    expect([...values].sort()).toEqual(allowedValues(constraint).sort());
  });

  it('reads real constraints, so an empty match cannot pass silently', () => {
    for (const constraint of [
      'audit_log_actor_type',
      'audit_log_result',
      'sessions_revoked_reason',
      'integrations_state',
      'areas_kind',
    ]) {
      expect(allowedValues(constraint).length).toBeGreaterThan(0);
    }
  });
});

/**
 * Reads the rows the migrations seed into `system.settings`: what each inserts, less what a later
 * one deletes (0006 split two settings into one per component), as a later one leaves it (0030 moved
 * the level lines are saved from).
 *
 * @returns Each seeded key with the value it is seeded with.
 */
function seededSettings(): { key: string; value: unknown }[] {
  const deleted = new Set(
    [
      ...ALL_MIGRATIONS.matchAll(/^DELETE FROM system\.settings WHERE key IN \(([^)]*)\);/gm),
    ].flatMap((match) => [...(match[1] ?? '').matchAll(/'([^']+)'/g)].map((key) => key[1] ?? '')),
  );

  const moved = new Map(
    [
      ...ALL_MIGRATIONS.matchAll(
        /^UPDATE system\.settings SET value = '(.*?)'::jsonb\s+WHERE key = '([^']+)' AND value = /gm,
      ),
    ].map((match) => [match[2] ?? '', JSON.parse(match[1] ?? 'null') as unknown]),
  );

  return [
    ...ALL_MIGRATIONS.matchAll(
      /INSERT INTO system\.settings \(key, value, schema_ref\) VALUES([\s\S]*?);/g,
    ),
  ]
    .flatMap((block) => [...(block[1] ?? '').matchAll(/\('([a-z0-9_.]+)',\s*'(.*?)'::jsonb/g)])
    .map((match) => ({
      key: match[1] ?? '',
      value: moved.has(match[1] ?? '')
        ? moved.get(match[1] ?? '')
        : (JSON.parse(match[2] ?? 'null') as unknown),
    }))
    .filter((row) => !deleted.has(row.key));
}

describe('the settings catalogue and the migrations that seed it', () => {
  it('seeds exactly the keys the code knows about', () => {
    expect(
      seededSettings()
        .map((row) => row.key)
        .sort(),
    ).toEqual(SETTINGS.map((definition) => definition.key).sort());
  });

  it('seeds each one with the default the code declares', () => {
    const seeded = new Map(seededSettings().map((row) => [row.key, row.value]));

    for (const definition of SETTINGS) {
      expect(seeded.get(definition.key), definition.key).toEqual(definition.defaultValue);
    }
  });

  it('reads real rows, so an empty match cannot pass silently', () => {
    expect(seededSettings().length).toBeGreaterThan(0);
  });
});
