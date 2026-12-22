/**
 * What the editor does to a scene, each a new draft from the old: one setting changed on one block
 * or on several, a block added, moved to another domain, given another entity to stand for.
 *
 * Pure: the house comes in as what the caller looked up. A block keeps its id through every change
 * (`block-ids.ts`), which is what selection, Undo and the unsaved changes go by.
 */
import {
  inSendingOrder,
  isOffStep,
  sceneMemberKey,
  sceneSettingOf,
  type CommandStep,
  type SceneMember,
  type SceneSettingKey,
  type SceneTarget,
} from '@nebulahome/contracts';

import { blockIdOf, carryBlockId } from '@/lib/block-ids';
import { stableJson } from '@/lib/stable-json';
import { sceneMemberOf, type SceneDraft } from '@/library/scene-draft';

/**
 * What each block set before it was turned off, by what it stands for (`sceneMemberKey`): given back
 * when it is turned on again, and not to a block that stands for something else by then.
 */
export type KeptSteps = ReadonlyMap<string, readonly CommandStep[]>;

/**
 * The member a block is.
 *
 * @param draft - The scene.
 * @param id - The block.
 * @returns The member, or undefined when it is gone.
 */
export function memberById(draft: SceneDraft, id: string): SceneMember | undefined {
  return draft.members.find((member) => blockIdOf(member) === id);
}

/**
 * Changes some of a scene's members.
 *
 * @param draft - The scene.
 * @param ids - Which.
 * @param change - The new member from the old; null takes it out.
 * @returns The new scene; the same one when nothing changed.
 */
function changeMembers(
  draft: SceneDraft,
  ids: ReadonlySet<string>,
  change: (member: SceneMember, id: string) => SceneMember | null,
): SceneDraft {
  const members = draft.members.flatMap((member) => {
    const id = blockIdOf(member);
    const next = ids.has(id) ? change(member, id) : member;

    return next === null
      ? []
      : [stableJson(next) === stableJson(member) ? member : carryBlockId(member, next)];
  });
  const isSame =
    members.length === draft.members.length &&
    members.every((member, index) => member === draft.members[index]);

  return isSame ? draft : { ...draft, members };
}

/**
 * What of a member a setting takes the place of: itself, or the others of its group.
 *
 * @param step - A command.
 * @returns The group, or the setting.
 */
function slotOf(step: CommandStep): string | undefined {
  const setting = sceneSettingOf(step);

  return setting?.group ?? setting?.key;
}

/**
 * Sets one thing beside the others: in place of what set it before, alone when it is an off, and
 * with what was set before the off when it ends one.
 *
 * @param commands - What is set now.
 * @param step - What to set.
 * @param kept - What was set before it was turned off.
 * @returns The commands.
 */
export function withStep(
  commands: readonly CommandStep[],
  step: CommandStep,
  kept: readonly CommandStep[] = [],
): CommandStep[] {
  const slot = slotOf(step);
  const wasOff = commands.some((each) => isOffStep(each) && slotOf(each) === slot);
  const others = [...commands, ...(wasOff && !isOffStep(step) ? kept : [])].filter(
    (each, at, all) =>
      slotOf(each) !== slot && all.findIndex((other) => slotOf(other) === slotOf(each)) === at,
  );

  return inSendingOrder([...others, step]);
}

/**
 * Sets one thing on some blocks, and nothing else of theirs.
 *
 * @param draft - The scene.
 * @param ids - Which blocks.
 * @param step - What to set.
 * @param kept - What each set before it was turned off.
 * @returns The new scene.
 */
export function setStep(
  draft: SceneDraft,
  ids: ReadonlySet<string>,
  step: CommandStep,
  kept: KeptSteps,
): SceneDraft {
  return changeMembers(draft, ids, (member) =>
    sceneMemberOf(
      member.target,
      withStep(member.commands, step, kept.get(sceneMemberKey(member.target))),
    ),
  );
}

/**
 * Leaves one thing as it is on some blocks. The last one stays: a block that sets nothing is none.
 *
 * @param draft - The scene.
 * @param ids - Which blocks.
 * @param key - Which setting.
 * @returns The new scene.
 */
export function dropStep(
  draft: SceneDraft,
  ids: ReadonlySet<string>,
  key: SceneSettingKey,
): SceneDraft {
  return changeMembers(draft, ids, (member) => {
    const commands = member.commands.filter((step) => sceneSettingOf(step)?.key !== key);

    return commands.length === 0 ? member : { ...member, commands };
  });
}

/**
 * Sets everything of some blocks at once: as their entities are now.
 *
 * @param draft - The scene.
 * @param commandsOf - What to set on each, by block id; one with none keeps what it has.
 * @returns The new scene.
 */
export function setCommands(
  draft: SceneDraft,
  commandsOf: ReadonlyMap<string, readonly CommandStep[]>,
): SceneDraft {
  return changeMembers(draft, new Set(commandsOf.keys()), (member, id) => {
    const commands = commandsOf.get(id) ?? [];

    return commands.length === 0 ? member : sceneMemberOf(member.target, commands);
  });
}

/**
 * Takes some blocks out.
 *
 * @param draft - The scene.
 * @param ids - Which.
 * @returns The new scene.
 */
export function removeMembers(draft: SceneDraft, ids: ReadonlySet<string>): SceneDraft {
  return changeMembers(draft, ids, () => null);
}

/**
 * Adds members, those whose target the scene already has left out.
 *
 * @param draft - The scene.
 * @param members - What to add.
 * @returns The new scene.
 */
export function addMembers(draft: SceneDraft, members: readonly SceneMember[]): SceneDraft {
  const taken = new Set(draft.members.map((member) => sceneMemberKey(member.target)));
  const added = members.filter((member) => !taken.has(sceneMemberKey(member.target)));

  return added.length === 0 ? draft : { ...draft, members: [...draft.members, ...added] };
}

/**
 * Brings members in from a file: beside those here, one for the same target taking its place.
 *
 * @param draft - The scene.
 * @param members - The file's.
 * @returns The new scene.
 */
export function mergeMembers(draft: SceneDraft, members: readonly SceneMember[]): SceneDraft {
  const incoming = new Map(members.map((member) => [sceneMemberKey(member.target), member]));
  const kept = draft.members.map((member) => {
    const key = sceneMemberKey(member.target);
    const next = incoming.get(key);

    incoming.delete(key);

    return next === undefined ? member : carryBlockId(member, next);
  });

  return { ...draft, members: [...kept, ...incoming.values()] };
}

/**
 * Makes a block stand for something else: another domain of its room, other entities left out,
 * the entity somebody says a missing one is.
 *
 * @param draft - The scene.
 * @param id - The block.
 * @param target - What it stands for now.
 * @param commandsFor - What it sets there, given what it set.
 * @returns The new scene; the same one when another block already stands for that.
 */
export function retarget(
  draft: SceneDraft,
  id: string,
  target: SceneTarget,
  commandsFor: (commands: readonly CommandStep[]) => readonly CommandStep[] = (commands) =>
    commands,
): SceneDraft {
  const key = sceneMemberKey(target);
  const isTaken = draft.members.some(
    (member) => blockIdOf(member) !== id && sceneMemberKey(member.target) === key,
  );

  return isTaken
    ? draft
    : changeMembers(draft, new Set([id]), (member) =>
        sceneMemberOf(target, commandsFor(member.commands)),
      );
}
