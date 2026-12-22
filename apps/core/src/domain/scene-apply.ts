/**
 * What applying a scene comes to: which entity is sent what, and how it went as a whole. The
 * sending itself, with its rollback, is the one a Set entity block uses (`fan-out.ts`).
 *
 * ARCHITECTURE.md §6.2. A member that stands for a room or a tag is every entity it holds now; an
 * entity two members stand for follows the closer one (`ownersOf`).
 */
import {
  inSendingOrder,
  ownersOf,
  sceneMemberKey,
  type SceneMember,
  type SceneRunResult,
  type TargetHouse,
} from '@nebulahome/contracts';

import type { FanOutMember, FanOutOutcome } from './fan-out.js';

/** One entity of a scene, and the member that sets it. */
export type SceneWork = FanOutMember & { readonly member: string };

/** What part of a scene to apply, and for whom. */
export type SceneWorkOptions = {
  /** The entity another is commanded as, when the two are linked. */
  readonly holderOf: (entityId: string) => string;

  /** Only the entities these members set, by key; all of them when not given. */
  readonly only?: ReadonlySet<string> | undefined;

  /** The entities whoever asks may command; all of them when not given. */
  readonly mayControl?: ReadonlySet<string> | undefined;
};

/**
 * Works out what to send each entity.
 *
 * @param members - The scene's members.
 * @param house - The house now.
 * @param options - See {@link SceneWorkOptions}.
 * @returns One entry for each entity, in the members' order; one that may not be commanded is
 *   refused, not left out, so whoever asked is told.
 */
export function sceneWork(
  members: readonly SceneMember[],
  house: TargetHouse,
  options: SceneWorkOptions,
): SceneWork[] {
  const { holderOf, only, mayControl } = options;

  return [...ownersOf(members, house, holderOf)].flatMap(([entityId, { target, commands }]) => {
    const member = sceneMemberKey(target);

    if (only !== undefined && !only.has(member)) {
      return [];
    }

    return [
      {
        entityId,
        member,
        commands: inSendingOrder(commands),
        ...(mayControl === undefined || mayControl.has(entityId)
          ? {}
          : { refusal: 'You may not control this entity' }),
      },
    ];
  });
}

/**
 * How a scene went as a whole.
 *
 * @param outcomes - How each entity fared.
 * @returns Applied when none failed; rolled back when what had changed was put back; failed when
 *   nothing took it; partial otherwise.
 */
export function sceneResultOf(outcomes: readonly Pick<FanOutOutcome, 'result'>[]): SceneRunResult {
  /**
   * Whether any entity fared so.
   *
   * @param result - How.
   * @returns True for at least one.
   */
  const has = (result: FanOutOutcome['result']): boolean =>
    outcomes.some((outcome) => outcome.result === result);

  if (!has('failed')) {
    return 'applied';
  }

  return has('rolled_back') ? 'rolled_back' : has('ok') ? 'partial' : 'failed';
}
