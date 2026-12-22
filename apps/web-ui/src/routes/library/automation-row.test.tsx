/**
 * One automation, as the list draws it: its icon and name over its description, how its last run
 * went or that it runs now, its strip of last runs, its mode, its switch and its menu.
 *
 * The case that matters most is the malformed one. `definition` is a `jsonb` column that existed
 * before anything validated it, so a row written by an earlier build — or by hand, or by a
 * migration — can hold anything at all. A row that throws on it takes the whole list down with
 * it, and the page then shows nothing rather than showing the other nine automations, which is
 * the failure people report as "automations is broken".
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { entityIdSchema, type AutomationView } from '@nebulahome/contracts';

import { AutomationRow, type AutomationRowProps } from './automation-row';

/**
 * An entity address, as the type system insists on having one.
 *
 * @param value - The address.
 * @returns The same address, as an address.
 */
const entity = (value: string) => entityIdSchema.parse(value);

/** A rule that says something. */
const AUTOMATION: AutomationView = {
  id: '00000000-0000-4000-8000-000000000001',
  key: 'evening_lights',
  name: 'Evening lights',
  description: 'Warm light when someone comes in after sunset.',
  definition: {
    triggers: [{ type: 'sun', event: 'sunset', offsetMinutes: -15 }],
    if: [
      {
        type: 'entity',
        target: { kind: 'entity', entityId: entity('person.mattia') },
        members: 'all',
        match: { kind: 'state', states: ['home'] },
      },
    ],
    then: [
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('light.hallway_ceiling') },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
      },
    ],
  },
  mode: 'single',
  maxRuntimeMs: 300_000,
  isEnabled: true,
  lastTriggeredAt: null,
  lastRun: null,
  icon: null,
  recentRuns: [],
  missing: { entities: [], areas: [], tags: [] },
};

/**
 * Renders one row with its handlers stubbed.
 *
 * @param automation - What to draw.
 * @param more - The row's other props.
 * @returns The handlers, for asserting against.
 */
function renderRow(automation: AutomationView, more: Partial<AutomationRowProps> = {}) {
  const onOpen = vi.fn();
  const onToggle = vi.fn();
  const onDelete = vi.fn();

  render(
    <MemoryRouter>
      <ul>
        <AutomationRow
          automation={automation}
          isBusy={false}
          menu={[{ label: 'Delete', tone: 'danger', onSelect: onDelete }]}
          onOpen={onOpen}
          onToggle={onToggle}
          {...more}
        />
      </ul>
    </MemoryRouter>,
  );

  return { onOpen, onToggle, onDelete };
}

/**
 * A run of the strip.
 *
 * @param minute - When, past 18:00.
 * @param result - How it ended.
 * @returns The run.
 */
const run = (minute: number, result: AutomationView['recentRuns'][number]['result']) => ({
  id: `00000000-0000-4000-8000-0000000000${String(minute).padStart(2, '0')}`,
  time: new Date(Date.UTC(2026, 11, 18, 18, minute)),
  result,
});

describe('AutomationRow', () => {
  it('names it over its description, and opens the editor from anywhere on the row', () => {
    const { onOpen } = renderRow(AUTOMATION);

    expect(screen.getByText('Evening lights')).toBeTruthy();
    expect(screen.getByText('Warm light when someone comes in after sunset.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open Evening lights' }));

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(Object.keys(onOpen.mock.calls[0]?.[0] as object)).toEqual(['morphFrom']);
  });

  it('says it names an entity the house does not have, in place of its description', () => {
    renderRow({
      ...AUTOMATION,
      missing: { entities: [entity('light.porch')], areas: [], tags: [] },
    });

    expect(screen.getByText(/missing entity: cannot run/u)).toBeTruthy();
    expect(screen.queryByText('Warm light when someone comes in after sunset.')).toBeNull();
  });

  it('opens the editor on its last run, and says it never ran when it has not', () => {
    const { onOpen } = renderRow({
      ...AUTOMATION,
      lastRun: {
        id: '00000000-0000-4000-8000-0000000000aa',
        time: new Date(),
        finishedAt: new Date(),
        result: 'failed',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Failed · today / }));

    expect(onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ showRun: expect.any(String) as string }),
    );

    cleanup();
    renderRow(AUTOMATION);

    expect(screen.getAllByText('Never ran').length).toBeGreaterThan(0);
  });

  it('says it runs now, and draws the run going on at the end of its strip', () => {
    const { onOpen } = renderRow(
      { ...AUTOMATION, recentRuns: [run(1, 'success'), run(2, 'condition_not_met')] },
      {
        running: {
          runId: '00000000-0000-4000-8000-0000000000ff',
          since: new Date(Date.UTC(2026, 11, 18, 16, 2)),
        },
      },
    );

    const strip = screen.getByRole('img', { name: 'Last runs of Evening lights, open History' });

    expect(strip.children).toHaveLength(12);
    expect(strip.lastElementChild?.className).toContain('run-strip-live');

    fireEvent.click(screen.getByRole('button', { name: /Running · since / }));

    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ overlay: 'history' }));
  });

  it('opens the History from its strip', () => {
    const { onOpen } = renderRow({ ...AUTOMATION, recentRuns: [run(1, 'success')] });

    fireEvent.click(
      screen.getByRole('button', { name: 'Last runs of Evening lights, open History' }),
    );

    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ overlay: 'history' }));
  });

  it('turns it off and on from its switch', () => {
    const { onToggle } = renderRow(AUTOMATION);
    const on = screen.getByRole('switch', { name: 'Evening lights enabled' });

    expect(on.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(on);

    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it('keeps the switch from somebody who may not change it', () => {
    renderRow(AUTOMATION, { canWrite: false });

    expect(
      screen.getByRole('switch', { name: 'Evening lights enabled' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('holds its choices in its menu, and in a right-click on the row', () => {
    const { onDelete } = renderRow(AUTOMATION);

    fireEvent.click(screen.getByRole('button', { name: 'More for Evening lights' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    expect(onDelete).toHaveBeenCalledTimes(1);

    fireEvent.contextMenu(screen.getByText('Evening lights'), { clientX: 10, clientY: 10 });

    expect(screen.getByRole('menu', { name: 'More for Evening lights' })).toBeTruthy();
  });

  it('draws a row whose definition it cannot read, instead of taking the list down', () => {
    expect(() => renderRow({ ...AUTOMATION, definition: { nonsense: true } })).not.toThrow();
  });

  it('shows a Paused pill and creator warning while keeping the switch enabled', () => {
    const { onToggle } = renderRow({
      ...AUTOMATION,
      isEnabled: false,
      pausedReason: 'creator_deactivated',
      createdBy: {
        id: '00000000-0000-4000-8000-0000000000a1',
        displayName: 'Anna Rossi',
        username: 'anna',
        isActive: false,
      },
    });

    expect(screen.getByText('Paused')).toBeTruthy();
    expect(screen.getByText('Paused · Anna Rossi turned off')).toBeTruthy();

    const toggle = screen.getByRole('switch', { name: 'Evening lights enabled' });

    expect(toggle.hasAttribute('disabled')).toBe(false);
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('falls back to a generic creator-paused notice when creator metadata is absent', () => {
    renderRow({
      ...AUTOMATION,
      isEnabled: false,
      pausedReason: 'creator_deactivated',
      createdBy: null,
    });

    expect(screen.getByText('Paused · creator turned off')).toBeTruthy();
  });
});
