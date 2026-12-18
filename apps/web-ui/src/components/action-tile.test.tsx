/**
 * A panel's action tiles, the weekday picker's presets and the run strip.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ActionTile, ActionTiles, RunStrip, WeekdayPicker } from '@nebulahome/ui';

describe('ActionTile', () => {
  it('runs on a press, and cannot be pressed again while at work', () => {
    const onPress = vi.fn();
    const { rerender } = render(
      <ActionTiles>
        <ActionTile icon="play" label="Test" title="Run only this block, now" onPress={onPress} />
      </ActionTiles>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Test' }));

    expect(onPress).toHaveBeenCalledTimes(1);

    rerender(
      <ActionTiles>
        <ActionTile icon="play" label="Testing…" isBusy onPress={onPress} />
      </ActionTiles>,
    );

    const busy = screen.getByRole('button', { name: 'Testing…' });

    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy.hasAttribute('disabled')).toBe(true);
  });
});

describe('WeekdayPicker presets', () => {
  it('says the days in words and chooses them at once', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <WeekdayPicker label="Days" value={['saturday', 'sunday']} onChange={onChange} hasPresets />,
    );

    expect(screen.getByText('Weekends')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Weekdays' }));

    expect(onChange).toHaveBeenLastCalledWith([
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Every day' }));

    expect(onChange).toHaveBeenLastCalledWith([]);

    rerender(
      <WeekdayPicker label="Days" value={['monday', 'wednesday']} onChange={onChange} hasPresets />,
    );

    expect(screen.getByText('Mon, Wed')).toBeTruthy();
  });
});

describe('RunStrip', () => {
  const runs = [
    { id: 'a', result: 'success', title: 'Done · 18:00' },
    { id: 'b', result: 'failed', title: 'Failed · 19:00' },
  ] as const;

  it('fills the slots not run yet with dots, the runs at the right', () => {
    render(<RunStrip label="Last runs of Goodnight" runs={runs} slots={4} />);

    const strip = screen.getByRole('img', { name: 'Last runs of Goodnight' });

    expect(strip.children).toHaveLength(4);
    expect(strip.lastElementChild?.getAttribute('title')).toBe('Failed · 19:00');
  });

  it('draws a run on the tree from the dock, the current one marked', () => {
    const onPick = vi.fn();

    render(<RunStrip label="Last runs" size="dock" runs={runs} currentId="b" onPick={onPick} />);

    expect(
      screen.getByRole('button', { name: 'Failed · 19:00' }).getAttribute('aria-current'),
    ).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Done · 18:00' }));

    expect(onPick).toHaveBeenCalledWith('a');
  });
});
