import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ChoiceCard, ChoiceCards } from './choice-card.js';

describe('ChoiceCards', () => {
  it('names the group, and the arrows pick the next choice that can be taken', () => {
    const onFirst = vi.fn();
    const onLast = vi.fn();

    render(
      <ChoiceCards label="Blaster">
        <ChoiceCard isChosen onSelect={onFirst}>
          Hall
        </ChoiceCard>
        <ChoiceCard isChosen={false} isDisabled onSelect={vi.fn()}>
          Garage
        </ChoiceCard>
        <ChoiceCard isChosen={false} onSelect={onLast}>
          Kitchen
        </ChoiceCard>
      </ChoiceCards>,
    );

    expect(screen.getByRole('radiogroup', { name: 'Blaster' })).toBeTruthy();

    const hall = screen.getByRole('radio', { name: 'Hall' });
    const kitchen = screen.getByRole('radio', { name: 'Kitchen' });

    hall.focus();
    fireEvent.keyDown(hall, { key: 'ArrowDown' });
    expect(onLast).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(kitchen);

    fireEvent.keyDown(kitchen, { key: 'ArrowDown' });
    expect(onFirst).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(hall);
  });

  it('leaves the arrows to the fields of a choice', () => {
    const onSelect = vi.fn();

    render(
      <ChoiceCards label="Account">
        <ChoiceCard isChosen onSelect={onSelect} extra={<input aria-label="User" />}>
          Sign in
        </ChoiceCard>
      </ChoiceCards>,
    );
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'User' }), { key: 'ArrowUp' });

    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('ChoiceCard isLifted', () => {
  it('lifts under the pointer only when asked', () => {
    const { rerender } = render(
      <ChoiceCard isChosen={false} onSelect={vi.fn()} isLifted>
        Start fresh
      </ChoiceCard>,
    );

    /**
     * The card round the choice.
     *
     * @returns The card.
     */
    const card = (): HTMLElement | null => screen.getByRole('radio').parentElement;

    expect(card()?.className).toContain('hover:-translate-y-0.5');

    rerender(
      <ChoiceCard isChosen={false} onSelect={vi.fn()}>
        Start fresh
      </ChoiceCard>,
    );

    expect(card()?.className).not.toContain('hover:-translate-y-0.5');
  });
});
