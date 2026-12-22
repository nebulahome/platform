import { describe, expect, it, vi } from 'vitest';

import {
  aliasCapabilities,
  aliasCapabilityParams,
  aliasPartsSchema,
  aliasStoredValues,
  aliasType,
  aliasTypeParts,
  parseEntityId,
  type AliasEntityParams,
  type AliasStoredValues,
  type AliasTypeId,
  type CapabilityName,
  type CapabilityState,
  type EntityState,
  type JsonObject,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';

import { AliasCatalog, type AliasDefinition } from '../domain/alias-catalog.js';
import { loadAlias, storeValues } from '../persistence/alias-loader.js';
import { createCoreHarness, entityRecord } from '../testing/harness.js';

import { AliasEngine, type AliasCodeRunner } from './alias-engine.js';
import type { ActionsRunRequest } from './automation-engine.js';

vi.mock('../persistence/alias-loader.js', () => ({
  eraseAlias: vi.fn(async () => {
    await Promise.resolve();

    return 'row-alias.porch';
  }),
  loadAlias: vi.fn(),
  loadAliases: vi.fn(),
  storeValues: vi.fn(async () => Promise.resolve()),
}));
vi.mock('../persistence/registry-loader.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadEntityRecord: vi.fn(),
}));

const LIGHT = aliasType('light');
const porch = parseEntityId('alias.porch');

describe('the alias engine', () => {
  it('writes nothing for an alias deleted while its code was running', async () => {
    // The code may wait seconds on an HTTP call; the alias's state and cache row must not come
    // back after it is gone, or the cache writer fails on a foreign key it no longer has.
    const harness = createCoreHarness();
    const catalog = new AliasCatalog();
    let finish: ((value: { readonly value: unknown }) => void) | undefined;
    const code: AliasCodeRunner = {
      run: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      forget: vi.fn(),
      readsTime: () => false,
    };
    const engine = new AliasEngine({
      db: Object.create(null) as Database,
      directory: harness.directory,
      registry: harness.registry,
      catalog,
      ingest: harness,
      logger: harness.logger,
      newTraceId: () => 'trace',
      code,
    });
    const alias = {
      id: 'alias-id',
      entityId: porch,
      type: LIGHT,
      defs: aliasTypeParts(LIGHT),
      parts: aliasPartsSchema.parse({ on: { from: 'code', function: 'is_on' } }),
      values: {},
      isEnabled: true,
      reads: [],
    } as unknown as AliasDefinition;

    harness.directory.set(entityRecord(porch, { source: 'derived' }));
    catalog.upsert(alias);

    const running = engine.recompute(alias);

    await vi.waitFor(() => {
      expect(finish).toBeDefined();
    });
    await engine.remove(porch);
    finish?.({ value: true });
    await running;
    await harness.stateCache.flush();

    expect(harness.registry.get(porch)).toBeUndefined();
    expect(harness.cacheRows).toStrictEqual([]);
    expect(harness.historyRows).toStrictEqual([]);
  });
});

/**
 * An alias in a house of a few entities, commanded and watched.
 *
 * @param typeId - What it behaves as.
 * @param rawParts - Its parts, as stored.
 * @param known - What its stored parts hold.
 * @param dead - The entities that refuse every command.
 * @param entityParams - What the entities it follows accept.
 * @returns The engine, and what was sent, kept and run.
 */
async function house(
  typeId: AliasTypeId,
  rawParts: unknown,
  known: AliasStoredValues = {},
  dead: readonly string[] = [],
  entityParams?: AliasEntityParams,
) {
  const core = createCoreHarness();
  const catalog = new AliasCatalog();
  const runs: ActionsRunRequest[] = [];
  const sent: [string, string][] = [];
  const inserted = { values: async () => Promise.resolve() };
  const updated = { set: () => ({ where: async () => Promise.resolve() }) };
  const holds = { value: true };
  const engine = new AliasEngine({
    db: { insert: () => inserted, update: () => updated } as unknown as Database,
    directory: core.directory,
    registry: core.registry,
    catalog,
    ingest: core,
    logger: core.logger,
    newTraceId: () => 'trace',
    runActions: (request) => {
      runs.push(request);
      const now = new Date();

      return Promise.resolve({
        result: 'success',
        error: null,
        steps: [],
        startedAt: now,
        finishedAt: now,
      });
    },
    checkConditions: (nodes) => ({ value: nodes.length === 0 || holds.value, steps: [] }),
  });
  const type = aliasType(typeId);
  const parts = aliasPartsSchema.parse(rawParts);
  const alias = {
    id: 'alias-id',
    entityId: porch,
    type,
    defs: aliasTypeParts(type),
    parts,
    values: aliasStoredValues(type.parts, parts, known),
    code: '',
    fallbackPolicy: 'last_known',
    debounceMs: 0,
    isEnabled: true,
    reads: [],
  } as unknown as AliasDefinition;
  const capabilities = aliasCapabilities(type, Object.keys(parts));
  /**
   * Puts an entity in the house, saying something.
   *
   * @param entityId - Its address.
   * @param state - What it says.
   */
  const add = (entityId: string, state: CapabilityState): void => {
    const id = parseEntityId(entityId);

    core.directory.set(
      entityRecord(id, {
        capabilities: Object.fromEntries(Object.keys(state).map((each) => [each, {}])),
      }),
    );
    core.registry.seed({
      entityId: id,
      state,
      isAvailable: true,
      attributes: {},
      lastChanged: new Date(),
      lastUpdated: new Date(),
    } as unknown as EntityState);
  };

  add('light.hall', { on_off: { isOn: false }, level: { level: 10 } });
  add('light.stairs', { on_off: { isOn: false }, level: { level: 10 } });
  add('cover.blind', { cover: { position: 40, motion: 'stopped' } });
  add('sensor.outside', { sensor_numeric: { value: 4 } });
  core.directory.set(
    entityRecord(porch, {
      source: 'derived',
      capabilities: aliasCapabilityParams(capabilities, parts, type.parts, entityParams),
    }),
  );
  catalog.upsert(alias);
  await engine.recompute(alias);

  return {
    core,
    engine,
    catalog,
    runs,
    sent,
    holds,
    /**
     * What the alias says.
     *
     * @returns Its state.
     */
    state: () => core.registry.get(porch)?.state,
    /**
     * Commands the alias.
     *
     * @param capability - The capability.
     * @param command - The command.
     * @returns Once it is done.
     */
    command: async (capability: CapabilityName, command: JsonObject) =>
      engine.applyCommand(
        porch,
        capability,
        command,
        { type: 'user' },
        async (target, unused, body) => {
          await Promise.resolve();

          if (dead.includes(target)) {
            throw new Error(`${target} did not answer`);
          }

          sent.push([target, body['command'] as string]);
        },
      ),
  };
}

const scene = { type: 'scene', sceneKey: 'evening' };
const group = { from: 'entities', entities: ['light.hall', 'light.stairs'], rule: 'any' };
const act = (command: string, when: object = {}, rest: object = {}) => ({
  id: `on_${command}`,
  when: { kind: 'command', command, ...when },
  then: [scene],
  ...rest,
});

describe('where a command to an alias goes', () => {
  it('reaches the entities, and starts the action as well', async () => {
    const at = await house('light', { on: { ...group, actions: [act('turn_on')] } });

    await at.command('on_off', { command: 'turn_on' });

    expect(at.sent).toEqual([
      ['light.hall', 'turn_on'],
      ['light.stairs', 'turn_on'],
    ]);
    expect(at.runs).toHaveLength(1);
  });

  it('is kept from the entities when an action stands in its place', async () => {
    const at = await house('light', {
      on: { ...group, actions: [act('turn_on', { isInstead: true })] },
    });

    await at.command('on_off', { command: 'turn_on' });
    expect(at.sent).toEqual([]);
    expect(at.runs).toHaveLength(1);

    // Another command of the same part has no such action.
    await at.command('on_off', { command: 'turn_off' });
    expect(at.sent.map(([entity]) => entity)).toEqual(['light.hall', 'light.stairs']);
  });

  it('is sent as usual when the action that would replace it does not meet its conditions', async () => {
    const at = await house('light', {
      on: {
        ...group,
        actions: [
          act(
            'turn_on',
            { isInstead: true },
            {
              if: [
                {
                  type: 'entity',
                  target: { kind: 'entity', entityId: 'light.hall' },
                  match: { kind: 'state', states: ['on'] },
                },
              ],
            },
          ),
        ],
      },
    });

    at.holds.value = false;
    await at.command('on_off', { command: 'turn_on' });
    expect(at.sent).toHaveLength(2);
  });

  it('replaces the whole command, not the share of one part', async () => {
    const blind = { from: 'entity', entity: 'cover.blind' };
    const at = await house('cover', {
      position: { ...blind, actions: [act('set_position', { isInstead: true })] },
      motion: blind,
    });

    await at.command('cover', { command: 'set_position', position: 80 });
    expect(at.sent).toEqual([]);
    expect(at.runs).toHaveLength(1);
  });

  it('takes a toggle as the on or off it amounts to', async () => {
    const at = await house('light', { on: { ...group, actions: [act('turn_on')] } });

    await at.command('on_off', { command: 'toggle' });
    expect(at.sent.map(([, command]) => command)).toEqual(['turn_on', 'turn_on']);
    expect(at.runs).toHaveLength(1);
  });

  it('is taken by the entities that answer, and fails when none does', async () => {
    const one = await house('light', { on: group }, {}, ['light.hall']);

    await one.command('on_off', { command: 'turn_on' });
    expect(one.sent).toEqual([['light.stairs', 'turn_on']]);

    const none = await house('light', { on: { ...group, actions: [act('turn_on')] } }, {}, [
      'light.hall',
      'light.stairs',
    ]);

    await expect(none.command('on_off', { command: 'turn_on' })).rejects.toThrow(
      'light.hall did not answer',
    );
    expect(none.runs).toEqual([]);
  });

  it('is refused only when nothing it touches can take it', async () => {
    const worked = { from: 'formula', formula: 'sensor.outside > 0 ? "closing" : "stopped"' };
    const some = await house('cover', {
      position: { from: 'entity', entity: 'cover.blind' },
      motion: worked,
    });

    await some.command('cover', { command: 'set_position', position: 80 });
    expect(some.sent).toEqual([['cover.blind', 'set_position']]);

    const all = await house('number', { value: { from: 'formula', formula: 'sensor.outside' } });

    await expect(all.command('number', { command: 'set_value', value: 4 })).rejects.toThrow(
      'Value is worked out by a formula: it cannot be set',
    );

    const acting = await house('number', {
      value: { from: 'formula', formula: 'sensor.outside', actions: [act('set_value')] },
    });

    await acting.command('number', { command: 'set_value', value: 7 });
    expect(acting.runs).toHaveLength(1);
    expect(acting.state()?.number?.value).toBe(4);
  });

  it('sets a stored reading, and never one that follows a sensor', async () => {
    const stored = await house('sensor', { value: { from: 'stored' } });

    await stored.command('sensor_numeric', { command: 'set_value', value: 12 });
    expect(stored.state()?.sensor_numeric?.value).toBe(12);

    const read = await house('sensor', { value: { from: 'entity', entity: 'sensor.outside' } });

    await expect(
      read.command('sensor_numeric', { command: 'set_value', value: 12 }),
    ).rejects.toThrow('only follows what it reads');
  });

  it('sends a text on to the one it follows, when that can be written', async () => {
    const parts = { value: { from: 'entity', entity: 'text.note' } };
    const readOnly = await house('text', parts);
    const written = await house('text', parts, {}, [], () => ({ canSet: true }));
    const command = { command: 'set_value', value: 'Milk' };

    await expect(readOnly.command('sensor_text', command)).rejects.toThrow(
      'only follows what it reads',
    );
    await written.command('sensor_text', command);
    expect(written.sent).toEqual([['text.note', 'set_value']]);
  });

  it('refuses a stored reading a value its part cannot hold', async () => {
    const stored = await house('sensor', { value: { from: 'stored' } }, { value: 3 });

    vi.mocked(storeValues).mockClear();

    for (const value of ['warm', { x: 1 }, null]) {
      await expect(
        stored.command('sensor_numeric', { command: 'set_value', value }),
      ).rejects.toThrow('Value');
    }

    expect(vi.mocked(storeValues)).not.toHaveBeenCalled();
    expect(stored.catalog.getByEntity(porch)?.values).toEqual({ value: 3 });
  });

  it('gives the action the value set and the one before', async () => {
    const at = await house(
      'number',
      {
        value: {
          from: 'stored',
          actions: [
            act(
              'set_value',
              {},
              {
                then: [
                  {
                    type: 'command',
                    target: { kind: 'entity', entityId: 'light.hall' },
                    commands: [
                      {
                        capability: 'level',
                        params: { command: 'set_level', level: { formula: 'value + previous' } },
                      },
                    ],
                  },
                ],
              },
            ),
          ],
        },
      },
      { value: 30 },
    );

    await at.command('number', { command: 'set_value', value: 20 });

    expect(
      at.runs[0]?.resolveParams?.('level', {
        command: 'set_level',
        level: { formula: 'value + previous' },
      }),
    ).toEqual({ command: 'set_level', level: 50 });
  });
});

describe('what the stored parts hold', () => {
  it('keeps two commands that overlap, and writes only what each changed', async () => {
    const at = await house('light', {
      on: { from: 'stored' },
      brightness: { from: 'stored' },
    });

    vi.mocked(storeValues).mockClear();
    await Promise.all([
      at.command('on_off', { command: 'turn_on' }),
      at.command('level', { command: 'set_level', level: 35 }),
    ]);

    expect(at.state()).toMatchObject({ on_off: { isOn: true }, level: { level: 35 } });
    expect(at.catalog.getByEntity(porch)?.values).toMatchObject({ on: true, brightness: 35 });
    expect(vi.mocked(storeValues).mock.calls.map(([, , values]) => values)).toEqual([
      { on: true },
      { brightness: 35 },
    ]);
  });

  it('waits for a value still being written before it reads the alias back', async () => {
    const at = await house('light', { on: { from: 'stored' } });
    let finish: (() => void) | undefined;

    vi.mocked(storeValues).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    vi.mocked(loadAlias).mockClear();
    await at.command('on_off', { command: 'turn_on' });

    const synced = at.engine.sync(porch);

    await Promise.resolve();
    expect(vi.mocked(loadAlias)).not.toHaveBeenCalled();
    finish?.();
    await synced.catch(() => undefined);
    expect(vi.mocked(loadAlias)).toHaveBeenCalled();
  });

  it('reads the alias again when a command comes while it is being read', async () => {
    const at = await house('light', { on: { from: 'stored' } });
    const before = at.catalog.getByEntity(porch);

    vi.mocked(loadAlias).mockClear();
    vi.mocked(loadAlias).mockImplementationOnce(async () => {
      // Turned on, and written, after this reading has seen the row.
      await at.command('on_off', { command: 'turn_on' });

      return before;
    });

    await at.engine.sync(porch).catch(() => undefined);
    expect(vi.mocked(loadAlias)).toHaveBeenCalledTimes(2);
  });

  it('puts a value in a part no command sets, and starts what waits for it', async () => {
    const at = await house('thermostat', {
      target_temperature: { from: 'stored' },
      mode: { from: 'stored' },
      action: {
        from: 'stored',
        actions: [
          {
            id: 'a',
            when: { kind: 'change', change: { kind: 'state', to: 'heating' } },
            then: [scene],
          },
        ],
      },
    });

    await at.engine.setValue(porch, 'action', 'heating', { type: 'user' });
    expect(at.state()?.thermostat?.action).toBe('heating');
    expect(at.runs).toHaveLength(1);

    await expect(at.engine.setValue(porch, 'action', 'boiling', { type: 'user' })).rejects.toThrow(
      /must be one of/u,
    );
    await expect(at.engine.setValue(porch, 'humidity', 40, { type: 'user' })).rejects.toThrow(
      'is not stored here',
    );
  });
});
