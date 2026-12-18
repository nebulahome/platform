/**
 * The segmented control's icon-only options: only their icons are drawn, and their labels are still
 * what a screen reader hears and what the tooltip says.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Segmented } from '@nebulahome/ui';

describe('Segmented', () => {
  it('draws only icons, and still names each option', () => {
    const onChange = vi.fn();

    render(
      <Segmented
        label="Preview width"
        isIconOnly
        options={[
          { value: 'phone', label: 'Phone', icon: 'house' },
          { value: 'desktop', label: 'Desktop', icon: 'tag' },
        ]}
        value="phone"
        onChange={onChange}
      />,
    );

    const desktop = screen.getByRole('radio', { name: 'Desktop' });

    expect(screen.queryByText('Desktop')).toBeNull();
    expect(desktop.closest('label')?.getAttribute('title')).toBe('Desktop');

    fireEvent.click(desktop);

    expect(onChange).toHaveBeenCalledWith('desktop');
  });

  it('keeps the words of an option with an icon', () => {
    render(
      <Segmented
        label="Theme"
        options={[{ value: 'dark', label: 'Dark', icon: 'house' }]}
        value="dark"
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText('Dark')).toBeTruthy();
  });

  it('tints the chosen pill with its lane only when asked', () => {
    const { container, rerender } = render(
      <Segmented
        label="Mode"
        options={[{ value: 'a', label: 'A' }]}
        value="a"
        onChange={vi.fn()}
      />,
    );
    const pill = (): string => container.querySelector('.segment-pill')?.className ?? '';

    expect(pill()).toContain('bg-surface-high');
    expect(pill()).not.toContain('--lane');

    rerender(
      <Segmented
        label="Mode"
        tone="lane"
        options={[{ value: 'a', label: 'A' }]}
        value="a"
        onChange={vi.fn()}
      />,
    );

    expect(pill()).toContain('var(--lane)');
  });
});
