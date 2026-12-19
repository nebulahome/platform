import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ChoiceChips } from './choice-chips.js';
import { IconWell } from './icon-well.js';
import { PickerTrigger } from './picker-trigger.js';
import { SearchField } from './search-field.js';
import { Segmented } from './segmented.js';
import { SelectField } from './select-field.js';

describe('PickerTrigger variants', () => {
  it('supports medium size, dialog popup, trailing, invalid, title, mono and kept value', () => {
    const onToggle = vi.fn();

    render(
      <PickerTrigger
        look="field"
        size="medium"
        popup="dialog"
        isOpen={false}
        onToggle={onToggle}
        label="Target"
        title="Open target picker"
        isInvalid
        isValueKept
        isValueMono
        valueKey="missing-1"
        lead={<span data-testid="lead">L</span>}
        value="light.old_lamp"
        note="Missing"
        trailing="3 members"
      />,
    );

    const button = screen.getByRole('button', { name: 'Target' });

    expect(button.getAttribute('role')).toBeNull();
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    expect(button.getAttribute('aria-controls')).toBeNull();
    expect(button.getAttribute('aria-invalid')).toBe('true');
    expect(button.getAttribute('title')).toBe('Open target picker');
    expect(button.className).toContain('h-control-field');
    expect(button.className).toContain('pl-1.25');
    expect(button.className).toContain('pr-2.5');
    expect(button.className).toContain('border-danger');

    const value = screen.getByText('light.old_lamp');
    expect(value.className).toContain('shrink-0');
    expect(value.className).toContain('font-mono');
    expect(value.className).toContain('text-mono-ui');

    const note = screen.getByText('Missing');
    expect(note.className).toContain('shrink-[100]');
    expect(note.className).toContain('truncate');

    expect(screen.getByText('3 members').className).toContain('tabular-nums');
  });

  it('keeps the listbox combobox contract by default', () => {
    render(
      <PickerTrigger
        look="field"
        listId="rooms"
        isOpen={false}
        onToggle={vi.fn()}
        label="Room"
        value="Kitchen"
        note="Ground floor"
      />,
    );

    const combobox = screen.getByRole('combobox', { name: 'Room' });

    expect(combobox.getAttribute('aria-haspopup')).toBe('listbox');
    expect(combobox.getAttribute('aria-controls')).toBe('rooms');
    expect(combobox.className).toContain('h-11');
    expect(screen.getByText('Ground floor').className).toContain('shrink-0');
  });
});

describe('IconWell size 26', () => {
  it('renders the 26 px chip well classes', () => {
    render(
      <IconWell size={26}>
        <span>I</span>
      </IconWell>,
    );

    const well = screen.getByText('I').parentElement;
    expect(well?.className).toContain('size-6.5');
    expect(well?.className).toContain('rounded-chip');
  });
});

describe('Segmented meta and marker', () => {
  it('renders option meta counts and a labelled marker dot', () => {
    render(
      <Segmented
        label="Domain"
        value="light"
        onChange={vi.fn()}
        options={[
          { value: 'light', label: 'Lights', meta: '4', marker: true, markerLabel: 'Selected' },
          { value: 'switch', label: 'Switches', meta: '2' },
        ]}
      />,
    );

    expect(screen.getByText('4').className).toContain('tabular-nums');
    expect(screen.getByText('2').className).toContain('tabular-nums');

    const marker = screen.getByRole('img', { name: 'Selected' });
    expect(marker.className).toContain('animate-chip-pop');
    expect(marker.className).toContain('bg-primary');
  });
});

describe('SelectField meta', () => {
  it('shows option meta in the closed field and at the end of list rows', () => {
    const previous = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });

    try {
      render(
        <SelectField
          label="Domain"
          value="light"
          onChange={vi.fn()}
          options={[
            { value: 'light', label: 'Lights', meta: '4' },
            { value: 'switch', label: 'Switches', meta: '2' },
          ]}
        />,
      );

      const trigger = screen.getByRole('combobox', { name: /Domain/ });
      expect(trigger.textContent).toContain('4');

      fireEvent.click(trigger);

      const switchOption = screen.getByRole('option', { name: /Switches/ });
      expect(switchOption.textContent).toContain('2');
      expect(switchOption.lastElementChild?.className).toContain('ml-auto');
      expect(switchOption.lastElementChild?.className).toContain('tabular-nums');
    } finally {
      if (previous === undefined) {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      } else {
        Object.defineProperty(Element.prototype, 'scrollIntoView', previous);
      }
    }
  });
});

describe('SearchField box size', () => {
  it('defaults look="box" to large and supports medium height and radius', () => {
    const { rerender } = render(
      <SearchField look="box" value="" onChange={vi.fn()} placeholder="Search items" />,
    );

    const largeInput = screen.getByRole('searchbox');
    expect(largeInput.className).toContain('h-11');
    expect(largeInput.className).toContain('rounded-tile');

    rerender(
      <SearchField
        look="box"
        size="medium"
        value=""
        onChange={vi.fn()}
        placeholder="Search items"
      />,
    );

    const mediumInput = screen.getByRole('searchbox');
    expect(mediumInput.className).toContain('h-control-field');
    expect(mediumInput.className).toContain('rounded-field');
  });
});

describe('ChoiceChips exclude tone and title', () => {
  it('strikes through chosen chips, dims their leading mark, hides checks, and sets titles', () => {
    const { container } = render(
      <ChoiceChips
        label="Exclude"
        tone="exclude"
        hasCheck
        value={['a']}
        onChange={vi.fn()}
        options={[
          {
            value: 'a',
            label: 'Hall lamp',
            title: 'Excluded. Press to put it back.',
            leading: <span data-testid="lead-a">A</span>,
          },
          {
            value: 'b',
            label: 'Desk lamp',
            title: 'Press to exclude',
            leading: <span data-testid="lead-b">B</span>,
          },
        ]}
      />,
    );

    const labels = container.querySelectorAll('label');
    const chosen = labels[0];
    const unchosen = labels[1];

    expect(chosen?.getAttribute('title')).toBe('Excluded. Press to put it back.');
    expect(chosen?.className).toContain('border-dashed');
    expect(chosen?.className).toContain('line-through');
    expect(chosen?.className).toContain('bg-transparent');
    expect(screen.getByTestId('lead-a').parentElement?.className).toContain('opacity-40');
    expect(container.querySelector('svg')).toBeNull();

    expect(unchosen?.getAttribute('title')).toBe('Press to exclude');
    expect(unchosen?.className).not.toContain('line-through');
    expect(screen.getByTestId('lead-b').parentElement?.className).not.toContain('opacity-40');
  });
});
