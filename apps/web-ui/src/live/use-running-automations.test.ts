/**
 * The runs going on now, from the engine's started and finished announcements.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { wsServerMessageSchema, type WsServerMessage } from '@nebulahome/contracts';

import { useRunningAutomations } from './use-running-automations';

const AUTOMATION = '018f2f9c-7d3e-7000-8000-000000000002';

/**
 * A run's announcement.
 *
 * @param kind - Started or finished.
 * @param runId - The run.
 * @returns The message.
 */
function event(kind: 'started' | 'finished', runId: string): WsServerMessage {
  return wsServerMessageSchema.parse({
    type: 'automation_event',
    automationId: AUTOMATION,
    payload: {
      kind,
      runId,
      time: '2026-12-18T16:02:00.000Z',
      ...(kind === 'finished' ? { result: 'success', finishedAt: '2026-12-18T16:03:00.000Z' } : {}),
    },
  });
}

const FIRST = '018f2f9c-7d3e-7000-8000-000000000003';
const SECOND = '018f2f9c-7d3e-7000-8000-000000000004';

beforeEach(() => {
  useRunningAutomations.getState().reset();
});

describe('useRunningAutomations', () => {
  it('keeps a run from its start to its end', () => {
    useRunningAutomations.getState().apply(event('started', FIRST));

    expect(useRunningAutomations.getState().running.get(AUTOMATION)).toEqual({
      runId: FIRST,
      since: new Date('2026-12-18T16:02:00.000Z'),
    });

    useRunningAutomations.getState().apply(event('finished', FIRST));

    expect(useRunningAutomations.getState().running.has(AUTOMATION)).toBe(false);
  });

  it('keeps the newest run when an older one of the same automation ends', () => {
    useRunningAutomations.getState().apply(event('started', FIRST));
    useRunningAutomations.getState().apply(event('started', SECOND));
    useRunningAutomations.getState().apply(event('finished', FIRST));

    expect(useRunningAutomations.getState().running.get(AUTOMATION)?.runId).toBe(SECOND);
  });

  it('ignores every other message', () => {
    useRunningAutomations
      .getState()
      .apply(wsServerMessageSchema.parse({ type: 'platform_event', payload: { operation: null } }));

    expect(useRunningAutomations.getState().running.size).toBe(0);
  });
});
