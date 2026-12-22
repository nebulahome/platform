/**
 * What a block of a scene is called and drawn as: an entity by its device and its own name, a
 * room, a floor or a tag by its own, something the house does not have by its address.
 */
import type { EntityView, SceneMember, SceneTarget } from '@nebulahome/contracts';

import { entityTitle } from '@/dashboard/entity-title';
import { translate } from '@/i18n/messages';
import { ROOM_ICON_FALLBACK } from '@/lib/room-icons';
import { TAG_ICON_FALLBACK } from '@/lib/tag-icons';
import { entityKindOf, type EntityKind } from '@/library/entity-kind';
import type { SceneHouse } from '@/routes/library/scene-editor/scene-house';
import { upperFirst } from '@/routes/library/set-entity/cards';
import { groupEntityOf } from '@/routes/library/targets/group-entity';
import { domainLabel, domainNoun } from '@/routes/library/targets/target-words';

/** What a block is called and drawn as. */
export type SceneFace = {
  readonly name: string;

  /** Where it is and what it is: "Living room · Light", "Floor · Lights". */
  readonly kicker: string;

  /** Its glyph, and its icon's id in the catalogue. */
  readonly kind: EntityKind;
  readonly iconId: string | null;

  /** Whether it stands for a room, a floor, the house or a tag. */
  readonly isGroup: boolean;

  /** Whether what it names is not in the house: its name is its address. */
  readonly isMissing: boolean;
};

/**
 * What kind of thing a block sets.
 *
 * @param target - What it stands for.
 * @param house - The house.
 * @returns The domain: the entity's own, or what its address says when it is gone.
 */
export function domainOf(target: SceneTarget, house: Pick<SceneHouse, 'entityOf'>): string {
  return target.kind === 'entity'
    ? (house.entityOf(target.entityId)?.domain ?? target.entityId.split('.')[0] ?? '')
    : (target.domain ?? '');
}

/**
 * What an entity is called where it stands on its own: its device, then itself.
 *
 * @param entity - The entity.
 * @param house - The house.
 * @returns The name.
 */
export function entityName(entity: EntityView, house: Pick<SceneHouse, 'deviceOf'>): string {
  return entityTitle(entity.name, house.deviceOf(entity)?.name);
}

/**
 * Words joined with a dot, the empty ones left out.
 *
 * @param words - The words.
 * @returns "Living room · Light".
 */
function dotted(words: readonly (string | null | undefined)[]): string {
  return words.filter((word) => word !== null && word !== undefined && word !== '').join(' · ');
}

/**
 * How a block is called and drawn.
 *
 * @param target - What it stands for.
 * @param house - The house.
 * @returns See {@link SceneFace}.
 */
export function faceOf(target: SceneTarget, house: SceneHouse): SceneFace {
  const domain = domainOf(target, house);
  const kinds = domainLabel(domain);

  /**
   * The face of something the house does not have.
   *
   * @param name - Its address or its key.
   * @param isGroup - Whether it was a room or a tag.
   * @returns The face.
   */
  const missing = (name: string, isGroup: boolean): SceneFace => ({
    name,
    kicker: dotted([translate('sceneEditor.missing.kicker', 'Missing'), kinds]),
    kind: { label: kinds, icon: 'unlink-2', tone: 'derived' },
    iconId: null,
    isGroup,
    isMissing: true,
  });

  if (target.kind === 'entity') {
    const entity = house.entityOf(target.entityId);

    if (entity === undefined) {
      return missing(target.entityId, false);
    }

    const areaKey = entity.areaKey ?? house.deviceOf(entity)?.areaKey ?? null;

    return {
      name: entityName(entity, house),
      kicker: dotted([
        entity.areaName ?? (areaKey === null ? null : house.areaOf(areaKey)?.name),
        upperFirst(domainNoun(domain, 1)),
      ]),
      kind: entityKindOf(entity),
      iconId: entity.icon,
      isGroup: false,
      isMissing: false,
    };
  }

  if (target.kind === 'tag') {
    const tag = house.tagOf(target.tagKey);

    return tag === undefined
      ? missing(target.tagKey, true)
      : {
          name: tag.name,
          kicker: dotted([translate('sceneEditor.place.tag', 'Tag'), kinds]),
          kind: { label: kinds, icon: TAG_ICON_FALLBACK, tone: 'derived' },
          iconId: tag.icon,
          isGroup: true,
          isMissing: false,
        };
  }

  const area = house.areaOf(target.areaKey);

  if (area === undefined) {
    return missing(target.areaKey, true);
  }

  if (area.kind === 'house') {
    return {
      name: translate('targets.field.wholeHouse', 'Whole house'),
      kicker: kinds,
      kind: { label: kinds, icon: 'house', tone: 'derived' },
      iconId: null,
      isGroup: true,
      isMissing: false,
    };
  }

  const isFloor = area.kind === 'floor';

  return {
    name: area.name,
    kicker: dotted([
      isFloor
        ? translate('sceneEditor.place.floor', 'Floor')
        : translate('sceneEditor.place.room', 'Room'),
      kinds,
    ]),
    kind: { label: kinds, icon: isFloor ? 'layers' : ROOM_ICON_FALLBACK, tone: 'derived' },
    iconId: area.icon,
    isGroup: true,
    isMissing: false,
  };
}

/** What a block's settings are read against when it stands for nothing in the house. */
export type Subject = Pick<EntityView, 'capabilities' | 'domain'>;

/**
 * What the settings of some blocks are read against: an entity's own limits, or those all the
 * entities they stand for have in common.
 *
 * @param members - The blocks.
 * @param house - The house.
 * @returns The entity, or the common one; undefined when they stand for nothing.
 */
export function commonEntityOf(
  members: readonly Pick<SceneMember, 'target'>[],
  house: SceneHouse,
): EntityView | undefined {
  const [first] = members;

  return first === undefined
    ? undefined
    : groupEntityOf(
        members.flatMap((member) => house.entitiesOf(member.target)),
        domainOf(first.target, house),
      );
}
