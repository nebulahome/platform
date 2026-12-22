/**
 * Sending to many entities: each its own commands in order, what one cannot do left out, and all
 * or nothing when that is asked for - with only what changed put back.
 */
import { describe, expect, it } from 'vitest';

import type { CapabilityState, CommandStep } from '@nebulahome/contracts';

import { sendToMembers, type FanOutPorts } from './fan-out.js';

const ON: CommandStep = { capability: 'on_off', params: { command: 'turn_on' } };
const LEVEL: CommandStep = { capability: 'level', params: { command: 'set_level', level: 40 } };

/** What a house of lamps says of itself, and which commands it refuses. */
type World = {
  readonly states?: Readonly<Record<string, CapabilityState>>;
  readonly capabilities?: Readonly<Record<string, readonly string[]>>;

  /** `light.a set_level`: refused each time. */
  readonly refuses?: readonly string[];
};

/**
 * Ports onto a made-up house.
 *
 * @param world - The house.
 * @returns The ports, and what was sent.
 */
function portsOf(world: World = {}): FanOutPorts & { readonly sent: string[] } {
  const sent: string[] = [];

  return {
    sent,
    capabilitiesOf: (entityId) =>
      world.capabilities === undefined
        ? new Set(['on_off', 'level'])
        : world.capabilities[entityId] && new Set(world.capabilities[entityId]),
    paramsOf: () => undefined,
    snapshot: (entityId) => world.states?.[entityId],
    send: (entityId, step) => {
      const line = `${entityId} ${String(step.params['command'])}`;

      if (world.refuses?.includes(line) === true) {
        return Promise.reject(new Error('No answer'));
      }

      sent.push(line);

      return Promise.resolve();
    },
  };
}

describe('sendToMembers', () => {
  it('sends each its own commands in order, and leaves out what one cannot do', async () => {
    const ports = portsOf({
      capabilities: { 'light.a': ['on_off', 'level'], 'light.b': ['on_off'], 'lock.c': ['lock'] },
    });
    const outcomes = await sendToMembers(
      [
        { entityId: 'light.a', commands: [ON, LEVEL] },
        { entityId: 'light.b', commands: [ON, LEVEL] },
        { entityId: 'lock.c', commands: [ON] },
      ],
      'partial',
      ports,
    );

    expect(outcomes).toMatchObject([
      { entityId: 'light.a', result: 'ok', detail: 'sent turn_on, set_level' },
      { entityId: 'light.b', result: 'ok', detail: 'sent turn_on; lacks level' },
      { entityId: 'lock.c', result: 'skipped', detail: 'lacks on_off' },
    ]);
    expect(ports.sent.filter((line) => line.startsWith('light.a'))).toEqual([
      'light.a turn_on',
      'light.a set_level',
    ]);
  });

  it('says why one failed, and sends nothing to one refused or not registered', async () => {
    const ports = portsOf({
      capabilities: { 'light.a': ['on_off', 'level'], 'light.b': ['on_off'] },
      refuses: ['light.a set_level'],
    });
    const outcomes = await sendToMembers(
      [
        { entityId: 'light.a', commands: [ON, LEVEL] },
        { entityId: 'light.b', commands: [ON], refusal: 'You may not control this entity' },
        { entityId: 'light.gone', commands: [ON] },
      ],
      'partial',
      ports,
    );

    expect(outcomes).toMatchObject([
      { result: 'failed', error: 'set_level: No answer', detail: 'sent turn_on', sent: [ON] },
      { result: 'failed', error: 'You may not control this entity', sent: [] },
      { result: 'failed', error: 'Entity is not registered', sent: [] },
    ]);
    expect(ports.sent).toEqual(['light.a turn_on']);
  });

  it('puts back only what changed when it is all or nothing', async () => {
    const ports = portsOf({
      states: {
        'light.a': { on_off: { isOn: true }, level: { level: 90 } },
        'light.b': { on_off: { isOn: false }, level: { level: 10 } },
      },
      refuses: ['light.c turn_on'],
    });
    const outcomes = await sendToMembers(
      [
        { entityId: 'light.a', commands: [LEVEL] },
        { entityId: 'light.b', commands: [ON, LEVEL] },
        { entityId: 'light.c', commands: [ON] },
        { entityId: 'light.d', commands: [ON] },
      ],
      'rollback',
      ports,
    );

    expect(outcomes.map((outcome) => outcome.result)).toEqual([
      'rolled_back',
      'rolled_back',
      'failed',
      'ok',
    ]);
    expect(outcomes[0]?.sent.at(-1)?.params).toEqual({ command: 'set_level', level: 90 });
    expect(ports.sent.filter((line) => line.startsWith('light.b')).at(-1)).toBe('light.b turn_off');
    // It never reported: there is nothing to go back to, and it says so.
    expect(outcomes[3]?.error).toContain('no earlier state');
  });

  it('puts back after the sending is over, on a time of its own', async () => {
    const ports = portsOf({ states: { 'light.a': { on_off: { isOn: false } } } });
    const undone: string[] = [];
    let isOver = false;
    const outcomes = await sendToMembers(
      [
        { entityId: 'light.a', commands: [ON] },
        { entityId: 'light.a2', commands: [ON, LEVEL] },
      ],
      'rollback',
      {
        ...ports,
        send: async (entityId, step, undoing) => {
          if (undoing !== undefined) {
            expect(undoing.aborted).toBe(false);
            undone.push(`${entityId} ${String(step.params['command'])}`);
          } else if (isOver) {
            throw new Error('Out of time');
          } else {
            await ports.send(entityId, step);
            isOver = ports.sent.length === 2;
          }
        },
      },
    );

    expect(undone).toEqual(['light.a turn_off']);
    expect(outcomes.map((outcome) => outcome.result)).toEqual(['rolled_back', 'failed']);
  });

  it('is abandoned, not noted, when the caller says so', async () => {
    const ports = {
      ...portsOf({ refuses: ['light.a turn_on'] }),
      onRefused: () => {
        throw new Error('The run was cancelled');
      },
    };

    await expect(
      sendToMembers([{ entityId: 'light.a', commands: [ON] }], 'partial', ports),
    ).rejects.toThrow('cancelled');
  });
});
