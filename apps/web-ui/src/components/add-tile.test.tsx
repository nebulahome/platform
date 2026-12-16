/**
 * The add tile: one button, named, with its dots and slots, handing itself back when pressed.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AddTile } from '@nebulahome/ui';

describe('AddTile', () => {
  it('is one button that hands itself back to open the form out of', () => {
    const onPress = vi.fn();

    render(
      <AddTile
        label="Add room"
        ariaLabel="Add a room to Ground floor"
        colors={['orange', 'teal', 'pink']}
        slots={[<i key="a">a</i>, <i key="b">b</i>]}
        onPress={onPress}
      />,
    );

    const button = screen.getByRole('button', { name: 'Add a room to Ground floor' });

    fireEvent.click(button);

    expect(onPress).toHaveBeenCalledWith(button);
    expect(button.querySelectorAll('.add-tile-dot')).toHaveLength(3);
    expect(button.querySelectorAll('.add-tile-slot')).toHaveLength(2);
  });

  it('staggers its slots and dots', () => {
    render(
      <AddTile
        label="New tag"
        colors={['orange', 'teal']}
        slots={[<i key="a">a</i>, <i key="b">b</i>]}
        onPress={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', { name: 'New tag' });
    const slots = [...button.querySelectorAll<HTMLElement>('.add-tile-slot')];
    const dots = [...button.querySelectorAll<HTMLElement>('.add-tile-dot')];

    expect(slots.map((slot) => slot.style.getPropertyValue('--d'))).toEqual(['80ms', '135ms']);
    expect(dots.map((dot) => dot.style.getPropertyValue('--d'))).toEqual(['0ms', '30ms']);
  });
});
