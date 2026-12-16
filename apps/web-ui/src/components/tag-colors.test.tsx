/**
 * The palette's hue classes: one per colour, each setting `--hue` to that colour's token.
 */
import { describe, expect, it } from 'vitest';

import { TAG_COLORS } from '@nebulahome/contracts';
import { NEUTRAL_HUE_CLASS, TAG_HUE_CLASSES } from '@nebulahome/ui';

describe('TAG_HUE_CLASSES', () => {
  it('sets the hue of every palette colour to its own token', () => {
    for (const color of TAG_COLORS) {
      expect(TAG_HUE_CLASSES[color]).toBe(`[--hue:var(--color-tag-${color})]`);
    }
  });

  it('greys out something with no colour', () => {
    expect(NEUTRAL_HUE_CLASS).toBe('[--hue:var(--color-foreground-muted)]');
  });
});
