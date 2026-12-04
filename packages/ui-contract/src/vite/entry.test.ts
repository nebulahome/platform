import { describe, expect, it } from 'vitest';

import { uiEntryCode } from './entry.js';

describe('an interface’s entry', () => {
  it('says the contract, and only the parts it was given', () => {
    const code = uiEntryCode({ cards: '{ duo: () => import("/x/cards/duo/card.tsx") }' }, [
      { language: 'it', file: 'C:\\x\\locales\\it.json' },
    ]);

    expect(code).toBe(
      [
        'export default {',
        "  kind: 'nebula.ui',",
        '  contract: "2.0",',
        '  cards: { duo: () => import("/x/cards/duo/card.tsx") },',
        '  locales: {',
        '    "it": () => import("C:/x/locales/it.json"),',
        '  },',
        '};',
      ].join('\n'),
    );
  });

  it('puts the prelude first, and every part a package has', () => {
    const code = uiEntryCode(
      {
        prelude: ['import definition from "/x/nebula.config.ts";', 'const ui = definition.ui;'],
        page: 'ui.page?.component',
        background: 'ui.background?.component',
        cards: 'ui.cards ?? {}',
        entityViews: 'ui.entityViews ?? {}',
      },
      [],
    );

    expect(code.split('\n')).toEqual([
      'import definition from "/x/nebula.config.ts";',
      'const ui = definition.ui;',
      'export default {',
      "  kind: 'nebula.ui',",
      '  contract: "2.0",',
      '  page: ui.page?.component,',
      '  background: ui.background?.component,',
      '  cards: ui.cards ?? {},',
      '  entityViews: ui.entityViews ?? {},',
      '  locales: {',
      '  },',
      '};',
    ]);
  });
});
