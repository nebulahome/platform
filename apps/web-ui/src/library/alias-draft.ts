/**
 * An alias as its editor writes it: where each value comes from and what it does, its code with its
 * cases, and how it is called and shown.
 *
 * What the stored values hold is no part of it: they change by themselves, and saving never puts an
 * old one back. Whether it is enabled is not either: that is saved at once.
 *
 * Pure: each change takes a draft and returns the new one, the same objects kept wherever nothing
 * changed, because the blocks of an action are known by their object (`block-ids.ts`).
 */
import {
  ALIAS_RULES_BY_KIND,
  defaultAliasPart,
  type AliasAction,
  type AliasPartConfig,
  type AliasPartDef,
  type AliasPartSettings,
  type AliasSource,
  type AliasUpdate,
  type AliasView,
} from '@nebulahome/contracts';

import { stableJson } from '@/lib/stable-json';
import { partialEntityId } from '@/library/automation-draft';
import type { TreeDraft } from '@/library/block-path';

/** What the editor writes. */
export type AliasDraft = Pick<
  AliasView,
  'name' | 'icon' | 'parts' | 'code' | 'cases' | 'ifOneStops' | 'debounceMs' | 'display'
> & {
  /** The area's key; null for none. */
  readonly area: string | null;

  /** Forgets what the code keeps between runs, as it is saved. */
  readonly clearsMemory: boolean;
};

/** The settings a part keeps whatever it comes from. */
const SETTING_KEYS = [
  'min',
  'max',
  'step',
  'offered',
  'options',
  'numberMode',
  'assumed',
  'code',
  'speeds',
  'locationSource',
  'actions',
] as const;

/**
 * An alias's draft, as saved.
 *
 * @param alias - The alias.
 * @returns The draft.
 */
export function draftFromAlias(alias: AliasView): AliasDraft {
  return {
    name: alias.name,
    icon: alias.icon,
    area: alias.area?.key ?? null,
    parts: alias.parts,
    code: alias.code,
    cases: alias.cases,
    ifOneStops: alias.ifOneStops,
    debounceMs: alias.debounceMs,
    display: alias.display,
    clearsMemory: false,
  };
}

/**
 * What a save sends: the fields that differ, and nothing of the rest.
 *
 * @param saved - The draft as last saved.
 * @param draft - The draft.
 * @returns The change.
 */
export function updateFrom(saved: AliasDraft, draft: AliasDraft): AliasUpdate {
  const { clearsMemory, ...fields } = draft;
  const changes: Record<string, unknown> = {};

  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    if (stableJson(saved[key]) !== stableJson(fields[key])) {
      changes[key] = fields[key];
    }
  }

  return { ...changes, ...(clearsMemory ? { memory: {} } : {}) };
}

/** The tree of each action, made once: the same object while the action is the same. */
const trees = new WeakMap<AliasAction, TreeDraft>();

/**
 * An action as a tree of blocks: what it checks and what it does. What starts it is no block.
 *
 * @param action - The action.
 * @returns The tree.
 */
export function treeOfAction(action: AliasAction): TreeDraft {
  const known = trees.get(action) ?? { triggers: [], if: action.if, then: action.then };

  trees.set(action, known);

  return known;
}

/**
 * One action of a draft.
 *
 * @param draft - The draft.
 * @param part - The value it is of.
 * @param id - Its id.
 * @returns The action, or undefined when it is gone.
 */
export function actionOf(draft: AliasDraft, part: string, id: string): AliasAction | undefined {
  return draft.parts[part]?.actions?.find((action) => action.id === id);
}

/**
 * The draft with a value rewritten.
 *
 * @param draft - The draft.
 * @param part - Which value.
 * @param recipe - Its configuration from what it was.
 * @returns The new draft, or the same one when nothing changed.
 */
export function withPart(
  draft: AliasDraft,
  part: string,
  recipe: (config: AliasPartConfig) => AliasPartConfig,
): AliasDraft {
  const config = draft.parts[part];
  const next = config === undefined ? undefined : recipe(config);

  return next === undefined || next === config
    ? draft
    : { ...draft, parts: { ...draft.parts, [part]: next } };
}

/**
 * The draft with the actions of a value rewritten; with none left the list goes too.
 *
 * @param draft - The draft.
 * @param part - Which value.
 * @param recipe - The actions from what they were.
 * @returns The new draft.
 */
export function withActions(
  draft: AliasDraft,
  part: string,
  recipe: (actions: readonly AliasAction[]) => readonly AliasAction[],
): AliasDraft {
  return withPart(draft, part, (config) => {
    const { actions = [], ...rest } = config;
    const next = recipe(actions);

    return next === actions
      ? config
      : { ...rest, ...(next.length === 0 ? {} : { actions: [...next] }) };
  });
}

/**
 * The draft with one action rewritten.
 *
 * @param draft - The draft.
 * @param part - The value it is of.
 * @param id - Its id.
 * @param recipe - The action from what it was.
 * @returns The new draft, or the same one when nothing changed.
 */
export function withAction(
  draft: AliasDraft,
  part: string,
  id: string,
  recipe: (action: AliasAction) => AliasAction,
): AliasDraft {
  return withActions(draft, part, (actions) => {
    const index = actions.findIndex((action) => action.id === id);
    const action = actions[index];
    const next = action === undefined ? undefined : recipe(action);

    return next === undefined || next === action ? actions : actions.with(index, next);
  });
}

/**
 * An action's id no other action of a value has.
 *
 * @param actions - The value's actions.
 * @returns The id.
 */
export function newActionId(actions: readonly AliasAction[]): string {
  const id = `a${crypto.randomUUID().slice(0, 8)}`;

  return actions.some((action) => action.id === id) ? newActionId(actions) : id;
}

/**
 * A value moved to another source, its settings and its actions kept, and the devices it followed
 * carried over where the new source names some.
 *
 * @param def - The value.
 * @param config - What it comes from now.
 * @param from - What it is to come from.
 * @param functionName - The function it takes when it comes from code.
 * @returns Its configuration.
 */
export function withSource(
  def: AliasPartDef,
  config: AliasPartConfig,
  from: AliasSource,
  functionName: string = def.key,
): AliasPartConfig {
  if (config.from === from) {
    return config;
  }

  const settings: Partial<Record<(typeof SETTING_KEYS)[number], unknown>> = {};

  for (const key of SETTING_KEYS) {
    if (config[key] !== undefined) {
      settings[key] = config[key];
    }
  }

  const kept = settings as AliasPartSettings;
  const followed =
    config.from === 'entity'
      ? config.entity === ''
        ? []
        : [config.entity]
      : config.from === 'entities'
        ? config.entities
        : [];

  switch (from) {
    case 'stored': {
      const fresh = defaultAliasPart(def);

      // The bounds a stored value of this kind starts with, under the ones it already had.
      return { ...(fresh?.from === 'stored' ? fresh : { from: 'stored' }), ...kept };
    }
    case 'entity': {
      return { ...kept, from: 'entity', entity: followed[0] ?? partialEntityId('') };
    }
    case 'entities': {
      return {
        ...kept,
        from: 'entities',
        entities: [...followed],
        rule: ALIAS_RULES_BY_KIND[def.kind][0] ?? 'first',
      };
    }
    case 'formula': {
      return {
        ...kept,
        from: 'formula',
        formula:
          def.kind === 'number' && followed.length > 1
            ? `avg(${followed.join(', ')})`
            : (followed[0] ?? ''),
      };
    }
    case 'code': {
      return { ...kept, from: 'code', function: functionName };
    }
  }
}

/**
 * The parts added and removed together with one: a target range is its low and its high.
 *
 * @param defs - The alias's parts.
 * @param def - One of them.
 * @returns It, and those that go with it.
 */
export function partsWith(
  defs: readonly AliasPartDef[],
  def: AliasPartDef,
): readonly AliasPartDef[] {
  return def.group === undefined ? [def] : defs.filter((each) => each.group === def.group);
}
