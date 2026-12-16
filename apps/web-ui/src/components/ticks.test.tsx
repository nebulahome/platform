/**
 * The kit's selection marks drawn with the one tick (`CheckGlyph`): a swatch, a chip and a menu's
 * current item - kept mounted where they draw in and out.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ChoiceChips, ColorSwatches, MenuButton } from '@nebulahome/ui';

describe('selection ticks', () => {
  it('draws the chosen swatch’s tick and keeps the others’ hidden', () => {
    const { container } = render(
      <ColorSwatches label="Colour" value="teal" colors={['teal', 'pink']} onChange={vi.fn()} />,
    );

    const glyphs = [...container.querySelectorAll('.check-glyph')];

    expect(glyphs).toHaveLength(2);
    expect(glyphs.map((glyph) => glyph.hasAttribute('data-shown'))).toEqual([true, false]);
  });

  it('keeps a chip’s tick, drawn only while the chip is on', () => {
    const { container } = render(
      <ChoiceChips
        label="Rooms"
        hasCheck
        options={[
          { value: 'hall', label: 'Hall' },
          { value: 'attic', label: 'Attic' },
        ]}
        value={['hall']}
        onChange={vi.fn()}
      />,
    );

    const glyphs = [...container.querySelectorAll('.check-glyph')];

    expect(glyphs.map((glyph) => glyph.hasAttribute('data-shown'))).toEqual([true, false]);
  });

  it('ticks a menu’s current item', () => {
    render(
      <MenuButton
        label="Blaster"
        items={[
          { label: 'Hall', isChosen: true, onSelect: vi.fn() },
          { label: 'Garage', onSelect: vi.fn() },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Blaster' }));

    expect(
      screen.getByRole('menuitem', { name: 'Hall' }).querySelector('.check-glyph'),
    ).not.toBeNull();
    expect(
      screen.getByRole('menuitem', { name: 'Garage' }).querySelector('.check-glyph'),
    ).toBeNull();
  });
});
