/**
 * Integration test for migration `0026_targets.sql` and `readTargetHouseRows` against an isolated
 * temporary PostgreSQL database (never touches the owner's `nebula` database).
 */
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from './client.js';
import { applyMigrations, readMigrations } from './migrate.js';
import { readTargetHouseRows } from './target-house-rows.js';

const ADMIN_URL = 'postgres://nebula:nebula@localhost:5432/postgres';
const TEST_DB_NAME = `nebula_m0026_${randomUUID().slice(0, 8)}`;
const TEST_DB_URL = `postgres://nebula:nebula@localhost:5432/${TEST_DB_NAME}`;
const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

let adminSql: ReturnType<typeof postgres> | undefined;
let tempDir: string | undefined;
let testSql: ReturnType<typeof postgres> | undefined;
let dbHandle: ReturnType<typeof createDatabase> | undefined;

/** The scenes as 0026 left them: 0031 deletes every scene. */
let scenesAfter0026: readonly { key: string; on_failure: string }[] = [];

beforeAll(async () => {
  adminSql = postgres(ADMIN_URL, { max: 1, connect_timeout: 10 });
  await adminSql.unsafe(`CREATE DATABASE ${TEST_DB_NAME}`);

  tempDir = mkdtempSync(path.join(tmpdir(), 'nebula-m0026-'));
  const allMigrations = await readMigrations(MIGRATIONS_DIR);

  for (const file of allMigrations) {
    if (file.name < '0026_targets.sql') {
      copyFileSync(path.join(MIGRATIONS_DIR, file.name), path.join(tempDir, file.name));
    }
  }

  testSql = postgres(TEST_DB_URL, { max: 1, connect_timeout: 10 });
  await applyMigrations(testSql, tempDir);

  // Seed a house area, a floor, a room, a tag, a device, and entities (one alias).
  const houseId = randomUUID();
  const floorId = randomUUID();
  const kitchenId = randomUUID();
  const exteriorTagId = randomUUID();
  const roomTagId = randomUUID();
  const deviceId = randomUUID();
  const lightId = randomUUID();
  const linkedLightId = randomUUID();
  const aliasEntityId = randomUUID();
  const automationId = randomUUID();
  const aliasId = randomUUID();
  const rollbackSceneId = randomUUID();
  const partialSceneId = randomUUID();
  const dashboardId = randomUUID();
  const now = new Date('2026-12-19T10:00:00.000Z');

  await testSql`
    INSERT INTO registry.areas (id, key, name, kind, parent_id, level)
    VALUES
      (${houseId}, 'my_home', 'My Home', 'house', NULL, NULL),
      (${floorId}, 'ground', 'Ground', 'floor', ${houseId}, 0),
      (${kitchenId}, 'kitchen', 'Kitchen', 'room', ${floorId}, NULL)
  `;
  await testSql`
    INSERT INTO registry.tags (id, key, name, color)
    VALUES
      (${exteriorTagId}, 'exterior', 'Exterior', 'blue'),
      (${roomTagId}, 'downstairs', 'Downstairs', 'green')
  `;
  await testSql`
    INSERT INTO registry.devices (id, source, slug, kind, kind_version, connection_id, transport, name, area_id)
    VALUES (${deviceId}, 'adapter', 'lamp-dev', 'shelly/plug', '1.0.0', 'lan', 'http', 'Lamp dev', ${kitchenId})
  `;
  await testSql`
    INSERT INTO registry.entities (id, entity_id, source, device_id, key, name, area_id, is_enabled, is_hidden, shown_domain)
    VALUES
      (${lightId}, 'switch.kitchen_lamp', 'adapter', ${deviceId}, 'lamp', 'Kitchen lamp', NULL, true, false, 'light'),
      (${linkedLightId}, 'switch.kitchen_lamp_alt', 'adapter', ${deviceId}, 'lamp_alt', 'Kitchen lamp alt', NULL, true, false, NULL)
  `;
  await testSql`
    UPDATE registry.entities SET linked_to = ${lightId} WHERE id = ${linkedLightId}
  `;
  await testSql`
    INSERT INTO registry.entities (id, entity_id, source, name, area_id, is_enabled, is_hidden, shown_domain)
    VALUES
      (${aliasEntityId}, 'alias.kitchen_group', 'derived', 'Kitchen group', ${kitchenId}, true, false, NULL)
  `;
  await testSql`
    INSERT INTO registry.entity_tags (entity_id, tag_id)
    VALUES (${lightId}, ${exteriorTagId})
  `;
  await testSql`
    INSERT INTO registry.device_tags (device_id, tag_id)
    VALUES (${deviceId}, ${roomTagId}), (${deviceId}, ${exteriorTagId})
  `;

  await testSql`
    INSERT INTO registry.automations (id, key, name, definition, definition_version)
    VALUES (
      ${automationId},
      'morning_lights',
      'Morning lights',
      ${testSql.json({
        triggers: [
          {
            type: 'entity',
            entityId: 'binary_sensor.door',
            change: { kind: 'state', to: 'on' },
          },
          {
            type: 'time',
            at: { kind: 'entity', entityId: 'sensor.quiet_time' },
          },
          {
            type: 'event',
            event: 'press',
            entityId: 'event.doorbell',
          },
          {
            type: 'event',
            event: 'double_press',
            entityId: null,
          },
        ],
        if: [
          {
            type: 'entity',
            entityId: 'switch.away',
            match: { kind: 'state', states: ['off'] },
          },
        ],
        then: [
          {
            type: 'command',
            entityId: 'light.hall',
            commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
          },
          {
            type: 'switch',
            entityId: 'sensor.mode',
            cases: [
              {
                value: 'eco',
                actions: [
                  {
                    type: 'command',
                    entityId: 'light.porch',
                    commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
                  },
                ],
              },
            ],
          },
          {
            type: 'wait_for_trigger',
            trigger: {
              type: 'entity',
              entityId: 'binary_sensor.door',
              change: { kind: 'state', to: 'off' },
            },
            timeoutMs: 1000,
          },
        ],
      })},
      1
    )
  `;

  await testSql`
    INSERT INTO registry.aliases (id, entity_id, behaves_as, parts)
    VALUES (
      ${aliasId},
      ${aliasEntityId},
      'light',
      ${testSql.json({
        brightness: {
          from: 'entity',
          entity: 'light.kitchen_lamp',
          actions: [
            {
              id: 'a1',
              when: { kind: 'command', command: 'set_level' },
              then: [
                {
                  type: 'command',
                  entityId: 'light.kitchen_island',
                  commands: [{ capability: 'level', params: { command: 'set_level', level: 50 } }],
                },
              ],
            },
          ],
        },
        untouched: { from: 'stored', value: true },
      })}
    )
  `;

  await testSql`
    INSERT INTO history.automation_runs (time, automation_id, trigger, result, trace)
    VALUES (
      ${now},
      ${automationId},
      ${testSql.json({ kind: 'entity', entityId: 'binary_sensor.door' })},
      'success',
      ${testSql.json([
        {
          path: 'then.0',
          kind: 'action',
          type: 'command',
          at: now.toISOString(),
          durationMs: 12,
          result: 'ok',
          entityId: 'light.hall',
        },
        {
          path: 'then.1',
          kind: 'action',
          type: 'wait_duration',
          at: now.toISOString(),
          durationMs: 5,
          result: 'ok',
        },
      ])}
    )
  `;

  await testSql`
    INSERT INTO history.alias_action_runs (time, alias_id, part, action_id, "when", origin, result, trace)
    VALUES (
      ${now},
      ${aliasId},
      'brightness',
      'a1',
      ${testSql.json({ command: 'set_level' })},
      ${testSql.json({ source: 'api' })},
      'success',
      ${testSql.json([
        {
          path: 'then.0',
          kind: 'action',
          type: 'command',
          at: now.toISOString(),
          durationMs: 8,
          result: 'ok',
          entityId: 'light.kitchen_island',
        },
      ])}
    )
  `;

  await testSql`
    INSERT INTO registry.dashboards (id, name, layout, layout_version)
    VALUES (
      ${dashboardId},
      'Main',
      ${testSql.json({
        cards: [
          {
            id: 'togetherrule',
            type: 'together',
            x: 0,
            y: 0,
            w: 2,
            h: 2,
            domain: 'thermostat',
            members: {
              mode: 'rule',
              areaKey: null,
              exclude: ['climate.a', 'climate.b', 'climate.a'],
            },
            title: 'Climate',
            icon: 'thermometer',
          },
          {
            id: 'togetherone',
            type: 'together',
            x: 2,
            y: 0,
            w: 2,
            h: 2,
            domain: 'light',
            members: { mode: 'hand', entityIds: ['light.only'] },
            title: null,
            icon: null,
          },
          {
            id: 'togetherdups',
            type: 'together',
            x: 0,
            y: 2,
            w: 2,
            h: 2,
            domain: 'switch',
            members: { mode: 'hand', entityIds: ['switch.b', 'switch.a', 'switch.b'] },
            title: null,
            icon: null,
          },
          {
            id: 'container001',
            type: 'container',
            x: 0,
            y: 4,
            w: 4,
            h: 4,
            title: 'Box',
            icon: 'box',
            cards: [
              {
                id: 'activityarea',
                type: 'activity',
                x: 0,
                y: 0,
                w: 2,
                h: 2,
                scope: { kind: 'area', areaKey: 'kitchen' },
                title: 'Kitchen log',
              },
              {
                id: 'activityone',
                type: 'activity',
                x: 2,
                y: 0,
                w: 1,
                h: 2,
                scope: { kind: 'entities', entityIds: ['light.only', 'light.only'] },
                title: null,
              },
              {
                id: 'activityhome',
                type: 'activity',
                x: 3,
                y: 0,
                w: 1,
                h: 2,
                scope: { kind: 'house' },
                title: null,
              },
            ],
          },
          {
            id: 'listdups0001',
            type: 'list',
            x: 0,
            y: 8,
            w: 2,
            h: 2,
            entityIds: ['light.b', 'light.a', 'light.b'],
            title: 'List',
            icon: null,
          },
          {
            id: 'listone00001',
            type: 'list',
            x: 2,
            y: 8,
            w: 1,
            h: 2,
            entityIds: ['light.only'],
            title: null,
            icon: null,
          },
          {
            id: 'listempty001',
            type: 'list',
            x: 3,
            y: 8,
            w: 1,
            h: 2,
            entityIds: [],
            title: null,
            icon: null,
          },
        ],
      })},
      1
    )
  `;

  await testSql`
    INSERT INTO registry.scenes (id, key, name, rollback_on_partial_failure)
    VALUES
      (${rollbackSceneId}, 'night_rollback', 'Night rollback', true),
      (${partialSceneId}, 'day_partial', 'Day partial', false)
  `;

  copyFileSync(
    path.join(MIGRATIONS_DIR, '0026_targets.sql'),
    path.join(tempDir, '0026_targets.sql'),
  );
  await applyMigrations(testSql, tempDir);
  scenesAfter0026 = await testSql<{ key: string; on_failure: string }[]>`
    SELECT key, on_failure FROM registry.scenes ORDER BY key
  `;

  await applyMigrations(testSql, MIGRATIONS_DIR);
  dbHandle = createDatabase({ connectionString: TEST_DB_URL, applicationName: 'test-m0026' });
});

afterAll(async () => {
  if (dbHandle !== undefined) {
    await dbHandle.close(2);
  }
  if (testSql !== undefined) {
    await testSql.end({ timeout: 2 });
  }
  if (adminSql !== undefined) {
    await adminSql.unsafe(`DROP DATABASE IF EXISTS ${TEST_DB_NAME} WITH (FORCE)`);
    await adminSql.end({ timeout: 2 });
  }
  if (tempDir !== undefined) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('migration 0026_targets.sql', () => {
  it('rewrites automations, drops definition_version, and preserves time at and switch entityId', async () => {
    const [row] = await testSql!<{ definition: unknown }[]>`
      SELECT definition FROM registry.automations WHERE key = 'morning_lights'
    `;

    expect(row?.definition).toEqual({
      triggers: [
        {
          type: 'entity',
          target: { kind: 'entity', entityId: 'binary_sensor.door' },
          change: { kind: 'state', to: 'on' },
        },
        {
          type: 'time',
          at: { kind: 'entity', entityId: 'sensor.quiet_time' },
        },
        {
          type: 'event',
          event: 'press',
          target: { kind: 'entity', entityId: 'event.doorbell' },
        },
        {
          type: 'event',
          event: 'double_press',
        },
      ],
      if: [
        {
          type: 'entity',
          target: { kind: 'entity', entityId: 'switch.away' },
          members: 'all',
          match: { kind: 'state', states: ['off'] },
        },
      ],
      then: [
        {
          type: 'command',
          target: { kind: 'entity', entityId: 'light.hall' },
          onFailure: 'partial',
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
        {
          type: 'switch',
          entityId: 'sensor.mode',
          cases: [
            {
              value: 'eco',
              actions: [
                {
                  type: 'command',
                  target: { kind: 'entity', entityId: 'light.porch' },
                  onFailure: 'partial',
                  commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
                },
              ],
            },
          ],
        },
        {
          type: 'wait_for_trigger',
          trigger: {
            type: 'entity',
            target: { kind: 'entity', entityId: 'binary_sensor.door' },
            change: { kind: 'state', to: 'off' },
          },
          timeoutMs: 1000,
        },
      ],
    });

    const columns = await testSql!<{ column_name: string }[]>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'registry' AND table_name = 'automations' AND column_name = 'definition_version'
    `;
    expect(columns).toEqual([]);
  });

  it('rewrites alias command steps inside parts', async () => {
    const [row] = await testSql!<{ parts: unknown }[]>`
      SELECT parts FROM registry.aliases
    `;

    expect(row?.parts).toEqual({
      brightness: {
        from: 'entity',
        entity: 'light.kitchen_lamp',
        actions: [
          {
            id: 'a1',
            // 0033 says what it always did: the lamp the part follows does not get the command.
            when: { kind: 'command', command: 'set_level', isInstead: true },
            then: [
              {
                type: 'command',
                target: { kind: 'entity', entityId: 'light.kitchen_island' },
                onFailure: 'partial',
                commands: [{ capability: 'level', params: { command: 'set_level', level: 50 } }],
              },
            ],
          },
        ],
      },
      // Its value is in stored_values since 0033.
      untouched: { from: 'stored' },
    });
  });

  it('rewrites trace steps in automation_runs and alias_action_runs while preserving trigger.entityId', async () => {
    const [autoRun] = await testSql!<{ trigger: unknown; trace: unknown }[]>`
      SELECT trigger, trace FROM history.automation_runs
    `;
    const [aliasRun] = await testSql!<{ trace: unknown }[]>`
      SELECT trace FROM history.alias_action_runs
    `;

    expect(autoRun?.trigger).toEqual({ kind: 'entity', entityId: 'binary_sensor.door' });
    expect(autoRun?.trace).toEqual([
      {
        path: 'then.0',
        kind: 'action',
        type: 'command',
        at: '2026-12-19T10:00:00.000Z',
        durationMs: 12,
        result: 'ok',
        entities: [{ entityId: 'light.hall' }],
      },
      {
        path: 'then.1',
        kind: 'action',
        type: 'wait_duration',
        at: '2026-12-19T10:00:00.000Z',
        durationMs: 5,
        result: 'ok',
      },
    ]);
    expect(aliasRun?.trace).toEqual([
      {
        path: 'then.0',
        kind: 'action',
        type: 'command',
        at: '2026-12-19T10:00:00.000Z',
        durationMs: 8,
        result: 'ok',
        entities: [{ entityId: 'light.kitchen_island' }],
      },
    ]);
  });

  it('rewrites dashboard cards including containers and deduplicated arrays, bumping layout_version to 2', async () => {
    const [row] = await testSql!<{ layout: unknown; layout_version: number }[]>`
      SELECT layout, layout_version FROM registry.dashboards WHERE name = 'Main'
    `;

    expect(row?.layout_version).toBe(2);
    expect(row?.layout).toEqual({
      cards: [
        {
          id: 'togetherrule',
          type: 'together',
          x: 0,
          y: 0,
          w: 2,
          h: 2,
          target: {
            kind: 'area',
            areaKey: 'my_home',
            domain: 'climate',
            exclude: ['climate.a', 'climate.b'],
          },
          title: 'Climate',
          icon: 'thermometer',
        },
        {
          id: 'togetherone',
          type: 'together',
          x: 2,
          y: 0,
          w: 2,
          h: 2,
          target: {
            kind: 'area',
            areaKey: 'my_home',
            domain: 'light',
            exclude: [],
          },
          title: null,
          icon: null,
        },
        {
          id: 'togetherdups',
          type: 'together',
          x: 0,
          y: 2,
          w: 2,
          h: 2,
          target: {
            kind: 'entities',
            entityIds: ['switch.b', 'switch.a'],
            domain: 'switch',
          },
          title: null,
          icon: null,
        },
        {
          id: 'container001',
          type: 'container',
          x: 0,
          y: 4,
          w: 4,
          h: 4,
          title: 'Box',
          icon: 'box',
          cards: [
            {
              id: 'activityarea',
              type: 'activity',
              x: 0,
              y: 0,
              w: 2,
              h: 2,
              target: { kind: 'area', areaKey: 'kitchen', exclude: [] },
              title: 'Kitchen log',
            },
            {
              id: 'activityone',
              type: 'activity',
              x: 2,
              y: 0,
              w: 1,
              h: 2,
              target: { kind: 'entity', entityId: 'light.only' },
              title: null,
            },
            {
              id: 'activityhome',
              type: 'activity',
              x: 3,
              y: 0,
              w: 1,
              h: 2,
              target: { kind: 'area', areaKey: 'my_home', exclude: [] },
              title: null,
            },
          ],
        },
        {
          id: 'listdups0001',
          type: 'list',
          x: 0,
          y: 8,
          w: 2,
          h: 2,
          target: { kind: 'entities', entityIds: ['light.b', 'light.a'] },
          title: 'List',
          icon: null,
        },
        {
          id: 'listone00001',
          type: 'list',
          x: 2,
          y: 8,
          w: 1,
          h: 2,
          target: { kind: 'entity', entityId: 'light.only' },
          title: null,
          icon: null,
        },
        {
          id: 'listempty001',
          type: 'list',
          x: 3,
          y: 8,
          w: 1,
          h: 2,
          target: null,
          title: null,
          icon: null,
        },
      ],
    });
  });

  it('replaces rollback_on_partial_failure with on_failure on scenes and drops helper functions', async () => {
    expect(scenesAfter0026).toEqual([
      { key: 'day_partial', on_failure: 'partial' },
      { key: 'night_rollback', on_failure: 'rollback' },
    ]);

    const oldColumn = await testSql!<{ column_name: string }[]>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'registry' AND table_name = 'scenes' AND column_name = 'rollback_on_partial_failure'
    `;
    expect(oldColumn).toEqual([]);

    const funcs = await testSql!<{ proname: string }[]>`
      SELECT p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'registry' AND p.proname LIKE 'targets_%'
    `;
    expect(funcs).toEqual([]);
  });

  it('reads house snapshot rows with readTargetHouseRows', async () => {
    const rows = await readTargetHouseRows(dbHandle!.db);

    expect(rows.areas).toEqual([
      { key: 'ground', parentKey: 'my_home' },
      { key: 'kitchen', parentKey: 'ground' },
      { key: 'my_home', parentKey: null },
    ]);
    expect(rows.tagKeys).toEqual(['downstairs', 'exterior']);
    expect(rows.entities).toEqual([
      {
        entityId: 'alias.kitchen_group',
        shownDomain: null,
        aliasBehavesAs: 'light',
        isEnabled: true,
        isHidden: false,
        isLinked: false,
        areaKey: 'kitchen',
        tagKeys: [],
      },
      {
        entityId: 'switch.kitchen_lamp',
        shownDomain: 'light',
        aliasBehavesAs: null,
        isEnabled: true,
        isHidden: false,
        isLinked: false,
        areaKey: 'kitchen',
        tagKeys: ['downstairs', 'exterior'],
      },
      {
        entityId: 'switch.kitchen_lamp_alt',
        shownDomain: null,
        aliasBehavesAs: null,
        isEnabled: true,
        isHidden: false,
        isLinked: true,
        areaKey: 'kitchen',
        tagKeys: ['downstairs', 'exterior'],
      },
    ]);
  });
});
