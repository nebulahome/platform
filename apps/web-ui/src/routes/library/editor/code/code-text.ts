/**
 * A document as the Code view's text: two-space JSON, written by hand rather than by
 * `JSON.stringify` so that each block's first and last line are known as it is written: the
 * selected block is drawn as a band over its lines (Appendix C §13.3). The ids the editor gives
 * blocks live beside the draft, never in it, so there are none to strip.
 */
import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';

/** The document as text, and where each block is in it. */
export type CodeText = {
  /** The JSON. */
  readonly text: string;

  /** Each block's first and last line, 0-based, by block id. */
  readonly lines: ReadonlyMap<string, readonly [first: number, last: number]>;
};

/**
 * Writes a value as two-space JSON, line by line, recording the lines of every block met.
 *
 * @param value - The value.
 * @param blocks - The objects that are blocks.
 * @returns The text and the blocks' lines.
 */
export function serialize(value: unknown, blocks: ReadonlySet<object>): CodeText {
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
 * Edited text, written out again the Code view's way. Only JSON is needed: a document with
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
 * How many lines of edited text differ from the document's own, line by line.
 *
 * @param text - The edited text.
 * @param generated - The document's own text.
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

/**
 * What is wrong with text that is not JSON, and where: the browser's own words for it are English,
 * and count characters from the start.
 *
 * @param text - The text.
 * @param error - What reading it threw.
 * @returns "Not valid JSON, at line 12".
 */
export function notJson(text: string, error: unknown): string {
  const at = /position (\d+)/u.exec(error instanceof Error ? error.message : '')?.[1];
  const before = at === undefined ? text : text.slice(0, Number(at));

  return translate('editor.code.notJson', 'Not valid JSON, at line {{line}}', {
    line: before.split('\n').length,
  });
}
