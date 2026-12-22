/**
 * Walking every block of an automation, with the path the editor and the trace address it by.
 *
 * Paths name lists and places in them: `triggers.0`, `if.1`, `if.1.conditions.0`, `then.2`,
 * `then.2.then.0`, `then.2.else.1`, `then.3.cases.1.0`, `then.3.default.0`, `then.4.actions.2`,
 * `then.5.branches.1.0`, `then.6.conditions.0`, `then.7.trigger`. The engine records steps under
 * the same paths, so a run's trace points at the card each step came from.
 */
import type { AutomationAction } from './automation-actions.js';
import {
  isConditionGroup,
  type ConditionGroup,
  type ConditionNode,
} from './automation-conditions.js';
import type { AutomationDefinition } from './automation-definition.js';
import type { AutomationTrigger } from './automation-triggers.js';
import type { Target, TargetHouse } from './target.js';

/** Which part of the document a block belongs to. */
export type BlockFamily = 'trigger' | 'condition' | 'action';

/** One block, as the walk meets it. */
export type VisitedBlock =
  | { readonly family: 'trigger'; readonly block: AutomationTrigger; readonly path: string }
  | { readonly family: 'condition'; readonly block: ConditionNode; readonly path: string }
  | { readonly family: 'action'; readonly block: AutomationAction; readonly path: string };

/**
 * Calls back for each condition in a list, and in the groups under it.
 *
 * @param nodes - The conditions.
 * @param path - Where the list is.
 * @param visit - What to call.
 */
export function walkConditions(
  nodes: readonly ConditionNode[],
  path: string,
  visit: (visited: VisitedBlock) => void,
): void {
  for (const [index, node] of nodes.entries()) {
    const at = `${path}.${String(index)}`;

    visit({ family: 'condition', block: node, path: at });

    if (isConditionGroup(node)) {
      walkConditions(node.conditions, `${at}.conditions`, visit);
    }
  }
}

/**
 * Calls back for each action in a list, and for everything each one holds.
 *
 * @param actions - The actions.
 * @param path - Where the list is.
 * @param visit - What to call.
 */
export function walkActions(
  actions: readonly AutomationAction[],
  path: string,
  visit: (visited: VisitedBlock) => void,
): void {
  for (const [index, action] of actions.entries()) {
    const at = `${path}.${String(index)}`;

    visit({ family: 'action', block: action, path: at });

    switch (action.type) {
      case 'if': {
        walkConditions(action.conditions, `${at}.conditions`, visit);
        walkActions(action.then, `${at}.then`, visit);
        walkActions(action.else ?? [], `${at}.else`, visit);
        break;
      }
      case 'while':
      case 'do_while': {
        walkConditions(action.conditions, `${at}.conditions`, visit);
        walkActions(action.actions, `${at}.actions`, visit);
        break;
      }
      case 'wait_for': {
        walkConditions(action.conditions, `${at}.conditions`, visit);
        break;
      }
      case 'wait_for_trigger': {
        visit({ family: 'trigger', block: action.trigger, path: `${at}.trigger` });
        break;
      }
      case 'switch': {
        for (const [caseIndex, branch] of action.cases.entries()) {
          walkActions(branch.actions, `${at}.cases.${String(caseIndex)}`, visit);
        }

        walkActions(action.default ?? [], `${at}.default`, visit);
        break;
      }
      case 'parallel': {
        for (const [branchIndex, branch] of action.branches.entries()) {
          walkActions(branch, `${at}.branches.${String(branchIndex)}`, visit);
        }

        break;
      }
      case 'sequence':
      case 'for': {
        walkActions(action.actions, `${at}.actions`, visit);
        break;
      }
      case 'command':
      case 'scene':
      case 'automation':
      case 'wait_duration':
      case 'notify':
      case 'package_service':
      case 'http_request':
      case 'stop': {
        break;
      }
    }
  }
}

/**
 * Calls back for every block of an automation, in document order.
 *
 * @param definition - The document.
 * @param visit - What to call, with the block, its family and its path.
 */
export function forEachBlock(
  definition: AutomationDefinition,
  visit: (visited: VisitedBlock) => void,
): void {
  for (const [index, trigger] of definition.triggers.entries()) {
    visit({ family: 'trigger', block: trigger, path: `triggers.${String(index)}` });
  }

  walkConditions(definition.if ?? [], 'if', visit);
  walkActions(definition.then, 'then', visit);
}

/** A trigger, a condition, or an action block. */
export type TriggerOrConditionOrAction = AutomationTrigger | ConditionNode | AutomationAction;

/** What a target, block, or automation refers to, each kind deduplicated. */
export type References = {
  readonly entityIds: ReadonlySet<string>;
  readonly areaKeys: ReadonlySet<string>;
  readonly tagKeys: ReadonlySet<string>;
};

/** Mutable collector used while walking blocks for references. */
type MutableReferences = {
  readonly entityIds: Set<string>;
  readonly areaKeys: Set<string>;
  readonly tagKeys: Set<string>;
};

/**
 * Adds a target's entity, area, or tag reference to a collector. Excluded ids are not references.
 *
 * @param target - The target to inspect.
 * @param found - The mutable collector receiving references.
 */
function addTargetReferences(target: Target, found: MutableReferences): void {
  switch (target.kind) {
    case 'entity':
      found.entityIds.add(target.entityId);
      break;
    case 'entities':
      for (const entityId of target.entityIds) {
        found.entityIds.add(entityId);
      }
      break;
    case 'area':
      found.areaKeys.add(target.areaKey);
      break;
    case 'tag':
      found.tagKeys.add(target.tagKey);
      break;
  }
}

/**
 * Adds references from a single visited block (without recursing into children).
 *
 * @param visited - The visited block and its family.
 * @param found - The mutable collector receiving references.
 */
function addVisitedReferences(visited: VisitedBlock, found: MutableReferences): void {
  if (visited.family === 'trigger') {
    const trigger = visited.block;

    if (trigger.type === 'entity') {
      addTargetReferences(trigger.target, found);
    } else if (trigger.type === 'event' && trigger.target !== undefined) {
      addTargetReferences(trigger.target, found);
    } else if (trigger.type === 'time' && trigger.at.kind === 'entity') {
      found.entityIds.add(trigger.at.entityId);
    }
  } else if (visited.family === 'condition') {
    if (visited.block.type === 'entity') {
      addTargetReferences(visited.block.target, found);
    } else if (visited.block.type === 'expression') {
      for (const entityId of Object.values(visited.block.variables ?? {})) {
        found.entityIds.add(entityId);
      }
    }
  } else if (visited.block.type === 'command') {
    addTargetReferences(visited.block.target, found);
  } else if (visited.block.type === 'switch') {
    found.entityIds.add(visited.block.entityId);
  } else if (visited.block.type === 'http_request') {
    for (const entityId of Object.values(visited.block.variables ?? {})) {
      found.entityIds.add(entityId);
    }
  }
}

/**
 * Collects the entity, area, or tag referenced by a target. Excluded ids are not references.
 *
 * @param target - The target to inspect.
 * @returns The references carried by the target.
 */
export function referencesOfTarget(target: Target): References {
  const found: MutableReferences = {
    entityIds: new Set(),
    areaKeys: new Set(),
    tagKeys: new Set(),
  };

  addTargetReferences(target, found);
  return found;
}

/**
 * Narrows a block to a condition group (`and` or `or`).
 *
 * @param block - Trigger, condition, or action block.
 * @returns True when `block` is an `and` or `or` condition group.
 */
function isGroupBlock(block: TriggerOrConditionOrAction): block is ConditionGroup {
  return block.type === 'and' || block.type === 'or';
}

/**
 * Collects every entity, area, and tag referenced by a block and any blocks nested inside it.
 *
 * @param block - A trigger, condition, or action block.
 * @returns The collected references.
 */
export function referencesOfBlock(block: TriggerOrConditionOrAction): References {
  const found: MutableReferences = {
    entityIds: new Set(),
    areaKeys: new Set(),
    tagKeys: new Set(),
  };
  /**
   * Records references from a visited block into the collector.
   *
   * @param visited - The visited block and its family.
   */
  const visit = (visited: VisitedBlock): void => {
    addVisitedReferences(visited, found);
  };

  if (isGroupBlock(block)) {
    walkConditions(block.conditions, 'conditions', visit);
  } else if ('change' in block) {
    visit({ family: 'trigger', block, path: 'block' });
  } else if ('match' in block && block.type === 'entity') {
    visit({ family: 'condition', block, path: 'block' });
  } else if ('at' in block) {
    visit({ family: 'trigger', block, path: 'block' });
  } else if (block.type === 'event') {
    visit({ family: 'trigger', block, path: 'block' });
  } else if (block.type === 'expression') {
    visit({ family: 'condition', block, path: 'block' });
  } else if (
    block.type === 'time' ||
    block.type === 'sun' ||
    block.type === 'quiet' ||
    block.type === 'calendar' ||
    block.type === 'manual' ||
    block.type === 'webhook'
  ) {
    // No references on these trigger or condition leaves.
  } else {
    walkActions([block], 'then', visit);
  }

  return found;
}

/**
 * Every entity, area, and tag an automation names, each once, in document order.
 *
 * Walks the whole document: the triggers (including a time trigger's `at.entityId`), the
 * conditions, and every action however deeply it is nested, with the conditions a wait or a loop
 * checks, the variables an expression or an HTTP request reads and the trigger a wait listens for.
 * Excluded ids inside targets and scenes or automations called by key are not included.
 *
 * @param definition - The parsed document.
 * @returns The collected references.
 */
export function referencesOfDefinition(definition: AutomationDefinition): References {
  const found: MutableReferences = {
    entityIds: new Set(),
    areaKeys: new Set(),
    tagKeys: new Set(),
  };

  forEachBlock(definition, (visited) => {
    addVisitedReferences(visited, found);
  });

  return found;
}

/** Predicates reporting whether each reference kind exists in the house. */
export type ReferenceChecks = {
  /** Whether an entity id exists. */
  entity(id: string): boolean;
  /** Whether an area key exists. */
  area(key: string): boolean;
  /** Whether a tag key exists. */
  tag(key: string): boolean;
};

/**
 * What a house has, to ask of a document's references.
 *
 * @param house - The house.
 * @returns The predicates {@link missingOf} takes.
 */
export function houseChecks(house: TargetHouse): ReferenceChecks {
  return {
    /**
     * Whether the house has an entity.
     *
     * @param id - Its address.
     * @returns True when it does.
     */
    entity: (id) => house.entities.has(id),
    /**
     * Whether the house has an area.
     *
     * @param key - Its key.
     * @returns True when it does.
     */
    area: (key) => house.areas.has(key),
    /**
     * Whether the house has a tag.
     *
     * @param key - Its key.
     * @returns True when it does.
     */
    tag: (key) => house.tagKeys.has(key),
  };
}

/** Optional rename maps for entities, areas, and tags. */
export type ReferenceRenames = {
  /** Old entity id to new entity id. */
  readonly entities?: ReadonlyMap<string, string>;
  /** Old area key to new area key. */
  readonly areas?: ReadonlyMap<string, string>;
  /** Old tag key to new tag key. */
  readonly tags?: ReadonlyMap<string, string>;
};

/**
 * Lists every referenced entity, area, and tag absent from the house, each list sorted.
 *
 * @param references - References collected from a target, block, or automation.
 * @param has - Predicates checking whether each id or key exists.
 * @returns Missing entity ids, area keys, and tag keys, each sorted.
 */
export function missingOf(
  references: References,
  has: ReferenceChecks,
): { entities: string[]; areas: string[]; tags: string[] } {
  return {
    entities: [...references.entityIds].filter((id) => !has.entity(id)).sort(),
    areas: [...references.areaKeys].filter((key) => !has.area(key)).sort(),
    tags: [...references.tagKeys].filter((key) => !has.tag(key)).sort(),
  };
}

/**
 * Returns whether a value is a target-shaped object carrying a `kind` discriminant.
 *
 * @param node - Candidate object.
 * @returns True when `node.kind` is one of the target kinds.
 */
function isTargetObject(node: Readonly<Record<string, unknown>>): boolean {
  const kind = node['kind'];
  return kind === 'entity' || kind === 'entities' || kind === 'area' || kind === 'tag';
}

/**
 * Copies a document with entity, area, and tag references swapped according to `renames`.
 *
 * Renames `target.entityId`, `target.entityIds[]`, `target.exclude[]`, `target.areaKey`,
 * `target.tagKey`, plain `entityId` fields (time trigger `at`, `switch`), and the values of any
 * `variables` object. Keys absent from a map stay unchanged.
 *
 * @param document - The document, target, or fragment to copy.
 * @param renames - Optional rename maps for entities, areas, and tags.
 * @returns A deep copy with matching references swapped.
 */
export function renameReferences<T>(document: T, renames: ReferenceRenames): T {
  /**
   * Swaps a single string value when present in the given rename map.
   *
   * @param value - Candidate field value.
   * @param map - Rename map to consult.
   * @returns The renamed value or the original value.
   */
  const swap = (value: unknown, map: ReadonlyMap<string, string> | undefined): unknown =>
    typeof value === 'string' && map !== undefined ? (map.get(value) ?? value) : value;

  /**
   * Swaps every string entry of an array field when present in the given rename map.
   *
   * @param value - Candidate array value.
   * @param map - Rename map to consult.
   * @returns A copied array with matching entries renamed, or the original value.
   */
  const swapList = (value: unknown, map: ReadonlyMap<string, string> | undefined): unknown =>
    Array.isArray(value) ? value.map((item: unknown) => swap(item, map)) : value;

  /**
   * Recursively copies a JSON value while swapping references.
   *
   * @param node - Current node in the document tree.
   * @returns The copied node.
   */
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.map(walk);
    }

    if (node === null || typeof node !== 'object') {
      return node;
    }

    const record = node as Readonly<Record<string, unknown>>;
    const inTarget = isTargetObject(record);

    return Object.fromEntries(
      Object.entries(record).map(([key, child]) => {
        if (key === 'entityId') {
          return [key, swap(child, renames.entities)];
        }

        if (inTarget && (key === 'entityIds' || key === 'exclude')) {
          return [key, swapList(child, renames.entities)];
        }

        if (inTarget && key === 'areaKey') {
          return [key, swap(child, renames.areas)];
        }

        if (inTarget && key === 'tagKey') {
          return [key, swap(child, renames.tags)];
        }

        if (key === 'variables' && child !== null && typeof child === 'object') {
          return [
            key,
            Object.fromEntries(
              Object.entries(child).map(([name, id]) => [name, swap(id, renames.entities)]),
            ),
          ];
        }

        return [key, walk(child)];
      }),
    );
  };

  return walk(document) as T;
}
