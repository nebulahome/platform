/**
 * What a block sets when it is put in a scene, or made to stand for something else.
 *
 * An entity comes as it is now. A room, a floor or a tag comes for one kind of thing - the kind it
 * has most of, among those the scene does not already set there - at the first setting that kind
 * has: nothing says what the lights of a room are "now" when they are not all the same.
 */
import {
  sceneSettingOf,
  type CommandStep,
  type EntityView,
  type SceneMember,
  type SceneTarget,
  type TargetChoice,
  type TargetDomain,
} from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import { captureOf, sceneMemberOf, type SceneDraft } from '@/library/scene-draft';
import { domainOf } from '@/routes/library/scene-editor/scene-face';
import type { SceneHouse } from '@/routes/library/scene-editor/scene-house';
import { fitStepToEntity } from '@/routes/library/set-entity/cards';
import { newStep, settingsOf } from '@/routes/library/set-entity/setting-choices';
import { domainCounts } from '@/routes/library/targets/domain-field';
import { groupEntityOf } from '@/routes/library/targets/group-entity';

/** A room, a floor, the house or a tag, whatever kind of thing in it. */
type Place = Exclude<SceneTarget, { kind: 'entity' }>;

/**
 * Whether two targets are the same place.
 *
 * @param a - One.
 * @param b - The other.
 * @returns True for the same area or the same tag.
 */
function isSamePlace(a: SceneTarget, b: SceneTarget): boolean {
  return a.kind === 'area' && b.kind === 'area'
    ? a.areaKey === b.areaKey
    : a.kind === 'tag' && b.kind === 'tag' && a.tagKey === b.tagKey;
}

/**
 * The kinds of thing a scene already sets in a place.
 *
 * @param members - The scene's members.
 * @param place - The place.
 * @param except - A block not to count: the one being changed.
 * @returns The domains.
 */
export function domainsTaken(
  members: readonly SceneMember[],
  place: SceneTarget,
  except?: string,
): ReadonlySet<string> {
  return new Set(
    members.flatMap((member) =>
      member.target.kind !== 'entity' &&
      blockIdOf(member) !== except &&
      isSamePlace(member.target, place)
        ? [member.target.domain ?? '']
        : [],
    ),
  );
}

/**
 * The commands some entities keep of others: those they take, inside their own limits; the first
 * thing they can be told when that leaves none.
 *
 * @param commands - The commands.
 * @param entities - Who is to take them.
 * @param domain - What kind of thing they are.
 * @returns The commands; none for entities that take no setting.
 */
export function commandsFor(
  commands: readonly CommandStep[],
  entities: readonly EntityView[],
  domain: string,
): CommandStep[] {
  const common = groupEntityOf(entities, domain);
  const settings = settingsOf(common, entities);
  const kept = commands
    .filter((step) => {
      const key = sceneSettingOf(step)?.key;

      return key !== undefined && settings.includes(key);
    })
    .map((step) => fitStepToEntity(step, common));
  const [first] = settings;

  return kept.length > 0 || first === undefined ? kept : [newStep(first, common)];
}

/**
 * The members a choice in the picker adds.
 *
 * @param choice - What was chosen: entities, a place, a tag.
 * @param entities - The entities it holds that the scene can set.
 * @param draft - The scene.
 * @param house - The house.
 * @returns The members; none when the scene already sets every kind of thing there.
 */
export function membersFor(
  choice: TargetChoice,
  entities: readonly EntityView[],
  draft: SceneDraft,
  house: SceneHouse,
): SceneMember[] {
  if (choice.kind === 'entity' || choice.kind === 'entities') {
    return entities.flatMap((entity) => {
      const now = captureOf(entity, house.stateOf(entity));
      const commands = now.length > 0 ? now : commandsFor([], [entity], entity.domain);

      return commands.length === 0
        ? []
        : [sceneMemberOf({ kind: 'entity', entityId: entity.entityId }, commands)];
    });
  }

  const place: Place =
    choice.kind === 'area'
      ? { kind: 'area', areaKey: choice.areaKey, exclude: [] }
      : { kind: 'tag', tagKey: choice.tagKey, exclude: [] };
  const taken = domainsTaken(draft.members, place);
  const domain = domainCounts(entities).find((each) => !taken.has(each.domain))?.domain;

  if (domain === undefined) {
    return [];
  }

  const commands = commandsFor(
    [],
    entities.filter((entity) => entity.domain === domain),
    domain,
  );

  const target: SceneTarget = { ...place, domain: domain as TargetDomain };

  return commands.length === 0 ? [] : [sceneMemberOf(target, commands)];
}

/**
 * The commands a block keeps when it stands for something else; all of them for something that
 * takes nothing yet, a room with no such thing in it.
 *
 * @param target - What it stands for now.
 * @param house - The house.
 * @returns The new commands from the old.
 */
export function refit(
  target: SceneTarget,
  house: SceneHouse,
): (commands: readonly CommandStep[]) => readonly CommandStep[] {
  return (commands) => {
    const next = commandsFor(commands, house.entitiesOf(target), domainOf(target, house));

    return next.length === 0 ? commands : next;
  };
}
