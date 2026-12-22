/**
 * Applying a scene against a made-up house: what its time and its caller's end stop, and what they
 * do not - a scene that is all or nothing is put back after either.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  commandNameOf,
  parseEntityId,
  targetHouseOf,
  type EntityId,
  type SceneMember,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';

import type { EntityDirectory } from '../domain/entity-directory.js';
import type { EntityRegistry } from '../domain/entity-registry.js';
import type { HouseIndex } from '../domain/house-index.js';
import { loadScene } from '../persistence/scene-loader.js';
import { silentLogger } from '../testing/harness.js';

import type { DispatchRequest } from './command-dispatch.js';
import { SceneEngine, type SceneApplyRequest } from './scene-engine.js';

vi.mock('../persistence/scene-loader.js', () => ({ loadScene: vi.fn() }));

const LAMPS = [parseEntityId('light.a'), parseEntityId('light.b')];

/**
 * A lamp switched on and dimmed.
 *
 * @param entityId - The lamp.
 * @returns The member.
 */
const lit = (entityId: EntityId): SceneMember => ({
  target: { kind: 'entity', entityId },
  commands: [
    { capability: 'on_off', params: { command: 'turn_on' } },
    { capability: 'level', params: { command: 'set_level', level: 50 } },
  ],
});

/**
 * An engine onto two lamps that are off.
 *
 * @param answer - What each command waits for, or how it is refused.
 * @returns The engine, and what was sent.
 */
function engineOf(answer: (request: DispatchRequest) => Promise<void>): {
  readonly engine: SceneEngine;
  readonly sent: string[];
} {
  const sent: string[] = [];
  const capabilities = new Map([
    ['on_off', {}],
    ['level', {}],
  ]);
  const house = targetHouseOf(
    LAMPS.map((entityId) => ({
      entityId,
      domain: 'light',
      areaKey: null,
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    })),
    [],
    [],
  );

  vi.mocked(loadScene).mockResolvedValue({
    id: 'scene-1',
    key: 'evening',
    onFailure: 'rollback',
    members: LAMPS.map(lit),
  });

  return {
    sent,
    engine: new SceneEngine({
      db: { insert: () => ({ values: () => Promise.resolve() }) } as unknown as Database,
      client: { publish: () => undefined },
      registry: {
        get: () => ({ state: { on_off: { isOn: false } } }),
      } as unknown as EntityRegistry,
      directory: {
        get: (entityId: string) => ({ entityId, capabilities }),
        resolve: (entityId: string) => ({ entityId }),
      } as unknown as EntityDirectory,
      house: { house } as unknown as HouseIndex,
      dispatcher: {
        dispatch: async (request) => {
          await answer(request);
          sent.push(`${request.entityId} ${commandNameOf(request.command)}`);

          return {
            entityId: request.entityId,
            capability: request.capability,
            acceptedAt: new Date(),
          };
        },
      },
      logger: silentLogger(),
    }),
  };
}

const REQUEST: SceneApplyRequest = {
  startedBy: { kind: 'manual' },
  context: { type: 'scene', id: 'scene-1' },
  traceId: 'trace-1',
  deadlineMs: 60_000,
};

describe('SceneEngine', () => {
  it('puts the lamps back when its caller ends it halfway', async () => {
    const caller = new AbortController();
    const { engine, sent } = engineOf(({ entityId }) => {
      // Both are being switched on when the run that applied it is cancelled.
      if (entityId === 'light.b') {
        caller.abort();
      }

      return Promise.resolve();
    });
    const { outcome } = await engine.apply(
      { id: 'scene-1' },
      { ...REQUEST, signal: caller.signal },
    );

    expect([...sent].sort()).toEqual([
      'light.a turn_off',
      'light.a turn_on',
      'light.b turn_off',
      'light.b turn_on',
    ]);
    expect(outcome.entities[0]).toMatchObject({
      result: 'failed',
      error: 'set_level: The scene ran out of time',
      detail: 'sent turn_on; Rolled back after partial failure',
    });
  });

  it('puts them back when its time is up, and stops waiting for one being updated', async () => {
    const { engine, sent } = engineOf(async ({ entityId, command, signal }) => {
      if (entityId === 'light.b' && command['command'] === 'turn_on') {
        // As the dispatcher waits for an integration being replaced: until the signal.
        await new Promise((resolve) => {
          signal?.addEventListener('abort', resolve);
        });

        throw new Error('It is still being updated');
      }
    });
    const { outcome } = await engine.apply({ id: 'scene-1' }, { ...REQUEST, deadlineMs: 50 });

    expect(sent).toEqual(['light.a turn_on', 'light.a set_level', 'light.a turn_off']);
    expect(outcome.entities.map((entity) => entity.result)).toEqual(['rolled_back', 'failed']);
  });
});
