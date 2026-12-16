/**
 * Groups of rows to tick: the heading's tick, a row's keys, and folding.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CheckGroup, CheckRow } from '@nebulahome/ui';

describe('CheckGroup', () => {
  it('reports a partly ticked group as mixed, and toggles it', () => {
    const onToggle = vi.fn();

    render(
      <CheckGroup
        label="Lights"
        state="mixed"
        onToggle={onToggle}
        checkLabel="Every light"
        isOpen
        onOpenChange={vi.fn()}
      >
        <CheckRow state onToggle={vi.fn()} label="Select Lamp" title="Lamp" />
      </CheckGroup>,
    );

    const tick = screen.getByRole('checkbox', { name: 'Every light' });

    expect(tick.getAttribute('aria-checked')).toBe('mixed');

    fireEvent.click(tick);

    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('takes the folded rows out of reach', () => {
    const { rerender } = render(
      <CheckGroup label="Lights" isOpen onOpenChange={vi.fn()}>
        <CheckRow state={false} onToggle={vi.fn()} label="Select Lamp" title="Lamp" />
      </CheckGroup>,
    );

    expect(screen.getByRole('button', { name: /Lights/u }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(screen.getByRole('checkbox', { name: 'Select Lamp' }).closest('[inert]')).toBeNull();

    rerender(
      <CheckGroup label="Lights" isOpen={false} onOpenChange={vi.fn()}>
        <CheckRow state={false} onToggle={vi.fn()} label="Select Lamp" title="Lamp" />
      </CheckGroup>,
    );

    expect(screen.getByRole('button', { name: /Lights/u }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(
      screen.getByRole('checkbox', { name: 'Select Lamp', hidden: true }).closest('[inert]'),
    ).not.toBeNull();
  });

  it('folds at the calm pace', () => {
    const { container } = render(
      <CheckGroup label="Lights" isOpen onOpenChange={vi.fn()}>
        <CheckRow state={false} onToggle={vi.fn()} label="Select Lamp" title="Lamp" />
      </CheckGroup>,
    );

    expect(container.querySelector('.grid')?.className).toContain('duration-300');
  });

  it('names its rows without a tick of its own', () => {
    render(
      <CheckGroup label="Kitchen" note="Ground floor">
        <CheckRow state={false} onToggle={vi.fn()} label="Select Kettle" title="Kettle" />
      </CheckGroup>,
    );

    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByText('Ground floor')).toBeTruthy();
  });
});

describe('CheckRow', () => {
  it('toggles on Space and Enter, and keeps its trailing button outside the tick', () => {
    const onToggle = vi.fn();

    render(
      <CheckRow
        state={false}
        onToggle={onToggle}
        label="Select Lamp"
        title="Lamp"
        trailing={<button type="button">Choose room</button>}
      />,
    );

    const row = screen.getByRole('checkbox', { name: 'Select Lamp' });

    fireEvent.keyDown(row, { key: ' ' });
    fireEvent.keyDown(row, { key: 'Enter' });

    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(row.contains(screen.getByRole('button', { name: 'Choose room' }))).toBe(false);
  });
});
