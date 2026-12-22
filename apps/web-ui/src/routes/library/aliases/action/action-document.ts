/**
 * An action of an alias as the tree edits it: what it checks and what it does, out of the alias's
 * own store, with what is an alias's own about them. What starts it is no block: it stands in the
 * start card (`start-lanes.tsx`).
 */
import {
  aliasConditionSchema,
  aliasExpressionNames,
  aliasScalarFromState,
  aliasStepSchema,
  automationTriggerSchema,
  evaluateAliasExpression,
  isAliasValueName,
  jsonValueSchema,
  type AliasActionWhen,
  type AliasBinding,
  type AliasPartDef,
  type AliasTestTarget,
  type JsonValue,
} from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { actionOf, treeOfAction, withAction } from '@/library/alias-draft';
import { formatPartValue } from '@/library/alias-model';
import { whenWords } from '@/library/alias-starts';
import {
  cancelAliasTest,
  fetchAliasActionRuns,
  LIBRARY_QUERY_KEYS,
  testAliasBlock,
} from '@/library/api';
import type { BlockFamily, TreeDraft } from '@/library/block-path';
import type { ReadingEntity } from '@/library/reading-format';
import { ActionStart } from '@/routes/library/aliases/action/start-lanes';
import { aliasChanges } from '@/routes/library/aliases/editor/alias-changes';
import { WHEN_ID, type AliasStore } from '@/routes/library/aliases/editor/alias-store';
import type { EditorHouse } from '@/routes/library/automation/editor-house';
import type { FormulaScope } from '@/routes/library/set-entity/formula-params';
import { PICK } from '@/routes/library/targets/pick';
import { problemOf } from '@/routes/library/tree/test/test-target';
import type { PreparedTest, TreeDocument } from '@/routes/library/tree/tree-document';

/** How many days of runs are read for how a step went the last time. */
const RUNS_DAYS = 7;

/** An action once it is gone: nothing. */
const NOTHING: TreeDraft = { triggers: [], if: [], then: [] };

/** The action a tree is of. */
export type ActionAddress = {
  readonly aliasId: string;
  readonly def: AliasPartDef;
  readonly action: string;
};

/** What a test or a formula reads, as it is when it is asked. */
export type ActionHouse = {
  readonly house: () => EditorHouse;

  /** What the value is now. */
  readonly now: () => unknown;
  readonly reading: () => ReadingEntity;

  /** Whether it may only be looked at. */
  readonly isReadOnly: boolean;

  /** Takes the action out. */
  readonly onRemove: () => void;
};

/** The values a run would be given. */
export type GivenValues = { readonly value: JsonValue; readonly previous: JsonValue };

/**
 * What a test gives an action to read: the value as it is, or on and off as what starts it would
 * make it.
 *
 * @param when - What starts it.
 * @param now - What the value is now.
 * @returns The value, and the one before.
 */
export function givenBy(when: AliasActionWhen | undefined, now: unknown): GivenValues {
  const parsed = jsonValueSchema.safeParse(now ?? null);
  const current = parsed.success ? parsed.data : null;
  const flipped =
    when?.kind === 'command'
      ? { turn_on: true, turn_off: false }[when.command]
      : when?.change.kind === 'state' && typeof current === 'boolean'
        ? { on: true, off: false }[when.change.to ?? '']
        : undefined;

  return { value: flipped ?? current, previous: current };
}

/**
 * What the formulas of an action read, and what one comes to with the values as they are.
 *
 * @param def - The value the action is of.
 * @param given - What a run would be given now.
 * @param house - The house.
 * @param reading - What the value's number is written from.
 * @returns The scope.
 */
export function formulaScope(
  def: AliasPartDef,
  given: () => GivenValues,
  house: () => EditorHouse,
  reading: () => ReadingEntity,
): FormulaScope {
  const names =
    def.kind === 'color'
      ? ['value.hue', 'value.saturation', 'previous.hue', 'previous.saturation']
      : ['value', 'previous'];
  /**
   * What a name stands for now.
   *
   * @param name - The name.
   * @returns Its value, or null.
   */
  const bind = (name: string): AliasBinding => {
    if (!isAliasValueName(name)) {
      return aliasScalarFromState(house().stateOf(name)) ?? null;
    }

    const [root, field] = name.split('.');
    const value = given()[root === 'previous' ? 'previous' : 'value'];

    if (field !== undefined) {
      return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? scalarOf(value[field] ?? null)
        : null;
    }

    return scalarOf(value);
  };

  return {
    names,
    /**
     * Works a formula out with the value as it is now.
     *
     * @param formula - The formula.
     * @returns The answer in words, or null when it has none.
     */
    answer: (formula) => {
      let read: readonly string[];

      try {
        read = aliasExpressionNames(formula);
      } catch {
        return null;
      }

      const answer = evaluateAliasExpression(
        formula,
        new Map(read.map((name): [string, AliasBinding] => [name, bind(name)])),
      );

      if (!answer.ok) {
        return null;
      }

      const words =
        typeof answer.value === 'number'
          ? String(Math.round(answer.value * 100) / 100)
          : String(answer.value);

      return read.includes('value')
        ? translate('aliasEditor.formula.with', '{{answer}}, with {{value}}', {
            answer: words,
            value: formatPartValue(def, given().value, reading()),
          })
        : words;
    },
  };
}

/**
 * A value a formula can read.
 *
 * @param value - The value.
 * @returns It, or null when it is a list or an object.
 */
function scalarOf(value: JsonValue): AliasBinding {
  return typeof value === 'object' ? null : value;
}

/**
 * How the tree of an action is read. Made once for an action and kept: what listens to a tree starts
 * over when this is another function.
 *
 * @param store - The alias's store.
 * @param address - Which action.
 * @returns Reads the tree; an empty one once the action is gone.
 */
export function actionTree(
  store: AliasStore,
  address: Pick<ActionAddress, 'def' | 'action'>,
): TreeDocument['getTree'] {
  return () => {
    const action = actionOf(store.getState().draft, address.def.key, address.action);

    return action === undefined ? NOTHING : treeOfAction(action);
  };
}

/**
 * The document of an action's tree.
 *
 * @param store - The alias's store.
 * @param address - Which action.
 * @param getTree - How its tree is read ({@link actionTree}).
 * @param reads - What a test and a formula read.
 * @returns The document.
 */
export function actionDocument(
  store: AliasStore,
  address: ActionAddress,
  getTree: TreeDocument['getTree'],
  reads: ActionHouse,
): TreeDocument {
  const { aliasId, def, action: id } = address;
  const part = def.key;
  /**
   * The action, as it is being written.
   *
   * @returns It, or undefined once it is gone.
   */
  const current = () => actionOf(store.getState().draft, part, id);
  /**
   * What a run would be given now.
   *
   * @returns The values.
   */
  const given = (): GivenValues => givenBy(current()?.when, reads.now());

  return {
    getTree,
    subscribe: store.subscribe,
    /**
     * Changes the action through its tree.
     *
     * @param recipe - Makes the new tree.
     * @param options - How it joins the steps of undo.
     */
    edit: (recipe, options) => {
      store.getState().edit(
        (draft) =>
          withAction(draft, part, id, (action) => {
            const tree = treeOfAction(action);
            const next = recipe(tree);

            return next === tree ? action : { ...action, if: [...next.if], then: [...next.then] };
          }),
        options,
      );
    },
    /**
     * Whether a block changed since the last save.
     *
     * @param block - Its id.
     * @returns True when it did.
     */
    isEdited: (block) => {
      const { draft, savedDraft } = store.getState();

      return aliasChanges(draft, savedDraft).changedIds.has(block);
    },
    kind: {
      id: 'alias',
      isReadOnly: reads.isReadOnly,
      Start: ActionStart,
      /**
       * The menu of what starts it.
       *
       * @param block - The block it is asked for.
       * @returns The menu, or null for any other block.
       */
      startMenu: (block) => {
        const { draft } = store.getState();
        const action = current();
        const config = draft.parts[part];

        return block !== WHEN_ID || action === undefined || config === undefined
          ? null
          : {
              heading: whenWords(action.when, {
                def,
                config,
                display: draft.display,
                reading: reads.reading(),
              }),
              items: [
                {
                  label: translate('automationTree.menu.open', 'Open'),
                  icon: 'panel-right',
                  shortcut: '↵',
                  /** Opens what starts it. */
                  onSelect: () => {
                    store.getState().select(WHEN_ID);
                  },
                },
                ...(reads.isReadOnly
                  ? []
                  : [
                      {
                        label: translate('aliasEditor.action.remove', 'Remove the action'),
                        icon: 'trash-2' as const,
                        tone: 'danger' as const,
                        onSelect: reads.onRemove,
                      },
                    ]),
              ],
            };
      },
      targets: PICK.entities,
      /**
       * Why a pasted block cannot be in an alias.
       *
       * @param block - The block.
       * @param family - Its family.
       * @returns The reason, or null when it can.
       */
      refusal: (block, family) =>
        schemaOf(family)
          .safeParse(block)
          .error?.issues.some((issue) => issue.code === 'custom') === true
          ? translate('aliasEditor.action.namedOnly', 'An alias acts on named devices only.')
          : null,
      formulas: formulaScope(def, given, reads.house, reads.reading),
      /**
       * An alias has no key an automation is known by.
       *
       * @returns Null.
       */
      ownKey: () => null,
      /**
       * Makes a block ready to be tested, with the values as they are now.
       *
       * @param family - Its family.
       * @param block - The block.
       * @returns What starts the test, or what is wrong.
       */
      prepareTest: (family, block) => prepareAliasTest(aliasId, family, block, given),
      cancelTest: cancelAliasTest,
      lastRuns: {
        key: [...LIBRARY_QUERY_KEYS.aliases, aliasId, 'action-runs', RUNS_DAYS, part, id],
        /**
         * Reads the last runs of this action.
         *
         * @param signal - Cancels the read.
         * @returns The runs.
         */
        read: async (signal) =>
          (await fetchAliasActionRuns(aliasId, RUNS_DAYS, signal)).filter(
            (run) => run.part === part && run.actionId === id,
          ),
      },
    },
  };
}

/**
 * The schema a block of an action has to pass.
 *
 * @param family - The block's family.
 * @returns The schema.
 */
function schemaOf(family: BlockFamily) {
  return family === 'trigger'
    ? automationTriggerSchema
    : family === 'condition'
      ? aliasConditionSchema
      : aliasStepSchema;
}

/**
 * Checks a block whole, ready to be tested with the values a run would be given.
 *
 * @param aliasId - The alias it is of.
 * @param family - Its family.
 * @param block - The block.
 * @param given - The values, as they are when the test starts.
 * @returns What starts the test, or what is wrong with the block.
 */
export function prepareAliasTest(
  aliasId: string,
  family: BlockFamily,
  block: object,
  given: () => GivenValues,
): PreparedTest {
  let target: AliasTestTarget;

  if (family === 'trigger') {
    const parsed = automationTriggerSchema.safeParse(block);

    if (!parsed.success) {
      return { problem: problemOf(parsed.error) };
    }

    target = { kind: 'trigger', trigger: parsed.data };
  } else if (family === 'condition') {
    const parsed = aliasConditionSchema.safeParse(block);

    if (!parsed.success) {
      return { problem: problemOf(parsed.error) };
    }

    target = { kind: 'condition', condition: parsed.data };
  } else {
    const parsed = aliasStepSchema.safeParse(block);

    if (!parsed.success) {
      return { problem: problemOf(parsed.error) };
    }

    target = { kind: 'alias_step', step: parsed.data, given: given() };
  }

  return {
    /**
     * Starts the test.
     *
     * @param testId - What the test is known by.
     * @returns How it went.
     */
    start: async (testId) => testAliasBlock({ aliasId, testId, target }),
  };
}
