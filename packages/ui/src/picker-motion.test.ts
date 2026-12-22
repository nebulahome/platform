/**
 * The pickers' and tiles' motion (`theme.css`, `styles.css`): every animation they add has its
 * keyframes, and none of them plays for somebody who asked for less motion - in either of the two
 * ways that is asked.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// From the package's folder, where its tests run: under jsdom `import.meta.url` is no file URL.
const theme = readFileSync(path.resolve('src/theme.css'), 'utf8');
const styles = readFileSync(path.resolve('src/styles.css'), 'utf8');

/** The animations the picker kit adds. */
const ANIMATIONS = [
  'fall',
  'icon-swap',
  'chip-pop',
  'tile-pulse',
  'picker-in-right',
  'picker-in-left',
  'picker-swap',
];

describe('picker kit motion', () => {
  it.each(ANIMATIONS)('defines %s with its keyframes', (name) => {
    expect(theme).toContain(`--animate-${name}: ${name} `);
    expect(theme).toContain(`@keyframes ${name} {`);
  });

  it.each(ANIMATIONS)('stops %s under reduced motion, chosen or preferred', (name) => {
    expect(styles).toContain(`[data-motion='reduced'] .animate-${name},`);
    expect(styles).toContain(`:root:not([data-motion='full']) .animate-${name},`);
  });

  // Tailwind's `animate-*` are in its utilities layer: from any layer under it these rules lose.
  it("says less motion in no layer, or the animations' own rules win", () => {
    const before = styles.slice(0, styles.indexOf("[data-motion='reduced'] .animate-orbit,"));
    const code = before.replaceAll(/\/\*[\s\S]*?\*\//gu, '');

    expect(code.split('{')).toHaveLength(code.split('}').length);
  });

  it('rings a tile for as long, and as bright, as the page says', () => {
    expect(theme).toContain('--animate-tile-pulse: tile-pulse var(--pulse-ms, 900ms)');
    expect(theme).toContain('calc(var(--pulse-alpha, 0.6) * 100%)');
  });

  it('lights a row at once and fades it out', () => {
    expect(styles).toMatch(/\.row-lit\[data-active\] \{[^}]*transition-duration: 0s;/u);
  });
});
