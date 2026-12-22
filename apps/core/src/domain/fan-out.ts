/**
 * Shared fan-out helpers for commanding multiple entities with bounded concurrency and rolling
 * back members that were already touched when a partial failure asks for rollback.
 */
import {
  commandNameOf,
  restoreCommandsFor,
  type CapabilityName,
  type CapabilityState,
  type CommandStep,
  type JsonObject,
  type OnFailure,
} from '@nebulahome/contracts';

/** How many members are commanded at once. */
const FAN_OUT_CONCURRENCY = 4;

/** How long a rollback may take, counted from when it starts. */
const ROLLBACK_MS = 10_000;

/** Message recorded when a member is restored after another member failed. */
const ROLLED_BACK_DETAIL = 'Rolled back after partial failure';

/** Message recorded when a member has no earlier state to restore during rollback. */
const ROLLBACK_NO_STATE_ERROR = 'Could not roll back: no earlier state to return to';

/** One entity to command. */
export type FanOutMember = {
  readonly entityId: string;

  /** What to send it, in order; what it cannot do is left out. */
  readonly commands: readonly CommandStep[];

  /** Why it is not to be commanded at all: missing, or not allowed. It counts as failed. */
  readonly refusal?: string;
};

/** How one entity fared. */
export type FanOutOutcome = {
  readonly entityId: string;

  /** `skipped` when it can do nothing it was to be sent. */
  readonly result: 'ok' | 'failed' | 'skipped' | 'rolled_back';
  readonly detail?: string;
  readonly error?: string;

  /** What it was sent and took, a rollback's commands included. */
  readonly sent: readonly CommandStep[];
};

/** What sending reaches the house through. */
export type FanOutPorts = {
  /** Capabilities registered for an entity, or undefined when it is not registered. */
  readonly capabilitiesOf: (entityId: string) => ReadonlySet<string> | undefined;

  /** The limits it declared for one of them. */
  readonly paramsOf: (entityId: string, capability: CapabilityName) => JsonObject | undefined;

  /** Its live state, for a rollback; undefined when it never reported. */
  readonly snapshot: (entityId: string) => CapabilityState | undefined;

  /**
   * Sends one command and resolves once it is accepted. `undoing` comes with a rollback's commands
   * alone: it aborts when the rollback's own time is up, and whatever ended the sending before it
   * does not hold them back.
   */
  readonly send: (entityId: string, step: CommandStep, undoing?: AbortSignal) => Promise<void>;

  /** Called before a refusal is noted; throws to abandon everything. */
  readonly onRefused?: () => void;
};

/** One entity as the sending goes. */
type Work = {
  readonly member: FanOutMember;
  readonly before: CapabilityState | undefined;
  readonly sent: CommandStep[];
  result: FanOutOutcome['result'];
  detail?: string;
  error?: string;
};

/** Outcome of rolling back one member. */
type RollbackOutcome = {
  readonly ok: boolean;
  readonly error?: string;
};

/**
 * A short sentence for a failed command, fit for a result field rather than a log line.
 *
 * @param error - What was thrown.
 * @returns The message.
 */
function shortError(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : 'Command failed';
}

/**
 * Runs a job over every item, a few at a time.
 *
 * @param items - What to work through.
 * @param concurrency - How many at once.
 * @param job - What to do with each, given its index.
 */
async function forEachConcurrently<T>(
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
 * Puts entities back as they were, within {@link ROLLBACK_MS}: what was sent to them undone, and
 * nothing else of theirs touched.
 *
 * @param work - The entities at least one command reached.
 * @param ports - How commands go out.
 * @returns How it went, by entity.
 */
async function rollBack(
  work: readonly Work[],
  ports: FanOutPorts,
): Promise<Map<Work, RollbackOutcome>> {
  const results = new Map<Work, RollbackOutcome>();
  const undoing = AbortSignal.timeout(ROLLBACK_MS);

  await forEachConcurrently(work, FAN_OUT_CONCURRENCY, async (entry) => {
    const { entityId } = entry.member;
    const commands = restoreCommandsFor(entry.before ?? {}, [...entry.sent], (capability) =>
      ports.paramsOf(entityId, capability),
    );

    if (commands.length === 0) {
      results.set(entry, { ok: false, error: ROLLBACK_NO_STATE_ERROR });

      return;
    }

    try {
      for (const step of commands) {
        if (undoing.aborted) {
          throw new Error('Rollback ran out of time');
        }

        // Sequential per entity on purpose: restore in command order.
        // eslint-disable-next-line no-await-in-loop -- see above
        await ports.send(entityId, step, undoing);
        entry.sent.push(step);
      }

      results.set(entry, { ok: true });
    } catch (error: unknown) {
      results.set(entry, { ok: false, error: `Rollback failed: ${shortError(error)}` });
    }
  });

  return results;
}

/**
 * Commands many entities at once, a few at a time, each its own commands in order; and, when one
 * fails and it is to be all or nothing, puts back those that changed. The one way `core` sends to
 * several: a Set entity block and a scene both go through here.
 *
 * @param members - The entities, and what to send each.
 * @param onFailure - What becomes of the others when one fails.
 * @param ports - What sending reaches the house through.
 * @returns How each fared, in the order given.
 */
export async function sendToMembers(
  members: readonly FanOutMember[],
  onFailure: OnFailure,
  ports: FanOutPorts,
): Promise<FanOutOutcome[]> {
  // Every state is read before the first command goes out: one entity may move another.
  const work = members.map((member): Work => ({
    member,
    before:
      onFailure === 'rollback' && member.refusal === undefined
        ? ports.snapshot(member.entityId)
        : undefined,
    sent: [],
    result: 'ok',
  }));

  await forEachConcurrently(work, FAN_OUT_CONCURRENCY, async (entry) => {
    const { entityId, commands, refusal } = entry.member;

    if (refusal !== undefined) {
      entry.result = 'failed';
      entry.error = refusal;

      return;
    }

    const capabilities = ports.capabilitiesOf(entityId);

    if (capabilities === undefined) {
      entry.result = 'failed';
      entry.error = 'Entity is not registered';

      return;
    }

    const applicable = commands.filter((step) => capabilities.has(step.capability));
    const lacked = [
      ...new Set(
        commands
          .filter((step) => !capabilities.has(step.capability))
          .map((step) => step.capability),
      ),
    ];

    if (applicable.length === 0) {
      entry.result = 'skipped';
      entry.detail = `lacks ${lacked.join(', ')}`;

      return;
    }

    /**
     * What it was sent so far, in words.
     *
     * @returns `sent turn_on, set_level`.
     */
    const sentWords = (): string =>
      `sent ${entry.sent.map((step) => commandNameOf(step.params) || 'a command').join(', ')}`;

    for (const step of applicable) {
      try {
        // One after the other per entity; the first refused ends that member.
        // eslint-disable-next-line no-await-in-loop -- each waits for the one before it
        await ports.send(entityId, step);
      } catch (error: unknown) {
        ports.onRefused?.();
        entry.result = 'failed';
        entry.error = `${commandNameOf(step.params) || 'a command'}: ${shortError(error)}`;

        if (entry.sent.length > 0) {
          entry.detail = sentWords();
        }

        return;
      }

      entry.sent.push(step);
    }

    entry.detail = lacked.length === 0 ? sentWords() : `${sentWords()}; lacks ${lacked.join(', ')}`;
  });

  if (onFailure === 'rollback' && work.some((entry) => entry.result === 'failed')) {
    const results = await rollBack(
      work.filter((entry) => entry.sent.length > 0),
      ports,
    );

    for (const [entry, result] of results) {
      if (entry.result === 'ok') {
        if (result.ok) {
          entry.result = 'rolled_back';
          entry.detail = ROLLED_BACK_DETAIL;
        } else if (result.error !== undefined) {
          entry.error = result.error;
        }
      } else {
        // It keeps saying why it failed; that it was put back is a note beside it.
        const note = result.ok ? ROLLED_BACK_DETAIL : result.error;

        if (note !== undefined) {
          entry.detail = entry.detail === undefined ? note : `${entry.detail}; ${note}`;
        }
      }
    }
  }

  return work.map(({ member, result, detail, error, sent }) => ({
    entityId: member.entityId,
    result,
    ...(detail === undefined ? {} : { detail: detail.slice(0, 200) }),
    ...(error === undefined ? {} : { error: error.slice(0, 500) }),
    sent,
  }));
}
