/**
 * The Code view's text for an automation: its definition as JSON, and the way back.
 *
 * The text is the definition only - `{ "triggers", "if", "then" }`. Text coming back is checked by
 * the format's schema, the problems said in the words the save uses.
 */
import { forEachBlock, type AutomationDefinition, type ConditionNode } from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { emptyDraft, toCreate, type AutomationDraft } from '@/library/automation-draft';
import { serialize, type CodeText } from '@/routes/library/editor/code/code-text';

/** What edited text says: a definition to apply, or what is wrong with it. */
export type CodeCheck =
  | { readonly ok: true; readonly definition: AutomationDefinition }
  | { readonly ok: false; readonly message: string };

/**
 * The draft's definition as the Code view shows it.
 *
 * @param draft - The automation being written.
 * @returns The text and each block's lines.
 */
export function definitionToCode(
  draft: Pick<AutomationDraft, 'triggers' | 'if' | 'then'>,
): CodeText {
  const definition = { triggers: draft.triggers, if: draft.if, then: draft.then };
  const blocks = new Set<object>();

  forEachBlock(definition, (visited) => {
    blocks.add(visited.block);
  });

  return serialize(definition, blocks);
}

/**
 * Whether a value is a plain object.
 *
 * @param value - The value.
 * @returns True for an object that is not a list.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Reads edited text back into a definition.
 *
 * @param text - The text.
 * @returns The definition, or the first problem in it.
 */
export function readCode(text: string): CodeCheck {
  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }

  if (!isRecord(raw) || !Array.isArray(raw['triggers']) || !Array.isArray(raw['then'])) {
    return {
      ok: false,
      message: translate(
        'automationTree.code.needsLists',
        'Requires both "triggers" and "then" arrays.',
      ),
    };
  }

  // The save's own check, for its words; the name and key are not the code's to get wrong.
  const result = toCreate({
    ...emptyDraft(),
    name: 'code',
    key: 'code',
    triggers: raw['triggers'] as AutomationDefinition['triggers'],
    if: (raw['if'] ?? []) as readonly ConditionNode[],
    then: raw['then'] as AutomationDefinition['then'],
  });

  return result.ok
    ? { ok: true, definition: result.body.definition }
    : { ok: false, message: result.problems[0] ?? '' };
}
