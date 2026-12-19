/**
 * Shared fan-out helpers for commanding multiple entities with bounded concurrency and rolling
 * back members that were already touched when a partial failure asks for rollback.
 */
import {
  commandsForTargetState,
  restoreStateFor,
  type CapabilityName,
  type CapabilityState,
  type EntityId,
  type JsonObject,
} from '@nebulahome/contracts';

/** How many members are commanded at once. */
export const FAN_OUT_CONCURRENCY = 4;

/** How long a rollback may take, counted from when it starts. */
export const ROLLBACK_MS = 10_000;

/** Message recorded when a member is restored after another member failed. */
export const ROLLED_BACK_DETAIL = 'Rolled back after partial failure';

/** Message recorded when a member has no earlier state to restore during rollback. */
export const ROLLBACK_NO_STATE_ERROR = 'Could not roll back: no earlier state to return to';

/** One member to roll back after at least one command reached it. */
export type RollbackMember = {
  readonly entityId: EntityId;
  readonly before: CapabilityState | undefined;
  readonly touched: CapabilityState;
};

/** Outcome of rolling back one member. */
export type RollbackOutcome = {
  readonly ok: boolean;
  readonly error?: string;
};

/**
 * A short sentence for a failed command, fit for a result field rather than a log line.
 *
 * @param error - What was thrown.
 * @returns The message.
 */
export function shortError(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : 'Command failed';
}

/**
 * Runs a job over every item, a few at a time.
 *
 * @param items - What to work through.
 * @param concurrency - How many at once.
 * @param job - What to do with each, given its index.
 */
export async function forEachConcurrently<T>(
  items: readonly T[],
  concurrency: number,
  job: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;

  /** Takes items until there are none left. */
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      const item = items[index];

      next += 1;

      if (item !== undefined) {
        // One after another on purpose: this worker is one lane of a few.
        // eslint-disable-next-line no-await-in-loop -- see above
        await job(item, index);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

/**
 * Restores every touched member toward its earlier state within {@link ROLLBACK_MS}.
 *
 * @param members - Members that received at least one command.
 * @param send - Sends one restore command.
 * @returns Rollback outcome per member entity id.
 */
export async function rollBack(
  members: readonly RollbackMember[],
  send: (entityId: EntityId, capability: CapabilityName, command: JsonObject) => Promise<void>,
): Promise<Map<EntityId, RollbackOutcome>> {
  const results = new Map<EntityId, RollbackOutcome>();
  const rollbackEnds = Date.now() + ROLLBACK_MS;

  await forEachConcurrently(members, FAN_OUT_CONCURRENCY, async (member) => {
    const restore =
      member.before === undefined ? {} : restoreStateFor(member.before, member.touched);
    const commands = commandsForTargetState(restore);

    if (commands.length === 0) {
      results.set(member.entityId, { ok: false, error: ROLLBACK_NO_STATE_ERROR });

      return;
    }

    try {
      for (const entry of commands) {
        if (Date.now() > rollbackEnds) {
          throw new Error('Rollback ran out of time');
        }

        // Sequential per entity on purpose: restore in command order.
        // eslint-disable-next-line no-await-in-loop -- see above
        await send(member.entityId, entry.capability, entry.command);
      }

      results.set(member.entityId, { ok: true });
    } catch (error: unknown) {
      results.set(member.entityId, {
        ok: false,
        error: `Rollback failed: ${shortError(error)}`,
      });
    }
  });

  return results;
}
