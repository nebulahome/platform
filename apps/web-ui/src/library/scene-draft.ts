/**
 * A scene as the editor writes it, and what an entity gives to one: "as it is now".
 *
 * The members are the contract's own, so what is on the page is what is saved. A member has no id
 * in it: the editor gives it one beside it (`block-ids.ts`), carried over by what it stands for
 * when the server or the code hands the members back as new objects.
 */
import {
  captureCommands,
  sceneMemberKey,
  type CapabilityState,
  type CommandStep,
  type EntityView,
  type OnFailure,
  type ParamsOf,
  type SceneMember,
  type SceneSettingKey,
  type SceneTarget,
  type SceneView,
} from '@nebulahome/contracts';

import { carryBlockId } from '@/lib/block-ids';

/** A scene being written. */
export type SceneDraft = {
  /** Empty until its first save makes one from the name. */
  readonly key: string;
  readonly name: string;
  readonly icon: string | null;
  readonly areaKey: string | null;
  readonly onFailure: OnFailure;
  readonly members: readonly SceneMember[];
};

/**
 * A new scene, with nothing in it.
 *
 * @param name - What it is called until it is named.
 * @returns The draft.
 */
export function newSceneDraft(name: string): SceneDraft {
  return { key: '', name, icon: null, areaKey: null, onFailure: 'partial', members: [] };
}

/**
 * A saved scene, to edit.
 *
 * @param scene - The scene.
 * @returns The draft.
 */
export function draftFromScene(
  scene: Pick<SceneView, 'key' | 'name' | 'icon' | 'areaKey' | 'onFailure' | 'members'>,
): SceneDraft {
  const { key, name, icon, areaKey, onFailure, members } = scene;

  return { key, name, icon, areaKey, onFailure, members };
}

/**
 * Hands members that came back as new objects the ids of those they were, by what they stand for.
 *
 * @param before - The members as the editor had them.
 * @param after - The same members, from the server or from code.
 * @returns The new ones, each the same block to the editor.
 */
export function carryMemberIds(
  before: readonly SceneMember[],
  after: readonly SceneMember[],
): readonly SceneMember[] {
  const byKey = new Map(before.map((member) => [sceneMemberKey(member.target), member]));

  return after.map((member) => {
    const same = byKey.get(sceneMemberKey(member.target));

    return same === undefined ? member : carryBlockId(same, member);
  });
}

/**
 * A member that sets something on a target. The commands come from the setting table or the
 * cards, whose words a capability always takes.
 *
 * @param target - What it stands for.
 * @param commands - What it sets.
 * @returns The member.
 */
export function sceneMemberOf(target: SceneTarget, commands: readonly CommandStep[]): SceneMember {
  return { target, commands: commands as SceneMember['commands'] };
}

/**
 * An entity's limits, as the setting table asks for them.
 *
 * @param entity - The entity.
 * @returns Finds the params it declared for a capability.
 */
export function limitsOf(entity: Pick<EntityView, 'capabilities'>): ParamsOf {
  return (capability) =>
    entity.capabilities.find((entry) => entry.capability === capability)?.params;
}

/**
 * The commands that bring an entity to how it is now.
 *
 * @param entity - The entity.
 * @param state - Its state now.
 * @param also - Settings to take besides the usual ones.
 * @returns The commands; none for one that reports nothing a scene can set.
 */
export function captureOf(
  entity: EntityView,
  state: CapabilityState,
  also?: ReadonlySet<SceneSettingKey>,
): CommandStep[] {
  return captureCommands(state, limitsOf(entity), also);
}
