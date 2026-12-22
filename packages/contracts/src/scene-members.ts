/**
 * What a scene is made of: members, each a target and what to set on it, like a Set entity block
 * of an automation.
 *
 * A member stands for one entity, or for every entity of one domain in a room, on a floor, in the
 * house or under a tag. The commands are those that leave an entity in a known state
 * (`scene-commands.ts`), so a scene says how things end up, not what happens to them.
 */
import { z } from 'zod';

import { commandStepSchema, MAX_COMMANDS_PER_BLOCK } from './automation-actions.js';
import { referencesOfTarget, type References } from './automation-walk.js';
import { commandNameOf, isOffStep, sceneSettingOf } from './scene-commands.js';
import { actingTargetSchema, membersOf, type TargetHouse } from './target.js';

/** The most members a scene holds. */
export const MAX_SCENE_MEMBERS = 200;

/** The most entities a scene sets, its rooms and tags resolved. */
export const MAX_SCENE_ENTITIES = 512;

/** What a member stands for: an entity, a place or a tag. Several entities are several members. */
export const sceneTargetSchema = actingTargetSchema.refine((target) => target.kind !== 'entities', {
  message: 'A scene names each entity on its own',
});

/** One thing a scene sets. */
export const sceneMemberSchema = z
  .strictObject({
    target: sceneTargetSchema,
    commands: z.array(commandStepSchema).min(1).max(MAX_COMMANDS_PER_BLOCK),
  })
  .superRefine((member, context) => {
    const seen = new Set<string>();

    /**
     * Refuses one of the member's commands.
     *
     * @param index - Which.
     * @param message - Why.
     */
    const refuse = (index: number, message: string): void => {
      context.addIssue({ code: 'custom', path: ['commands', index], message });
    };

    member.commands.forEach((step, index) => {
      const setting = sceneSettingOf(step);
      const name = commandNameOf(step.params);

      if (setting === undefined) {
        refuse(index, `A scene says how things end up, and ${name} does not`);

        return;
      }

      if (step.params['code'] !== undefined) {
        // It would be kept in clear, for anybody who may read the scene.
        refuse(index, 'A scene does not keep a lock’s code');
      }

      const slot = setting.group ?? setting.key;

      if (seen.has(slot)) {
        refuse(index, `${name} is one too many: another command here sets the same thing`);
      }

      seen.add(slot);
    });

    // Anything sent after an off would turn most devices straight back on. Switched off counts
    // before a mode that is off, whichever comes first.
    const off =
      member.commands.find((step) => step.capability === 'on_off' && isOffStep(step)) ??
      member.commands.find(isOffStep);

    member.commands.forEach((step, index) => {
      if (
        off !== undefined &&
        step !== off &&
        (off.capability === 'on_off' || step.capability === off.capability)
      ) {
        refuse(index, 'An entity to be off takes nothing else');
      }
    });
  });

/** One thing a scene sets. */
export type SceneMember = z.output<typeof sceneMemberSchema>;

/** What a member of a scene stands for. */
export type SceneTarget = SceneMember['target'];

/**
 * What a member stands for, as one word: `light.kitchen`, `area:living_room:light`,
 * `tag:cinema:light`. No two members of a scene have the same.
 *
 * @param target - The member's target.
 * @returns Its key.
 */
export function sceneMemberKey(target: SceneTarget): string {
  switch (target.kind) {
    case 'entity': {
      return target.entityId;
    }
    case 'area': {
      return `area:${target.areaKey}:${target.domain ?? ''}`;
    }
    case 'tag': {
      return `tag:${target.tagKey}:${target.domain ?? ''}`;
    }
  }
}

/** Everything a scene sets; no target twice. */
export const sceneMembersSchema = z
  .array(sceneMemberSchema)
  .max(MAX_SCENE_MEMBERS)
  .superRefine((members, context) => {
    const seen = new Set<string>();

    members.forEach((member, index) => {
      const key = sceneMemberKey(member.target);

      if (seen.has(key)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'target'],
          message: `${key} is in the scene twice`,
        });
      }

      seen.add(key);
    });
  });

/**
 * Every entity, area and tag a scene names, each once.
 *
 * @param members - Its members.
 * @returns The references.
 */
export function referencesOfScene(members: readonly Pick<SceneMember, 'target'>[]): References {
  const all = members.map((member) => referencesOfTarget(member.target));

  return {
    entityIds: new Set(all.flatMap((each) => [...each.entityIds])),
    areaKeys: new Set(all.flatMap((each) => [...each.areaKeys])),
    tagKeys: new Set(all.flatMap((each) => [...each.tagKeys])),
  };
}

/**
 * Which member sets each entity of a scene.
 *
 * An entity two members stand for follows the closer one: its own, then the group with fewer
 * entities, then the one that comes first. The groups are resolved against the house as it is.
 *
 * @param members - The scene's members.
 * @param house - The house.
 * @param holderOf - The entity another is commanded as, when the two are linked; itself when not
 *   given.
 * @returns The member of each entity, in the members' order.
 */
export function ownersOf<TMember extends Pick<SceneMember, 'target'>>(
  members: readonly TMember[],
  house: TargetHouse,
  holderOf: (entityId: string) => string = (entityId) => entityId,
): Map<string, TMember> {
  const claims = members.map((member) => {
    const entityIds = membersOf(member.target, house).map(holderOf);

    return { member, entityIds, size: member.target.kind === 'entity' ? 0 : entityIds.length };
  });
  const closest = new Map<string, (typeof claims)[number]>();

  for (const claim of claims) {
    for (const entityId of claim.entityIds) {
      const other = closest.get(entityId);

      if (other === undefined || claim.size < other.size) {
        closest.set(entityId, claim);
      }
    }
  }

  const owners = new Map<string, TMember>();

  for (const claim of claims) {
    for (const entityId of claim.entityIds) {
      if (closest.get(entityId) === claim) {
        owners.set(entityId, claim.member);
      }
    }
  }

  return owners;
}
