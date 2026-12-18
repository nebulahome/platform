/**
 * The Set entity panel draws one card per command, adds the cards the entity still offers and
 * removes one. The house and the entity field are stood in for.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { AutomationAction } from '@nebulahome/contracts';

import { partialEntityId } from '@/library/automation-draft';
import { anEntity } from '@/testing/fixtures';

import { SetEntitySections } from './set-entity-sections';

/** A colour lamp with a white channel. */
const LAMP = anEntity({
  entityId: 'light.living_room',
  name: 'Living room',
  capabilities: [
    { capability: 'on_off', params: {} },
    { capability: 'level', params: {} },
    { capability: 'color_hs', params: { hasWhiteChannel: true } },
    { capability: 'color_temp', params: { minMireds: 154, maxMireds: 500 } },
  ],
});

vi.mock('@/routes/library/automation/editor-house', () => ({
  /**
   * The house: the lamp alone.
   *
   * @returns It.
   */
  useEditorHouse: () => ({
    /**
     * The lamp, by its address.
     *
     * @param entityId - The address.
     * @returns The lamp, or nothing.
     */
    entityOf: (entityId: string) => (entityId === 'light.living_room' ? LAMP : undefined),

    /**
     * No state.
     *
     * @returns Nothing.
     */
    stateOf: () => undefined,
    timeZone: 'Europe/Rome',
  }),
}));

vi.mock('@/routes/library/entity-field', () => ({
  /**
   * The field, as a plain line.
   *
   * @param props - Its value.
   * @param props.value - The address held.
   * @returns The line.
   */
  // eslint-disable-next-line @typescript-eslint/naming-convention -- a component's export
  EntityField: (props: { readonly value: string }) => <p>{props.value}</p>,
}));

/** A block that turns the lamp on at 70 %. */
const BLOCK: Extract<AutomationAction, { type: 'command' }> = {
  type: 'command',
  entityId: partialEntityId('light.living_room'),
  commands: [
    { capability: 'on_off', params: { command: 'turn_on' } },
    { capability: 'level', params: { command: 'set_level', level: 70 } },
  ],
};

describe('SetEntitySections', () => {
  it('draws a card per command, with its value', () => {
    render(<SetEntitySections block={BLOCK} onChange={vi.fn()} />);

    expect(screen.getByRole('region', { name: 'Power' }).textContent).toContain('Turn on');
    expect(screen.getByRole('region', { name: 'Brightness' }).textContent).toContain('70%');
    expect(screen.getByText('2 of 5')).toBeDefined();
  });

  it('adds a card the entity offers and the block does not set yet', () => {
    const onChange = vi.fn();

    render(<SetEntitySections block={BLOCK} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add something to set' }));

    expect(screen.queryByRole('menuitem', { name: /^Power/u })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: /^Colour temperature/u }));

    expect(onChange).toHaveBeenCalledWith({
      ...BLOCK,
      commands: [
        ...BLOCK.commands,
        { capability: 'color_temp', params: { command: 'set_color_temp', mireds: 370 } },
      ],
    });
  });

  it('removes a card, and writes a command changed', () => {
    const onChange = vi.fn();

    render(<SetEntitySections block={BLOCK} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Power' }));

    expect(onChange).toHaveBeenLastCalledWith({ ...BLOCK, commands: [BLOCK.commands[1]] });

    fireEvent.click(screen.getByRole('radio', { name: 'Toggle' }));

    expect(onChange).toHaveBeenLastCalledWith(
      {
        ...BLOCK,
        commands: [{ capability: 'on_off', params: { command: 'toggle' } }, BLOCK.commands[1]],
      },
      undefined,
    );
  });
});
