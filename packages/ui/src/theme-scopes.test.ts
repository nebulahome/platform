/**
 * The dark theme set on part of a page (`[data-theme='dark']` in `styles.css`) has to say again
 * what `@theme` says on the root, for every token the light theme changes: a token added to the
 * light theme, or a dark value changed in `theme.css`, without the other leaves a dark page with
 * one light colour in it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The text between a rule's braces.
 *
 * @param text - The stylesheet.
 * @param opener - The rule's selector, as written.
 * @returns Its body.
 * @throws {Error} When the stylesheet has no such rule.
 */
function bodyOf(text: string, opener: string): string {
  const start = text.indexOf('{', text.indexOf(opener));
  let depth = 0;

  for (let at = start; at < text.length; at += 1) {
    if (text[at] === '{') {
      depth += 1;
    } else if (text[at] === '}') {
      depth -= 1;

      if (depth === 0) {
        return text.slice(start + 1, at);
      }
    }
  }

  throw new Error(`No rule ${opener}`);
}

/**
 * The custom properties a rule sets.
 *
 * @param body - The rule's body.
 * @returns Name to value, whitespace folded.
 */
function propertiesOf(body: string): Map<string, string> {
  const uncommented = body.replaceAll(/\/\*[\s\S]*?\*\//gu, '');

  return new Map(
    [...uncommented.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/gu)].map((match) => [
      match[1] ?? '',
      (match[2] ?? '').trim().replaceAll(/\s+/gu, ' '),
    ]),
  );
}

// From the package's folder, where its tests run: under jsdom `import.meta.url` is no file URL.
const theme = readFileSync(path.resolve('src/theme.css'), 'utf8');
const styles = readFileSync(path.resolve('src/styles.css'), 'utf8');

describe('the theme on part of a page', () => {
  it("sets every token the light theme changes, with @theme's dark value", () => {
    const dark = propertiesOf(bodyOf(theme, '@theme static'));
    const light = propertiesOf(bodyOf(styles, "[data-theme='light'] {"));
    const scoped = propertiesOf(bodyOf(styles, "[data-theme='dark'] {"));

    expect([...scoped.keys()]).toEqual([...light.keys()]);

    for (const [name, value] of scoped) {
      expect({ name, value }).toEqual({ name, value: dark.get(name) });
    }
  });
});
