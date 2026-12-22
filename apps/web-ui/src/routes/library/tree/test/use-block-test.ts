/**
 * Testing a block from the tree (AT13, §E12, Appendix C §13.1).
 *
 * An action or a control block runs now - its commands really reach the devices - and a control
 * block the branch it would take; waits are skipped. While the engine works, a light runs round
 * the block under a Testing tag. When it answers, its steps are played back on the tree in the
 * order they ran, 140 ms apart: each block lights, then gets its tag - Worked, Failed (with a red
 * flash and a shake), Skipped - and the tested block its own last. A trigger or a condition is
 * checked against the house and gets one tag: Holds now, Not now, Next · Thu 07:30.
 *
 * Every edit of the document lets the tags go, and so does opening the editor again.
 */
import { useEffect, useRef } from 'react';

import type { AutomationTestReply, TraceStep } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { shortMoment } from '@/lib/cron-words';
import { toMessage } from '@/lib/error-message';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { withoutKey } from '@/library/automation-draft';
import { getBlock } from '@/library/block-path';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { findBlock } from '@/routes/library/tree/document-ops';
import { useTests, type TestTag } from '@/routes/library/tree/test/test-store';
import { useTreeDocument, type PreparedTest } from '@/routes/library/tree/tree-document';

/** How far apart the steps are played back. */
export const STEP_MS = 140;

/**
 * The tag a step's result gives its block, or null for none (a cancelled step).
 *
 * @param result - How the step ended.
 * @param reason - Why it failed, when it did.
 * @param isTested - Whether it is the block tested, whose tag says so.
 * @returns The tag.
 */
export function stepTag(
  result: TraceStep['result'] | 'ok' | 'partial',
  reason?: string,
  isTested = false,
): TestTag | null {
  const title = isTested ? undefined : translate('automationTree.test.inLast', 'Last test');

  switch (result) {
    case 'ok':
    case 'partial':
    case 'true':
    case 'false': {
      return {
        tone: 'success',
        label: translate('automationTree.test.worked', 'Passed'),
        outcome: 'worked',
        ...(title === undefined ? {} : { title }),
      };
    }
    case 'failed':
    case 'timeout': {
      return {
        tone: 'danger',
        label: translate('automationTree.test.failed', 'Failed'),
        outcome: 'failed',
        ...(title === undefined ? {} : { title }),
        ...(reason === undefined ? {} : { reason }),
      };
    }
    case 'skipped': {
      return {
        tone: 'neutral',
        label: translate('automationTree.test.skipped', 'Skipped'),
        title: translate('automationTree.test.noWait', 'Tests skip waits'),
        outcome: 'skipped',
      };
    }
    case 'cancelled': {
      return null;
    }
  }
}

/**
 * The tag a check of a trigger or a condition gives it.
 *
 * @param reply - What the check found.
 * @param timeZone - The house's zone, for a next moment.
 * @returns The tag.
 */
export function checkTag(reply: AutomationTestReply, timeZone: string): TestTag | null {
  if (reply.kind === 'condition') {
    return reply.value
      ? {
          tone: 'success',
          label: translate('automation.blockTools.holdsNow', 'Met'),
          outcome: 'checked',
        }
      : {
          tone: 'neutral',
          label: translate('automation.blockTools.notNow', 'Not met'),
          outcome: 'checked',
        };
  }

  if (reply.kind !== 'trigger') {
    return null;
  }

  if (reply.problem !== undefined) {
    return {
      tone: 'warning',
      label: translate('automation.blockTools.cannotFire', 'Cannot fire'),
      title: reply.problem,
      outcome: 'checked',
      reason: reply.problem,
    };
  }

  if (reply.nextAt !== null) {
    return {
      tone: 'neutral',
      label: translate('automation.blockTools.next', 'Next · {{when}}', {
        when: shortMoment(new Date(reply.nextAt), timeZone),
      }),
      title: reply.detail,
      outcome: 'checked',
    };
  }

  return reply.matches === null
    ? {
        tone: 'neutral',
        label: translate('automation.blockTools.tested', 'Tested'),
        title: reply.detail,
        outcome: 'checked',
      }
    : {
        tone: reply.matches ? 'success' : 'neutral',
        label: reply.matches
          ? translate('automation.blockTools.holdsNow', 'Met')
          : translate('automation.blockTools.notNow', 'Not met'),
        title: reply.detail,
        outcome: 'checked',
      };
}

/**
 * The path a test step names, in the document: the tested block's path with the step's own after
 * it (the engine names the tested block `0`).
 *
 * @param testedPath - Where the tested block is.
 * @param stepPath - The step's path, relative to it.
 * @returns The path in the document.
 */
export function absolutePath(testedPath: string, stepPath: string): string {
  return `${testedPath}${stepPath.replace(/^\d+/u, '')}`;
}

/** What tests a block, and stops the test under way. */
export type BlockTest = {
  readonly run: (id: string) => void;

  /** Tests everything the tree does, in order; `id` is what its light and its tag stand on. */
  readonly runAll: (id: string) => void;
  readonly stop: () => void;
};

/**
 * Tests the editor's blocks.
 *
 * @returns The test's controls.
 */
export function useBlockTest(): BlockTest {
  const document = useTreeDocument();
  const house = useEditorHouse();
  const isReduced = useReducedMotion();
  const timers = useRef<number[]>([]);

  const { getTree, subscribe } = document;

  // An edit of the document lets every tag go: they spoke of blocks that may have changed.
  useEffect(() => {
    let tested = getTree();

    useTests.getState().reset();

    const stopListening = subscribe(() => {
      if (getTree() !== tested) {
        tested = getTree();

        for (const timer of timers.current) {
          window.clearTimeout(timer);
        }

        timers.current = [];
        useTests.getState().reset();
      }
    });

    return () => {
      stopListening();

      for (const timer of timers.current) {
        window.clearTimeout(timer);
      }
    };
  }, [getTree, subscribe]);

  /**
   * Runs something later, forgotten if the tags are let go first.
   *
   * @param ms - When.
   * @param work - What.
   */
  const later = (ms: number, work: () => void): void => {
    timers.current.push(window.setTimeout(work, ms));
  };

  /**
   * Formats a failed step's reason, appending failed member names when present in `step.entities`.
   *
   * @param step - The trace step.
   * @returns Combined error note, or undefined when there is none.
   */
  const failedReasonOf = (step: TraceStep): string | undefined => {
    const failedMembers = (step.entities ?? [])
      .filter((entry) => entry.result === 'failed')
      .map((entry) => house.names.entity(entry.entityId) ?? entry.entityId);

    if (failedMembers.length === 0) {
      return step.error;
    }

    const names = failedMembers.join(', ');

    return step.error === undefined ? names : `${step.error} (${names})`;
  };

  /**
   * Plays an action's steps back on the tree.
   *
   * @param id - The block tested.
   * @param pathOf - Where a step of the test is in the tree.
   * @param reply - What the engine answered.
   */
  const replay = (
    id: string,
    pathOf: (stepPath: string) => string,
    reply: Extract<AutomationTestReply, { kind: 'action' }>,
  ): void => {
    const tests = useTests.getState();
    const tree = getTree();
    const steps = reply.steps
      .filter((step) => step.kind === 'action' && /^\d+\./u.test(step.path))
      .toSorted((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    const gap = isReduced ? 0 : STEP_MS;

    steps.forEach((step, index) => {
      const block = getBlock(tree, pathOf(step.path));

      if (block === undefined) {
        return;
      }

      const stepId = blockIdOf(block);

      later(index * gap, () => {
        if (!isReduced) {
          useTests.getState().light(stepId, true);
        }
      });
      later(index * gap + gap, () => {
        const tag = stepTag(step.result, failedReasonOf(step));
        const state = useTests.getState();

        state.light(stepId, false);
        state.tag(stepId, tag);

        if (tag?.outcome === 'worked' || tag?.outcome === 'failed') {
          state.flash(stepId, tag.outcome === 'worked' ? 'success' : 'danger');
        }
      });
    });

    later(steps.length * gap + gap, () => {
      const state = useTests.getState();
      const failed = reply.steps.find(
        (step) =>
          step.error !== undefined ||
          (step.entities?.some((entry) => entry.result === 'failed') ?? false),
      );
      // A wait tested on its own is skipped: a test does not wait.
      const own = reply.steps.find((step) => step.path === '0');
      const failedNote =
        own !== undefined && (own.entities?.some((entry) => entry.result === 'failed') ?? false)
          ? failedReasonOf(own)
          : (reply.error ?? (failed === undefined ? undefined : failedReasonOf(failed)));
      const tag =
        own?.result === 'skipped' ? stepTag('skipped') : stepTag(reply.result, failedNote, true);

      state.light(id, false);
      state.tag(id, tag);

      if (tag?.outcome === 'worked' || tag?.outcome === 'failed') {
        state.flash(id, tag.outcome === 'worked' ? 'success' : 'danger');
      }
    });
    tests.end(reply);
  };

  /**
   * Starts a test, and says what it finds on the tree.
   *
   * @param id - What its light and its tag stand on.
   * @param pathOf - Where a step of the test is in the tree.
   * @param prepared - What starts it, or what is wrong with what is tested.
   */
  const begin = (
    id: string,
    pathOf: (stepPath: string) => string,
    prepared: PreparedTest,
  ): void => {
    if ('problem' in prepared) {
      toast.warning({
        title: translate('automationTree.test.notWhole', 'Cannot be tested yet'),
        message: prepared.problem,
      });

      return;
    }

    const testId = crypto.randomUUID();
    const tests = useTests.getState();

    tests.start({ id, testId, isRunning: true, reply: null });
    tests.tag(id, {
      tone: 'running',
      label: translate('automationTree.test.testing', 'Testing…'),
      outcome: 'testing',
    });

    if (!isReduced) {
      tests.light(id, true);
    }

    prepared.start(testId).then(
      (reply) => {
        if (useTests.getState().run?.testId !== testId) {
          return;
        }

        if (reply.kind === 'action') {
          replay(id, pathOf, reply);

          return;
        }

        const state = useTests.getState();

        state.light(id, false);
        state.tag(id, checkTag(reply, house.timeZone));
        state.end(reply);
      },
      (error: unknown) => {
        if (useTests.getState().run?.testId !== testId) {
          return;
        }

        const state = useTests.getState();

        state.light(id, false);
        state.tag(id, stepTag('failed', toMessage(error), true));
        state.flash(id, 'danger');
        state.end(null);
      },
    );
  };

  return {
    /**
     * Tests a block.
     *
     * @param id - The block.
     */
    run: (id) => {
      const place = findBlock(getTree(), id);

      if (place === null) {
        return;
      }

      begin(
        id,
        (stepPath) => absolutePath(place.path, stepPath),
        document.kind.prepareTest(
          place.family,
          withoutKey(place.block as { readonly isEnabled?: boolean }, 'isEnabled'),
        ),
      );
    },

    /**
     * Tests everything the tree does, as one sequence of its actions.
     *
     * @param id - What its light and its tag stand on.
     */
    runAll: (id) => {
      begin(
        id,
        // The engine names the sequence `0`, and its actions `0.actions.N`.
        (stepPath) => stepPath.replace(/^0\.actions\./u, 'then.'),
        document.kind.prepareTest('action', { type: 'sequence', actions: getTree().then }),
      );
    },

    /** Stops the test under way. */
    stop: () => {
      const run = useTests.getState().run;

      if (run?.isRunning === true) {
        void document.kind.cancelTest(run.testId).catch(() => undefined);
      }
    },
  };
}
