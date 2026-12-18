/**
 * Which automations are running right now, from the live channel.
 *
 * The engine announces a run as it starts and as it finishes (`automation_event`); this keeps the
 * runs in between, by automation, with the run and when it began. Lost on a reload by design: a
 * run already going when the page opened is not announced again, and the list shows its last
 * finished run instead (the plan's AT21).
 */
import { create } from 'zustand';

import type { WsServerMessage } from '@nebulahome/contracts';

/** A run going on now. */
export type RunningRun = {
  /** The run. */
  readonly runId: string;

  /** When it started, as the engine said it. */
  readonly since: Date;
};

/** What the store holds and does. */
type RunningState = {
  /** The runs going on now, by automation id. */
  readonly running: ReadonlyMap<string, RunningRun>;

  /** Takes a message from the live channel; anything but an automation's run is ignored. */
  readonly apply: (message: WsServerMessage) => void;

  /** Forgets every run: the channel was closed, the person signed out. */
  readonly reset: () => void;
};

/** Which automations are running right now. */
export const useRunningAutomations = create<RunningState>()((set) => ({
  running: new Map(),

  /**
   * Takes a message from the live channel.
   *
   * @param message - What the server sent.
   */
  apply: (message) => {
    if (message.type !== 'automation_event') {
      return;
    }

    const { automationId, payload } = message;

    set((state) => {
      const running = new Map(state.running);

      if (payload.kind === 'started') {
        running.set(automationId, { runId: payload.runId, since: new Date(payload.time) });
      } else if (running.get(automationId)?.runId === payload.runId) {
        running.delete(automationId);
      } else {
        // An older run of a parallel or queued automation finished: the newest still goes on.
        return state;
      }

      return { running };
    });
  },

  /** Forgets every run. */
  reset: () => {
    set({ running: new Map() });
  },
}));
