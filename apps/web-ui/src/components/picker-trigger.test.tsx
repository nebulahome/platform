/**
 * The picker's closed face: a combobox that opens on the arrows, or on a letter as its query.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PickerTrigger } from '@nebulahome/ui';

describe('PickerTrigger', () => {
  it('is a combobox naming its list, opened by the arrows', () => {
    const onToggle = vi.fn();

    render(
      <PickerTrigger
        look="field"
        listId="rooms"
        isOpen={false}
        onToggle={onToggle}
        label="Room"
        value="Kitchen"
        note="Ground floor"
      />,
    );

    const trigger = screen.getByRole('combobox', { name: 'Room' });

    expect(trigger.getAttribute('aria-controls')).toBe('rooms');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('opens with a typed letter as the query, but not with a space or a shortcut', () => {
    const onTypeahead = vi.fn();

    render(
      <PickerTrigger
        look="field"
        listId="rooms"
        isOpen={false}
        onToggle={vi.fn()}
        onTypeahead={onTypeahead}
        label="Room"
        value="No room"
        isPlaceholder
      />,
    );

    const trigger = screen.getByRole('combobox', { name: 'Room' });

    fireEvent.keyDown(trigger, { key: ' ' });
    fireEvent.keyDown(trigger, { key: 'k', ctrlKey: true });
    fireEvent.keyDown(trigger, { key: 'k' });

    expect(onTypeahead).toHaveBeenCalledOnce();
    expect(onTypeahead).toHaveBeenCalledWith('k');
  });

  it('sums a filter up, with how many more are ticked', () => {
    render(
      <PickerTrigger
        look="facet"
        listId="rooms"
        isOpen={false}
        onToggle={vi.fn()}
        label="Area"
        summary={{ text: 'Kitchen', more: 2, isEmpty: false }}
      />,
    );

    const trigger = screen.getByRole('combobox', { name: 'Area' });

    expect(trigger.textContent).toContain('+2');
    expect(trigger.className).toContain('bg-primary/12');
  });
});
