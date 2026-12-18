/**
 * The Code view's text: the automation's definition as JSON, and the way back.
 *
 * The text is the definition only - `{ "triggers", "if", "then" }` - in two-space JSON, written by
 * hand rather than by `JSON.stringify` so that each block's first and last line are known as it
 * is written: the selected block is drawn as a band over its lines (Appendix C §13.3). The ids the
 * editor gives blocks live beside the draft, never in it, so there are none to strip.
 *
 * Text coming back is read as any stored document is: older shapes rewritten by the format's own
 * migration, then checked by its schema, the problems said in the words the save uses.
 */
import {
  forEachBlock,
  migrateDefinition,
  type AutomationDefinition,
  type ConditionNode,
} from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { emptyDraft, toCreate, type AutomationDraft } from '@/library/automation-draft';

/** The definition as text, and where each block is in it. */
export type CodeText = {
  /** The JSON. */
  readonly text: string;

  /** Each block's first and last line, 0-based, by block id. */
  readonly lines: ReadonlyMap<string, readonly [first: number, last: number]>;
};

/** What edited text says: a definition to apply, or what is wrong with it. */
export type CodeCheck =
  | { readonly ok: true; readonly definition: AutomationDefinition }
  | { readonly ok: false; readonly message: string };

/**
 * Writes a value as two-space JSON, line by line, recording the lines of every block met.
 *
 * @param value - The value.
 * @param blocks - The objects that are blocks.
 * @returns The text and the blocks' lines.
 */
function serialize(value: unknown, blocks: ReadonlySet<object>): CodeText {
  const out: string[] = [];
  const lines = new Map<string, readonly [number, number]>();

  /**
   * Writes one value at a depth.
   *
   * @param item - The value.
   * @param depth - How deep it is.
   * @param prefix - Its key, when it is in an object.
   * @param comma - The comma after it, if one follows.
   */
  const write = (item: unknown, depth: number, prefix: string, comma: string): void => {
    const pad = '  '.repeat(depth);

    if (Array.isArray(item)) {
      if (item.length === 0) {
        out.push(`${pad}${prefix}[]${comma}`);
        return;
      }

      out.push(`${pad}${prefix}[`);
      item.forEach((entry: unknown, index) => {
        write(entry, depth + 1, '', index < item.length - 1 ? ',' : '');
      });
      out.push(`${pad}]${comma}`);
      return;
    }

    if (item !== null && typeof item === 'object') {
      // What JSON leaves out of an object, left out here too.
      const entries = Object.entries(item).filter(
        ([, entry]) => entry !== undefined && typeof entry !== 'function',
      );
      const start = out.length;

      if (entries.length === 0) {
        out.push(`${pad}${prefix}{}${comma}`);
      } else {
        out.push(`${pad}${prefix}{`);
        entries.forEach(([key, entry], index) => {
          write(
            entry,
            depth + 1,
            `${JSON.stringify(key)}: `,
            index < entries.length - 1 ? ',' : '',
          );
        });
        out.push(`${pad}}${comma}`);
      }

      if (blocks.has(item)) {
        lines.set(blockIdOf(item), [start, out.length - 1]);
      }

      return;
    }

    // A hole in a list is null in JSON.
    out.push(`${pad}${prefix}${item === undefined ? 'null' : JSON.stringify(item)}${comma}`);
  };

  write(value, 0, '', '');

  return { text: out.join('\n'), lines };
}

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
 * Edited text, written out again the Code view's way. Only JSON is needed: a definition with
 * problems is formatted too, so they are easier to see.
 *
 * @param text - The text.
 * @returns The formatted text.
 * @throws {SyntaxError} When the text is not JSON.
 */
export function formatCode(text: string): string {
  return serialize(JSON.parse(text) as unknown, new Set()).text;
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

  const migrated = migrateDefinition(raw);

  if (
    !isRecord(migrated) ||
    !Array.isArray(migrated['triggers']) ||
    !Array.isArray(migrated['then'])
  ) {
    return {
      ok: false,
      message: translate(
        'automationTree.code.needsLists',
        'It needs a "triggers" list and a "then" list.',
      ),
    };
  }

  // The save's own check, for its words; the name and key are not the code's to get wrong.
  const result = toCreate({
    ...emptyDraft(),
    name: 'code',
    key: 'code',
    triggers: migrated['triggers'] as AutomationDefinition['triggers'],
    if: (migrated['if'] ?? []) as readonly ConditionNode[],
    then: migrated['then'] as AutomationDefinition['then'],
  });

  return result.ok
    ? { ok: true, definition: result.body.definition }
    : { ok: false, message: result.problems[0] ?? '' };
}

/**
 * How many lines of edited text differ from the tree's own, line by line.
 *
 * @param text - The edited text.
 * @param generated - The tree's own text.
 * @returns The number of lines changed.
 */
export function changedLines(text: string, generated: string): number {
  const edited = text.split('\n');
  const own = generated.split('\n');

  return (
    edited.reduce((count, line, index) => count + (line === own[index] ? 0 : 1), 0) +
    Math.max(0, own.length - edited.length)
  );
}
