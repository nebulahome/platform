/**
 * What an imported file names that this house does not have, and pointing it at what it does.
 *
 * Entities, areas, and tags are listed once however often the file names them. Entities carry the
 * capabilities a command or scene member requires so the picker offers only entities that work.
 * Pointing swaps references across targets, time `at`, expression variables, and plain fields.
 */
import {
  automationDefinitionSchema,
  forEachBlock,
  missingOf,
  referencesOfDefinition,
  renameReferences as renameDocumentReferences,
  type AutomationDefinition,
  type CapabilityName,
  type EntityView,
  type JsonObject,
  type ReferenceChecks,
  type ReferenceRenames,
  type Target,
} from '@nebulahome/contracts';

import type { ImportedAutomation, ImportedScene } from '@/library/ha-import';
import { resolveTargetState } from '@/library/scene-target-state';

/** One entity address an import names that the house does not have. */
export type MissingEntity = {
  readonly entityId: string;

  /** How many blocks or members name it. */
  readonly uses: number;

  /** What it has to be able to do, when the file says. */
  readonly capabilities: readonly CapabilityName[];

  /** What it stands for where the file came from: a Home Assistant device, an area. */
  readonly hint?: string;
};

/** One area or tag key an import names that the house does not have. */
export type MissingKey = {
  readonly key: string;

  /** How many blocks name it. */
  readonly uses: number;

  /** What it stands for where the file came from. */
  readonly hint?: string;
};

/** Missing entity, area, and tag references gathered from imported automations or scenes. */
export type MissingReferences = {
  readonly entities: readonly MissingEntity[];
  readonly areas: readonly MissingKey[];
  readonly tags: readonly MissingKey[];
};

/** Counts entity addresses, area keys, and tag keys as they are met. */
class Tally {
  readonly #entities = new Map<string, { uses: number; capabilities: Set<CapabilityName> }>();
  readonly #areas = new Map<string, number>();
  readonly #tags = new Map<string, number>();

  /**
   * Counts one entity use.
   *
   * @param entityId - The address.
   * @param capabilities - What this use needs of it.
   */
  public addEntity(entityId: string, capabilities: readonly CapabilityName[] = []): void {
    if (entityId === '') {
      return;
    }

    const entry = this.#entities.get(entityId) ?? { uses: 0, capabilities: new Set() };

    entry.uses += 1;

    for (const capability of capabilities) {
      entry.capabilities.add(capability);
    }

    this.#entities.set(entityId, entry);
  }

  /**
   * Counts one area key use.
   *
   * @param areaKey - The area key.
   */
  public addArea(areaKey: string): void {
    if (areaKey === '') {
      return;
    }

    this.#areas.set(areaKey, (this.#areas.get(areaKey) ?? 0) + 1);
  }

  /**
   * Counts one tag key use.
   *
   * @param tagKey - The tag key.
   */
  public addTag(tagKey: string): void {
    if (tagKey === '') {
      return;
    }

    this.#tags.set(tagKey, (this.#tags.get(tagKey) ?? 0) + 1);
  }

  /**
   * Records an entity, area, or tag only if it was not already tallied from block traversal.
   *
   * @param kind - Which bucket to ensure.
   * @param id - Entity id or key.
   */
  public ensure(kind: 'entity' | 'area' | 'tag', id: string): void {
    if (id === '') {
      return;
    }

    if (kind === 'entity' && !this.#entities.has(id)) {
      this.#entities.set(id, { uses: 1, capabilities: new Set() });
    } else if (kind === 'area' && !this.#areas.has(id)) {
      this.#areas.set(id, 1);
    } else if (kind === 'tag' && !this.#tags.has(id)) {
      this.#tags.set(id, 1);
    }
  }

  /**
   * Records references carried by a target, attaching capabilities for explicit command targets.
   *
   * @param target - The target object.
   * @param capabilities - Command capabilities required of explicit entity ids.
   */
  public addTarget(target: Target, capabilities: readonly CapabilityName[] = []): void {
    switch (target.kind) {
      case 'entity':
        this.addEntity(target.entityId, capabilities);
        break;
      case 'entities':
        for (const entityId of target.entityIds) {
          this.addEntity(entityId, capabilities);
        }
        break;
      case 'area':
        this.addArea(target.areaKey);
        break;
      case 'tag':
        this.addTag(target.tagKey);
        break;
    }
  }

  /**
   * Returns missing entities, areas, and tags in the order first met.
   *
   * @param has - Predicates checking whether each id or key exists in the house.
   * @returns The missing references.
   */
  public missing(has: ReferenceChecks): MissingReferences {
    return {
      entities: [...this.#entities]
        .filter(([entityId]) => !has.entity(entityId))
        .map(([entityId, entry]) => ({
          entityId,
          uses: entry.uses,
          capabilities: [...entry.capabilities],
        })),
      areas: [...this.#areas]
        .filter(([key]) => !has.area(key))
        .map(([key, uses]) => ({ key, uses })),
      tags: [...this.#tags].filter(([key]) => !has.tag(key)).map(([key, uses]) => ({ key, uses })),
    };
  }
}

/**
 * The entities, areas, and tags imported automations name that the house does not have.
 *
 * @param items - The automations.
 * @param has - Predicates checking whether each entity, area, and tag exists.
 * @returns The missing references.
 */
export function missingOfAutomations(
  items: readonly Pick<ImportedAutomation, 'definition'>[],
  has: ReferenceChecks,
): MissingReferences {
  const tally = new Tally();

  for (const item of items) {
    const parsed = automationDefinitionSchema.safeParse(item.definition);
    // A draft still being written may not parse; walk its blocks as stored.
    const definition = parsed.success
      ? parsed.data
      : (item.definition as unknown as AutomationDefinition);

    forEachBlock(definition, (visited) => {
      const block = visited.block as Readonly<Record<string, unknown>>;

      if (visited.family === 'action' && visited.block.type === 'command') {
        const capabilities = visited.block.commands.map(
          (step) => step.capability as CapabilityName,
        );
        if ('target' in block && block['target'] !== undefined) {
          tally.addTarget(visited.block.target, capabilities);
        }
      } else if (
        'target' in block &&
        block['target'] !== null &&
        typeof block['target'] === 'object'
      ) {
        tally.addTarget(block['target'] as Target);
      } else if (
        visited.family === 'trigger' &&
        visited.block.type === 'time' &&
        visited.block.at.kind === 'entity'
      ) {
        tally.addEntity(visited.block.at.entityId);
      } else if (
        'entityId' in block &&
        typeof block['entityId'] === 'string' &&
        block['entityId'] !== ''
      ) {
        tally.addEntity(block['entityId']);
      } else if (visited.family === 'condition' && visited.block.type === 'expression') {
        for (const entityId of Object.values(visited.block.variables ?? {})) {
          tally.addEntity(entityId);
        }
      }
    });

    if (parsed.success) {
      const missing = missingOf(referencesOfDefinition(parsed.data), has);
      for (const id of missing.entities) {
        tally.ensure('entity', id);
      }
      for (const key of missing.areas) {
        tally.ensure('area', key);
      }
      for (const key of missing.tags) {
        tally.ensure('tag', key);
      }
    }
  }

  return tally.missing(has);
}

/**
 * Placeholder existence check for domains not present on scenes.
 *
 * @returns Always `true`.
 */
function alwaysTrue(): boolean {
  return true;
}

/**
 * The entities imported scenes set that the house does not have.
 *
 * @param items - The scenes.
 * @param has - Whether the house has an address.
 * @returns The missing ones.
 */
export function missingOfScenes(
  items: readonly Pick<ImportedScene, 'members'>[],
  has: (entityId: string) => boolean,
): MissingEntity[] {
  const tally = new Tally();

  for (const item of items) {
    for (const member of item.members) {
      tally.addEntity(member.entityId, Object.keys(member.targetState) as CapabilityName[]);
    }
  }

  return [...tally.missing({ entity: has, area: alwaysTrue, tag: alwaysTrue }).entities];
}

/**
 * Imported automations with entity, area, and tag references renamed.
 *
 * @param items - The automations.
 * @param renames - Old-to-new maps for entities, areas, and tags.
 * @returns Them, renamed.
 */
export function renameReferences(
  items: readonly ImportedAutomation[],
  renames: ReferenceRenames,
): ImportedAutomation[] {
  return items.map((item) => ({
    ...item,
    definition: renameDocumentReferences(item.definition, renames),
  }));
}

/** A scene ready to save: members on entities that exist, and the ones still waiting. */
export type ResolvedScene = Omit<ImportedScene, 'members'> & {
  readonly members: readonly { entityId: string; targetState: JsonObject }[];
  readonly unresolvedMembers: readonly { entityId: string; targetState: JsonObject }[];
};

/**
 * Imported scenes with their members renamed, and split between the ones whose entity the house
 * has - their state narrowed to what that entity takes - and the ones still waiting for one. Two
 * members landing on one entity keep the first.
 *
 * @param items - The scenes.
 * @param renames - Old address to new.
 * @param entityOf - The house's entity at an address.
 * @returns Them, ready to save.
 */
export function resolveScenes(
  items: readonly ImportedScene[],
  renames: ReadonlyMap<string, string>,
  entityOf: (entityId: string) => EntityView | undefined,
): ResolvedScene[] {
  return items.map((item) => {
    const seen = new Set<string>();
    const members: ResolvedScene['members'][number][] = [];
    const unresolvedMembers: ResolvedScene['unresolvedMembers'][number][] = [];

    for (const member of item.members) {
      const entityId = renames.get(member.entityId) ?? member.entityId;
      const entity = entityOf(entityId);

      if (seen.has(entityId)) {
        continue;
      }

      seen.add(entityId);

      if (entity === undefined) {
        unresolvedMembers.push({ ...member, entityId });
      } else {
        members.push({
          entityId,
          targetState: resolveTargetState(member.targetState, entity) as JsonObject,
        });
      }
    }

    return { ...item, members, unresolvedMembers };
  });
}
