import { describe, expect, it } from 'vitest';

import type { AutomationAction } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import { emptyDraft, type AutomationDraft } from '@/library/automation-draft';
import { definitionToCode, readCode } from '@/routes/library/automation-tree/code/code-json';
import { changedLines, formatCode } from '@/routes/library/editor/code/code-text';

/**
 * A draft with a trigger, a condition and an If holding a wait.
 *
 * @returns The draft.
 */
function draft(): AutomationDraft {
  return {
    ...emptyDraft(),
    triggers: [{ type: 'manual' }],
    if: [{ type: 'sun', phase: 'night' }],
    then: [
      {
        type: 'if',
        conditions: [],
        then: [{ type: 'wait_duration', durationMs: 1000 }],
      },
    ] as AutomationAction[],
  };
}

describe('definitionToCode', () => {
  it('writes the definition as two-space JSON', () => {
    const value = draft();
    const { text } = definitionToCode(value);

    expect(text).toBe(
      JSON.stringify({ triggers: value.triggers, if: value.if, then: value.then }, null, 2),
    );
  });

  it('records each block’s first and last line by its id', () => {
    const value = draft();
    const { text, lines } = definitionToCode(value);
    const rows = text.split('\n');
    const wait = (value.then[0] as unknown as { then: AutomationAction[] }).then[0]!;
    const [first, last] = lines.get(blockIdOf(wait))!;

    expect(lines.get(blockIdOf(value.triggers[0]!))).toEqual([2, 4]);
    expect(lines.get(blockIdOf(value.if[0]!))).toEqual([7, 10]);
    expect(lines.get(blockIdOf(value.then[0]!))).toEqual([13, 22]);
    expect(rows.slice(first, last + 1)).toEqual([
      '        {',
      '          "type": "wait_duration",',
      '          "durationMs": 1000',
      '        }',
    ]);
  });
});

describe('readCode', () => {
  it('reads valid text back into a definition', () => {
    const read = readCode(definitionToCode(draft()).text);

    expect(read.ok).toBe(true);
  });

  it('says what JSON that does not parse is', () => {
    const read = readCode('{ "triggers": [');

    expect(read.ok).toBe(false);
  });

  it('needs a triggers list and a then list', () => {
    expect(readCode('{ "triggers": [] }')).toEqual({
      ok: false,
      message: 'Requires both "triggers" and "then" arrays.',
    });
  });

  it('says the problems in the save’s words', () => {
    const read = readCode('{ "triggers": [], "then": [{ "type": "stop" }] }');

    expect(read).toEqual({ ok: false, message: 'When: add a trigger' });
  });

  it('refuses an older shape with actions instead of then', () => {
    const read = readCode(
      '{ "triggers": [{ "type": "manual" }], "actions": [{ "type": "stop" }] }',
    );

    expect(read).toEqual({
      ok: false,
      message: 'Requires both "triggers" and "then" arrays.',
    });
  });
});

describe('formatCode', () => {
  it('writes JSON out again with two spaces', () => {
    expect(formatCode('{"a":[1,true,null],"b":{}}')).toBe(
      '{\n  "a": [\n    1,\n    true,\n    null\n  ],\n  "b": {}\n}',
    );
  });
});

describe('changedLines', () => {
  it('counts lines that differ, and lines taken away', () => {
    expect(changedLines('a\nb\nc', 'a\nb\nc')).toBe(0);
    expect(changedLines('a\nx\nc', 'a\nb\nc')).toBe(1);
    expect(changedLines('a', 'a\nb\nc')).toBe(2);
    expect(changedLines('a\nb\nc\nd', 'a\nb\nc')).toBe(1);
  });
});
