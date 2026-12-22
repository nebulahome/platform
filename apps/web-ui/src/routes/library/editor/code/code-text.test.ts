import { describe, expect, it } from 'vitest';

import { notJson } from './code-text';

/**
 * Says what is wrong with some text, as reading it does.
 *
 * @param text - The text.
 * @returns The message.
 */
function problemOf(text: string): string {
  try {
    JSON.parse(text);
  } catch (error) {
    return notJson(text, error);
  }

  return '';
}

describe('notJson', () => {
  it('says the line, and the last one when the text ends too soon', () => {
    expect(problemOf('{\n  "a": 1,\n  b: 2\n}')).toBe('Not valid JSON, at line 3');
    expect(problemOf('{\n  "a": 1')).toBe('Not valid JSON, at line 2');
  });
});
