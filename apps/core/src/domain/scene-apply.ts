/**
 * Applying a scene, as a procedure over its members: what to send each one, in what order, and
 * what to put back when some fail and the scene asks for a rollback.
 *
 * ARCHITECTURE.md §6.2: snapshot the members, command them with a bounded concurrency, report
 * exactly which did not reach their target, and roll back the ones that did when the scene says
 * so - for lighting a half-applied scene is usually better than a rollback; for a security scene
 * it is not.
 *
 * Pure but for the rollback's own time limit: the commands go out through a port, and the state
 * before the apply is handed in, so the whole procedure is tested without a broker or a database.
 */
import {
  commandsForTargetState,
  type ApplySceneReply,
  type CapabilityName,
  type CapabilityState,
  type EntityId,
  type JsonObject,
  type OnFailure,
  type SceneSentCommand,
  type SceneSkip,
} from '@nebulahome/contracts';

import {
  FAN_OUT_CONCURRENCY,
  forEachConcurrently,
  rollBack,
  ROLLBACK_NO_STATE_ERROR,
  ROLLED_BACK_DETAIL,
  shortError,
} from './fan-out.js';

/** One member, with what it was before the apply. */
export type SceneApplyMember = {
  readonly entityId: EntityId;
  readonly targetState: CapabilityState;

  /** Its state before the apply, for a rollback. Undefined when it never reported. */
  readonly before: CapabilityState | undefined;
};

/** The scene, as the procedure needs it. */
export type SceneApplyPlan = {
  readonly sceneId: string;
  readonly onFailure: OnFailure;
  readonly members: readonly SceneApplyMember[];
};

/** What the procedure reaches the world through. */
export type SceneApplyPorts = {
  /**
   * Sends one command and resolves once it is accepted.
   *
   * @throws {Error} When it is refused or nobody answers.
   */
  readonly send: (
    entityId: EntityId,
    capability: CapabilityName,
    command: JsonObject,
  ) => Promise<void>;

  /** Whether the apply has run out of time or been abandoned; checked before each command. */
  readonly isOver: () => boolean;
};

/** How one member fared, filled in as the apply goes. */
type MemberOutcome = {
  readonly entityId: EntityId;
  ok: boolean;
  error: string | null;
  readonly sent: SceneSentCommand[];
};

/**
 * Applies a scene.
 *
 * @param plan - The scene and its members, with their states before.
 * @param skip - Members to leave alone, and why: the caller may not command them.
 * @param ports - How commands go out, and whether time is up.
 * @returns Per-member outcomes, with what was sent to each.
 */
export async function applyScenePlan(
  plan: SceneApplyPlan,
  skip: readonly SceneSkip[],
  ports: SceneApplyPorts,
): Promise<ApplySceneReply> {
  const skipped = new Map(skip.map((entry) => [entry.entityId, entry.reason]));
  const outcomes: MemberOutcome[] = plan.members.map((member) => ({
    entityId: member.entityId,
    ok: false,
    error: null,
    sent: [],
  }));

  /**
   * Sends one member its commands, in order.
   *
   * @param outcome - Where to record what was sent.
   * @param commands - What to send.
   * @param isOver - Whether time is up, checked before each command.
   * @throws {Error} When time is up before a command, or one is refused.
   */
  const send = async (
    outcome: MemberOutcome,
    commands: readonly { capability: CapabilityName; command: JsonObject }[],
    isOver: () => boolean,
  ): Promise<void> => {
    for (const entry of commands) {
      if (isOver()) {
        throw new Error('The scene ran out of time');
      }

      // Sequential per entity on purpose: a colour after a level, not both at once.
      // eslint-disable-next-line no-await-in-loop -- see above
      await ports.send(outcome.entityId, entry.capability, entry.command);
      outcome.sent.push({ capability: entry.capability, command: entry.command });
    }
  };

  await forEachConcurrently(plan.members, FAN_OUT_CONCURRENCY, async (member, index) => {
    const outcome = outcomes[index];

    if (outcome === undefined) {
      return;
    }

    const reason = skipped.get(member.entityId);

    if (reason !== undefined) {
      outcome.error = reason;

      return;
    }

    const commands = commandsForTargetState(member.targetState);

    if (commands.length === 0) {
      outcome.error = 'Nothing in its target state can be commanded';

      return;
    }

    try {
      await send(outcome, commands, ports.isOver);
      outcome.ok = true;
    } catch (error: unknown) {
      outcome.error = shortError(error);
    }
  });

  if (plan.onFailure === 'rollback' && outcomes.some((outcome) => !outcome.ok)) {
    const outcomesByEntity = new Map(outcomes.map((outcome) => [outcome.entityId, outcome]));
    // A member is put back once any command reached it: one whose second command failed has
    // still changed.
    const toRollBack = plan.members.flatMap((member, index) => {
      const outcome = outcomes[index];

      if (outcome === undefined || outcome.sent.length === 0) {
        return [];
      }

      return [{ entityId: member.entityId, before: member.before, touched: member.targetState }];
    });
    const rollbackResults = await rollBack(toRollBack, async (entityId, capability, command) => {
      await ports.send(entityId, capability, command);
      outcomesByEntity.get(entityId)?.sent.push({ capability, command });
    });

    for (const [entityId, result] of rollbackResults) {
      const outcome = outcomesByEntity.get(entityId);

      if (outcome === undefined) {
        continue;
      }

      const wasOk = outcome.ok;

      outcome.ok = false;

      if (result.ok) {
        outcome.error = wasOk ? ROLLED_BACK_DETAIL : outcome.error;
      } else if (result.error === ROLLBACK_NO_STATE_ERROR) {
        // A member that failed keeps saying why.
        outcome.error = wasOk ? result.error : outcome.error;
      } else {
        outcome.error = result.error ?? outcome.error;
      }
    }
  }

  const applied = outcomes.filter((outcome) => outcome.ok).length;

  return {
    sceneId: plan.sceneId,
    applied,
    failed: outcomes.length - applied,
    members: outcomes.map((outcome) => ({
      entityId: outcome.entityId,
      ok: outcome.ok,
      error: outcome.error,
      sent: outcome.sent,
    })),
  };
}
