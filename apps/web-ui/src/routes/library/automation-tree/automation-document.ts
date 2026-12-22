/**
 * An automation as the tree edits it: its triggers, its conditions and its actions, out of the
 * editor's store, with what is an automation's own about them.
 */
import {
  cancelAutomationTest,
  fetchAutomationRuns,
  LIBRARY_QUERY_KEYS,
  testAutomationBlock,
} from '@/library/api';
import type { EditorStore } from '@/routes/library/automation-tree/editor-store';
import { AutomationStart } from '@/routes/library/automation-tree/nodes/automation-start';
import { changesOf } from '@/routes/library/automation-tree/unsaved-changes';
import { PICK } from '@/routes/library/targets/pick';
import { targetOf } from '@/routes/library/tree/test/test-target';
import type { TreeDocument } from '@/routes/library/tree/tree-document';

/** How many runs are read for how a step went the last time. */
const RUNS_READ = 20;

/**
 * The document of an automation's tree.
 *
 * @param store - The editor's store.
 * @param automationId - The automation; none while it is new.
 * @returns The document.
 */
export function automationDocument(
  store: EditorStore,
  automationId: string | undefined,
): TreeDocument {
  return {
    /**
     * The automation, whose lists are the tree.
     *
     * @returns The draft.
     */
    getTree: () => store.getState().draft,
    subscribe: store.subscribe,

    /**
     * Changes its lists, the rest as it is.
     *
     * @param recipe - The tree from what it was.
     * @param options - How the edit is made.
     */
    edit: (recipe, options) => {
      store.getState().edit((draft) => {
        const next = recipe(draft);

        return next === draft ? draft : { ...draft, ...next };
      }, options);
    },

    /**
     * Whether a block changed since the last save.
     *
     * @param id - The block.
     * @returns True when it changed or is new.
     */
    isEdited: (id) => {
      const { draft, savedDraft } = store.getState();

      return changesOf(draft, savedDraft).changedIds.has(id);
    },
    kind: {
      id: 'automation',
      isReadOnly: false,
      Start: AutomationStart,

      /**
       * Everything in its start card is a block.
       *
       * @returns Nothing.
       */
      startMenu: () => null,
      targets: PICK.anything,

      /**
       * Any block goes in an automation.
       *
       * @returns Nothing against it.
       */
      refusal: () => null,
      formulas: null,

      /**
       * The automation itself.
       *
       * @returns Its key, empty while it is new.
       */
      ownKey: () => store.getState().draft.key,

      /**
       * Checks a block whole, ready to be tested.
       *
       * @param family - Its family.
       * @param block - The block.
       * @returns What starts the test, or what is wrong with the block.
       */
      prepareTest: (family, block) => {
        const checked = targetOf(family, block);

        return 'problem' in checked
          ? checked
          : {
              /**
               * Starts it.
               *
               * @param testId - Its id.
               * @returns What it found.
               */
              start: async (testId) => testAutomationBlock({ testId, target: checked.target }),
            };
      },
      cancelTest: cancelAutomationTest,
      lastRuns:
        automationId === undefined
          ? null
          : {
              key: [...LIBRARY_QUERY_KEYS.automationRuns, automationId, 'http'],

              /**
               * Reads the latest runs.
               *
               * @param signal - Cancels the request.
               * @returns The runs.
               */
              read: async (signal) =>
                (await fetchAutomationRuns(automationId, RUNS_READ, signal)).items,
            },
    },
  };
}
