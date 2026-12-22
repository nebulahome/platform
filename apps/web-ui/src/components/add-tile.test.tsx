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

  it('staggers its slots and dots as the page asks', () => {
    render(
      <AddTile
        label="New tag"
        colors={['orange', 'teal']}
        slots={[<i key="a">a</i>, <i key="b">b</i>]}
        slotDelay={60}
        dotStagger={25}
        onPress={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', { name: 'New tag' });

    expect(
      [...button.querySelectorAll<HTMLElement>('.add-tile-slot')].map((slot) =>
        slot.style.getPropertyValue('--d'),
      ),
    ).toEqual(['60ms', '115ms']);
    expect(
      [...button.querySelectorAll<HTMLElement>('.add-tile-dot')].map((dot) =>
        dot.style.getPropertyValue('--d'),
      ),
    ).toEqual(['0ms', '25ms']);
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

  it('writes a line in the dots’ place, and says it opens a menu', () => {
    const { container } = render(
      <AddTile
        label="Add a container"
        note="An image or a compose file"
        slots={[]}
        aria-haspopup="menu"
        aria-expanded={false}
        onPress={vi.fn()}
      />,
    );
    const button = screen.getByRole('button', { name: /Add a container/u });

    expect(button.textContent).toContain('An image or a compose file');
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(container.querySelector('.add-tile-dots')).toBeNull();
  });

  it('as a row is one line, with its plus and its label alone', () => {
    const onPress = vi.fn();

    render(<AddTile look="row" label="Add a page" aria-expanded={false} onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Add a page' });

    fireEvent.click(button);

    expect(onPress).toHaveBeenCalledWith(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.querySelector('.add-tile-slot, .add-tile-dots')).toBeNull();
  });
});
