/**
 * The Set entity panel draws one card per command, adds the cards the entity still offers and
 * removes one. The house and the entity field are stood in for.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { AutomationAction, Target } from '@nebulahome/contracts';

import { partialEntityId } from '@/library/automation-draft';
import { anEntity } from '@/testing/fixtures';
import { InAutomationTree } from '@/testing/in-automation-tree';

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

/** A dimmable lamp without colour or white. */
const HALL = anEntity({
  entityId: 'light.hall',
  name: 'Hall',
  capabilities: [
    { capability: 'on_off', params: {} },
    { capability: 'level', params: {} },
  ],
});

const ALL = [LAMP, HALL];

vi.mock('@/routes/library/automation/editor-house', () => ({
  /**
   * The house: two lights.
   *
   * @returns It.
   */
  useEditorHouse: () => ({
    entityOf: (entityId: string) => ALL.find((entry) => entry.entityId === entityId),
    membersOf: (target: Target) => {
      if (target.kind === 'entity') {
        return ALL.filter((entry) => entry.entityId === target.entityId);
      }

      if (target.kind === 'entities') {
        return ALL.filter((entry) => target.entityIds.includes(entry.entityId));
      }

      return [];
    },
    stateOf: () => undefined,
    areas: [],
    devices: [],
    timeZone: 'Europe/Rome',
  }),
}));

vi.mock('@/routes/library/targets/target-field', () => ({
  /**
   * The field, as a plain line.
   *
   * @param props - Its value.
   * @param props.value - The target held.
   * @returns The line.
   */
  // eslint-disable-next-line @typescript-eslint/naming-convention -- a component's export
  TargetField: (props: { readonly value: Target | null }) => (
    <p>{props.value?.kind === 'entity' ? props.value.entityId : (props.value?.kind ?? '')}</p>
  ),
}));

/** A block that turns the lamp on at 70 %. */
const BLOCK: Extract<AutomationAction, { type: 'command' }> = {
  type: 'command',
  target: { kind: 'entity', entityId: partialEntityId('light.living_room') },
  onFailure: 'partial',
  commands: [
    { capability: 'on_off', params: { command: 'turn_on' } },
    { capability: 'level', params: { command: 'set_level', level: 70 } },
  ],
};

describe('SetEntitySections', () => {
  it('draws a card per command, with its value', () => {
    render(<SetEntitySections block={BLOCK} onChange={vi.fn()} />, { wrapper: InAutomationTree });

    expect(screen.getByRole('region', { name: 'Power' }).textContent).toContain('Turn on');
    expect(screen.getByRole('region', { name: 'Brightness' }).textContent).toContain('70%');
    expect(screen.getByText('2 of 5')).toBeDefined();
  });

  it('adds a card the entity offers and the block does not set yet', () => {
    const onChange = vi.fn();

    render(<SetEntitySections block={BLOCK} onChange={onChange} />, { wrapper: InAutomationTree });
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

    render(<SetEntitySections block={BLOCK} onChange={onChange} />, { wrapper: InAutomationTree });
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

  it('offers only shared capabilities and shows On partial failure for groups', () => {
    const onChange = vi.fn();
    const groupBlock: Extract<AutomationAction, { type: 'command' }> = {
      type: 'command',
      target: {
        kind: 'entities',
        entityIds: [partialEntityId('light.living_room'), partialEntityId('light.hall')],
        domain: 'light',
      },
      onFailure: 'partial',
      commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
    };

    render(<SetEntitySections block={groupBlock} onChange={onChange} />, {
      wrapper: InAutomationTree,
    });

    expect(screen.getByRole('heading', { name: 'Target' })).toBeDefined();
    expect(screen.getByText('1 of 2')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'On partial failure' })).toBeDefined();
    fireEvent.click(screen.getByRole('radio', { name: 'Roll back' }));
    expect(onChange).toHaveBeenCalledWith({ ...groupBlock, onFailure: 'rollback' });
  });
});
