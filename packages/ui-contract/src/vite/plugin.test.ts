import { describe, expect, it } from 'vitest';

import { withoutComments } from './plugin.js';

describe('withoutComments', () => {
  it('drops block and line comments, so a doc example is not a said key', () => {
    const code = [
      "/** Example: t('clients.title', 'Clients') */",
      "const a = t('card.on', 'On'); // t('card.off', 'Off')",
      "const url = 'http://example.com';",
    ].join('\n');

    const kept = withoutComments(code);

    expect(kept).not.toContain('clients.title');
    expect(kept).not.toContain('card.off');
    expect(kept).toContain("t('card.on', 'On')");
    expect(kept).toContain('http://example.com');
  });
});
