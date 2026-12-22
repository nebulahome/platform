/**
 * The note a test leaves in a block's panel (Appendix C §13.1): on the block tested, how it went -
 * in how long, which way a control block went, how many blocks worked, or why it failed; on any
 * other block it reached, what it did there.
 */
import { useTranslation } from 'react-i18next';

import type { AutomationAction, AutomationTestReply } from '@nebulahome/contracts';
import { Note } from '@nebulahome/ui';

import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { stateLabel } from '@/routes/library/automation/state-choices';
import { useEditorShell } from '@/routes/library/editor/document-store';
import { findBlock } from '@/routes/library/tree/document-ops';
import { useTests } from '@/routes/library/tree/test/test-store';
import { useTree } from '@/routes/library/tree/tree-document';

/**
 * Which way a control block went in a test, from the paths its steps ran under.
 *
 * @param action - The block tested.
 * @param reply - The test's answer.
 * @param t - The translator.
 * @param caseLabel - A case's value in words.
 * @returns The words, or null for a block with no ways.
 */
function wentOf(
  action: AutomationAction,
  reply: Extract<AutomationTestReply, { kind: 'action' }>,
  t: ReturnType<typeof useTranslation>['t'],
  caseLabel: (value: string) => string,
): string | null {
  const paths = reply.steps.map((step) => step.path);
  /**
   * Whether the test ran anything under a list of the block.
   *
   * @param prefix - The list, under the block.
   * @returns True when it did.
   */
  const ran = (prefix: string): boolean => paths.some((path) => path.startsWith(`0.${prefix}.`));

  switch (action.type) {
    case 'if': {
      return ran('then')
        ? t('automationTree.test.wentThen', 'Went to Then')
        : ran('else')
          ? t('automationTree.test.wentElse', 'Went to Else')
          : null;
    }
    case 'switch': {
      const index = [...action.cases.keys()].find((at) => ran(`cases.${String(at)}`)) ?? -1;
      const value = action.cases[index]?.value;

      return value === undefined
        ? ran('default')
          ? t('automationTree.test.wentTo', 'Went to “{{branch}}”', {
              branch: t('automationTree.branches.otherwise', 'Otherwise'),
            })
          : null
        : t('automationTree.test.wentTo', 'Went to “{{branch}}”', { branch: caseLabel(value) });
    }
    case 'parallel': {
      return t('automationTree.test.ranBranches', {
        count: [...action.branches.keys()].filter((at) => ran(`branches.${String(at)}`)).length,
        defaultValue_one: 'Ran {{count}} branch',
        defaultValue_other: 'Ran {{count}} branches',
      });
    }
    case 'for':
    case 'while':
    case 'do_while':
    case 'sequence': {
      return t('automationTree.test.ranOnce', 'Ran once');
    }
    default: {
      return null;
    }
  }
}

/**
 * Renders the test's note for a block.
 *
 * @param props - The block.
 * @param props.id - Its id.
 * @returns The note, or nothing.
 */
export function TestNote(props: { readonly id: string }) {
  const { id } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const run = useTests((state) => state.run);
  const tag = useTests((state) => state.tags.get(id));
  const isTracing = useEditorShell((state) => state.traceId !== null);
  const tree = useTree();

  if (isTracing || tag === undefined || tag.outcome === 'testing' || tag.outcome === 'checked') {
    return null;
  }

  const isTested = run?.id === id;
  let words: string;

  if (!isTested) {
    words =
      tag.outcome === 'worked'
        ? t('automationTree.test.workedLast', 'Passed in last test.')
        : tag.outcome === 'failed'
          ? t('automationTree.test.failedLast', 'Failed in last test: {{reason}}.', {
              reason: tag.reason ?? '—',
            })
          : t('automationTree.test.skippedLast', 'Skipped in test: tests skip waits.');
  } else if (tag.outcome === 'skipped') {
    words = t(
      'automationTree.test.skippedTested',
      'Skipped: tests skip waits. Following blocks would run immediately.',
    );
  } else if (tag.outcome === 'failed') {
    words = t('automationTree.test.failedTested', 'Test failed: {{reason}}.', {
      reason: tag.reason ?? '—',
    });
  } else {
    const reply = run.reply?.kind === 'action' ? run.reply : null;
    const block = findBlock(tree, id)?.block as AutomationAction | undefined;
    const switchEntity = block?.type === 'switch' ? house.entityOf(block.entityId) : undefined;
    const went =
      reply === null || block === undefined
        ? null
        : wentOf(block, reply, t, (value) => stateLabel(value, switchEntity));
    const worked =
      reply === null
        ? 0
        : reply.steps.filter(
            (step) =>
              /^\d+\./u.test(step.path) &&
              step.kind === 'action' &&
              (step.result === 'ok' || step.result === 'partial'),
          ).length;
    const extra = [
      went,
      worked === 0
        ? null
        : t('automationTree.test.blocksWorked', {
            count: worked,
            defaultValue_one: '{{count}} block worked',
            defaultValue_other: '{{count}} blocks worked',
          }),
    ].filter((part): part is string => part !== null);

    words = t('automationTree.test.workedTested', 'Test passed in {{seconds}} s.{{more}}', {
      seconds: reply === null ? '—' : (reply.durationMs / 1000).toFixed(1),
      more: extra.length === 0 ? '' : ` ${extra.join(', ')}.`,
    });
  }

  return (
    <div className="mx-4 mb-3.5 animate-rise">
      <Note
        tone={
          tag.outcome === 'worked' ? 'success' : tag.outcome === 'failed' ? 'danger' : 'neutral'
        }
      >
        {words}
      </Note>
    </div>
  );
}
