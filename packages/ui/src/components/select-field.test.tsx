import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SelectField } from './select-field.js';

const GROUPED_OPTIONS = [
  { value: 'sunrise', label: 'Sunrise', group: 'Sunrise and sunset', note: 'Sun rises' },
  { value: 'sunset', label: 'Sunset', group: 'Sunrise and sunset', note: 'Sun sets' },
  { value: 'dawn', label: 'Civil dawn', group: 'Twilight', note: '6 degrees below' },
  { value: 'dusk', label: 'Civil dusk', group: 'Twilight', note: '6 degrees below' },
];

describe('SelectField grouped scrolling and trigger display', () => {
  const scrollIntoView = vi.fn();
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'scrollIntoView',
  );

  beforeEach(() => {
    scrollIntoView.mockReset();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
  });

  afterEach(() => {
    if (originalDescriptor === undefined) {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    } else {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalDescriptor);
    }
  });

  it('shows the option label cleanly without group prefix or note on grouped options', () => {
    render(
      <SelectField
        label="Moment"
        hasNote
        options={GROUPED_OPTIONS}
        value="sunset"
        onChange={vi.fn()}
      />,
    );

    const combobox = screen.getByRole('combobox');

    expect(combobox.textContent).toBe('Sunset');
    expect(combobox.textContent).not.toContain('Sunrise and sunset');
    expect(combobox.textContent).not.toContain('Sun sets');

    fireEvent.click(combobox);
    expect(screen.getByText('Sunrise and sunset')).toBeTruthy();
    expect(screen.getByText('Twilight')).toBeTruthy();
    expect(screen.getByRole('option', { name: /Sunset/u }).textContent).toContain('Sun sets');
  });

  it('scrolls the matched option on open and keyboard navigation, never on mouseEnter', () => {
    render(
      <SelectField label="Moment" options={GROUPED_OPTIONS} value="dawn" onChange={vi.fn()} />,
    );

    const combobox = screen.getByRole('combobox');

    fireEvent.click(combobox);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.instances[0]).toBe(
      screen.getByRole('option', { name: /Civil dawn/u }),
    );

    // Hovering an option must not jump the scroll position.
    scrollIntoView.mockClear();
    fireEvent.mouseEnter(screen.getByRole('option', { name: /Sunrise/u }));
    expect(scrollIntoView).not.toHaveBeenCalled();

    // Keyboard navigation scrolls the target option into view by data-option-index.
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.instances[0]).toBe(screen.getByRole('option', { name: /Sunset/u }));
  });
});
