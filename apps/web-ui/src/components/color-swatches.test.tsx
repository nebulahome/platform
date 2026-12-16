/**
 * The palette: twelve swatches, one radio group, the arrow keys moving between them.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TAG_COLORS } from '@nebulahome/contracts';
import { ColorSwatches } from '@nebulahome/ui';

describe('ColorSwatches', () => {
  it('offers every colour of the palette as one radio group', () => {
    render(<ColorSwatches label="Colour" value={null} onChange={vi.fn()} />);

    expect(screen.getByRole('radiogroup', { name: 'Colour' })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(TAG_COLORS.length);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'teal' }).checked).toBe(false);
  });

  it('marks the chosen colour, and reports a press on another', () => {
    const onChange = vi.fn();

    render(<ColorSwatches label="Colour" value="teal" onChange={onChange} />);

    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'teal' }).checked).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: 'pink' }));

    expect(onChange).toHaveBeenCalledWith('pink');
  });

  it('disables every swatch when the choice cannot be made', () => {
    // The browser refuses the press on a disabled input; what is asserted is that each one is.
    render(<ColorSwatches label="Colour" value="teal" onChange={vi.fn()} disabled />);

    for (const radio of screen.getAllByRole<HTMLInputElement>('radio')) {
      expect(radio.disabled).toBe(true);
    }
  });

  it('offers only the colours given, in their order', () => {
    render(
      <ColorSwatches
        label="Colour"
        value={null}
        colors={['teal', 'orange', 'pink']}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('aria-label'))).toEqual([
      'teal',
      'orange',
      'pink',
    ]);
  });

  it('checks Auto while no colour is chosen, and reports choosing it', () => {
    const onChoose = vi.fn();
    const { rerender } = render(
      <ColorSwatches
        label="Colour"
        value={null}
        colors={['teal', 'pink']}
        auto={{ label: 'Auto', color: 'teal', onChoose }}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Auto' }).checked).toBe(true);

    rerender(
      <ColorSwatches
        label="Colour"
        value="pink"
        colors={['teal', 'pink']}
        auto={{ label: 'Auto', color: 'teal', onChoose }}
        onChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Auto' }));

    expect(onChoose).toHaveBeenCalledOnce();
  });

  it('puts Auto first in the same radio group, so an arrow from it reaches the first swatch', () => {
    // jsdom does not move between radios on an arrow key; the browser does, inside one group by
    // name and in document order - which is what is checked.
    render(
      <ColorSwatches
        label="Colour"
        value={null}
        colors={['teal', 'pink']}
        auto={{ label: 'Auto', color: null, onChoose: vi.fn() }}
        onChange={vi.fn()}
      />,
    );

    const radios = screen.getAllByRole<HTMLInputElement>('radio');

    expect(
      radios.map((radio) => radio.getAttribute('aria-label') ?? radio.labels?.[0]?.textContent),
    ).toEqual(['Auto', 'teal', 'pink']);
    expect(new Set(radios.map((radio) => radio.name)).size).toBe(1);
  });
});
