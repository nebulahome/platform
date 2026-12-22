/**
 * The target a block test is about: the block checked whole against its schema first, or what is
 * wrong with it in the editor's words ("Finish it first - When › trigger 1: …").
 */
import type { z } from 'zod';

import {
  automationActionSchema,
  automationTriggerSchema,
  conditionNodeSchema,
  type AutomationTestTarget,
} from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { describePath } from '@/library/automation-draft';
import type { BlockFamily } from '@/library/block-path';

/**
 * What is wrong with a block that does not parse, in the editor's words.
 *
 * @param error - What the schema found.
 * @returns The sentence.
 */
export function problemOf(error: z.ZodError): string {
  const [issue] = error.issues;
  const where = issue === undefined ? '' : describePath(['', ...issue.path]);

  const problem = issue?.message ?? translate('automation.blockTools.itIsNotWhole', 'incomplete');

  return where === ''
    ? translate('automation.blockTools.finishItFirst', 'Complete this first: {{problem}}', {
        problem,
      })
    : translate(
        'automation.blockTools.finishItFirstWhere',
        'Complete this first - {{where}}: {{problem}}',
        {
          where,
          problem,
        },
      );
}

/**
 * The target a test is about, after checking the block is whole.
 *
 * @param family - The block's family.
 * @param block - The block.
 * @returns The target, or what is wrong with the block.
 */
export function targetOf(
  family: BlockFamily,
  block: unknown,
): { readonly target: AutomationTestTarget } | { readonly problem: string } {
  if (family === 'trigger') {
    const parsed = automationTriggerSchema.safeParse(block);

    return parsed.success
      ? { target: { kind: 'trigger', trigger: parsed.data } }
      : { problem: problemOf(parsed.error) };
  }

  if (family === 'condition') {
    const parsed = conditionNodeSchema.safeParse(block);

    return parsed.success
      ? { target: { kind: 'condition', condition: parsed.data } }
      : { problem: problemOf(parsed.error) };
  }

  const parsed = automationActionSchema.safeParse(block);

  return parsed.success
    ? { target: { kind: 'action', action: parsed.data } }
    : { problem: problemOf(parsed.error) };
}
