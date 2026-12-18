import { describe, expect, it } from 'vitest';

import {
  absolutePath,
  checkTag,
  stepTag,
} from '@/routes/library/automation-tree/test/use-block-test';

describe('block tests', () => {
  it('places a step in the document under the block tested', () => {
    expect(absolutePath('then.2', '0')).toBe('then.2');
    expect(absolutePath('then.2', '0.then.1')).toBe('then.2.then.1');
    expect(absolutePath('then.0.else.1', '0.branches.0.0')).toBe('then.0.else.1.branches.0.0');
  });

  it('tags a step by how it ended: partial worked, cancelled none', () => {
    expect(stepTag('ok')?.outcome).toBe('worked');
    expect(stepTag('partial')?.outcome).toBe('worked');
    expect(stepTag('failed', 'No answer')).toMatchObject({
      outcome: 'failed',
      reason: 'No answer',
    });
    expect(stepTag('skipped')?.title).toBe('A test does not wait');
    expect(stepTag('cancelled')).toBeNull();
  });

  it('says what a check found', () => {
    expect(checkTag({ kind: 'condition', value: false, steps: [] }, 'UTC')?.label).toBe('Not now');
    expect(
      checkTag(
        { kind: 'trigger', matches: null, nextAt: null, detail: '', problem: 'Never' },
        'UTC',
      ),
    ).toMatchObject({ tone: 'warning', label: 'Cannot fire' });
  });
});
