import { describe, expect, it } from 'vitest';

import { scopeOf } from '../scope.js';

import { scopeCss } from './scope-css.js';

/** The scope of the package `weather`. */
const SCOPE = ':where([data-nebula-extension="package:weather"])';

describe('an extension’s stylesheet, scoped', () => {
  it('applies each rule inside the extension’s own elements, at the weight it was written', () => {
    expect(scopeCss('.card, h2 > .title { color: red }', 'package:weather')).toBe(
      `${SCOPE} .card, ${SCOPE} h2 > .title { color: red }`,
    );
  });

  it('turns the document’s root into the scope’s, inside at-rules too', () => {
    expect(
      scopeCss(
        ':root { --gap: 4px } @media (width > 600px) { body .x { gap: 1px } }',
        'package:weather',
      ),
    ).toBe(`${SCOPE} { --gap: 4px } @media (width > 600px) { ${SCOPE} .x { gap: 1px } }`);
  });

  it('scopes an integration’s cards by their kind as well as their id', () => {
    expect(scopeCss('.duo { gap: 2px }', scopeOf({ kind: 'integration', id: 'acme' }))).toBe(
      ':where([data-nebula-extension="integration:acme"]) .duo { gap: 2px }',
    );
  });

  it('leaves keyframes, nested rules and registered properties as they are', () => {
    const css =
      '@keyframes spin { from { rotate: 0 } to { rotate: 1turn } } @property --tw-x { syntax: "*"; inherits: false } .a { &:hover { color: red } }';

    expect(scopeCss(css, 'package:weather')).toBe(
      `@keyframes spin { from { rotate: 0 } to { rotate: 1turn } } @property --tw-x { syntax: "*"; inherits: false } ${SCOPE} .a { &:hover { color: red } }`,
    );
  });
});
