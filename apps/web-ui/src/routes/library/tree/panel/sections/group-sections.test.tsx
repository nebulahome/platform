import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { AutomationTrigger, ConditionNode, Target } from '@nebulahome/contracts';

import { partialEntityId } from '@/library/automation-draft';
import { anEntity } from '@/testing/fixtures';
import { InAutomationTree } from '@/testing/in-automation-tree';

import { ConditionSections } from './condition-sections';
import { TriggerSections } from './trigger-sections';

const LIGHT_A = anEntity({
  entityId: 'light.a',
  domain: 'light',
  name: 'Lamp A',
  areaKey: 'kitchen',
  capabilities: [{ capability: 'on_off', params: {} }],
});

const LIGHT_B = anEntity({
  entityId: 'light.b',
  domain: 'light',
  name: 'Lamp B',
  areaKey: 'hall',
  capabilities: [{ capability: 'on_off', params: {} }],
});

const SWITCH_A = anEntity({
  entityId: 'switch.a',
  domain: 'switch',
  name: 'Plug A',
  areaKey: 'kitchen',
  capabilities: [{ capability: 'on_off', params: {} }],
});

const EVENT_A = anEntity({
  entityId: 'event.a',
  domain: 'event',
  name: 'Doorbell',
  areaKey: 'hall',
  capabilities: [{ capability: 'event', params: { eventTypes: ['press', 'double_press'] } }],
});

const EVENT_B = anEntity({
  entityId: 'event.b',
  domain: 'event',
  name: 'Gate bell',
  areaKey: 'kitchen',
  capabilities: [{ capability: 'event', params: { eventTypes: ['press', 'long_press'] } }],
});

const ALL = [LIGHT_A, LIGHT_B, SWITCH_A, EVENT_A, EVENT_B];

vi.mock('@/routes/library/automation/editor-house', () => ({
  useEditorHouse: () => ({
    entityOf: (id: string) => ALL.find((entry) => entry.entityId === id),
    membersOf: (target: Target) => {
      if (target.kind === 'entity') {
        return ALL.filter((entry) => entry.entityId === target.entityId);
      }

      if (target.kind === 'entities') {
        return ALL.filter(
          (entry) =>
            target.entityIds.includes(entry.entityId) &&
            (target.domain === undefined || entry.domain === target.domain),
        );
      }

      if (target.kind === 'area') {
        const excluded = new Set<string>(target.exclude);

        return ALL.filter(
          (entry) =>
            (target.domain === undefined || entry.domain === target.domain) &&
            !excluded.has(entry.entityId),
        );
      }

      return [];
    },
    areas: [
      {
        id: 'f1',
        key: 'ground',
        name: 'Ground',
        kind: 'floor',
        parentId: null,
        sortOrder: 0,
        icon: null,
      },
      {
        id: 'r1',
        key: 'kitchen',
        name: 'Kitchen',
        kind: 'room',
        parentId: 'f1',
        sortOrder: 0,
        icon: null,
      },
      {
        id: 'r2',
        key: 'hall',
        name: 'Hall',
        kind: 'room',
        parentId: 'f1',
        sortOrder: 1,
        icon: null,
      },
    ],
    devices: [],
    tags: [],
    stateOf: () => undefined,
    timeZone: 'Europe/Rome',
  }),
}));

vi.mock('@/routes/library/device-icon', () => ({
  useCatalogueIcons: () => new Map(),
}));

vi.mock('@/routes/library/targets/target-field', () => ({
  // eslint-disable-next-line @typescript-eslint/naming-convention -- component mock
  TargetField: (props: { readonly value: Target | null }) => (
    <p data-testid="target-field">{props.value?.kind ?? 'empty'}</p>
  ),
}));

describe('group target panel sections', () => {
  it('renders Target, Domain, and Exclude sections for area entity triggers and clears exclude on domain switch', () => {
    const onChange = vi.fn();
    const trigger: Extract<AutomationTrigger, { type: 'entity' }> = {
      type: 'entity',
      target: {
        kind: 'area',
        areaKey: 'ground',
        domain: 'light',
        exclude: [partialEntityId('light.a')],
      },
      change: { kind: 'state', to: 'on' },
    };

    render(<TriggerSections block={trigger} onChange={onChange} />, { wrapper: InAutomationTree });

    expect(screen.getByRole('heading', { name: 'Target' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Domain' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Exclude' })).toBeDefined();

    fireEvent.click(screen.getByRole('radio', { name: /Switches/u }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { kind: 'area', areaKey: 'ground', domain: 'switch', exclude: [] },
      }),
    );
  });

  it('omits Domain for event triggers and offers intersected event types', () => {
    const trigger: Extract<AutomationTrigger, { type: 'event' }> = {
      type: 'event',
      target: { kind: 'area', areaKey: 'ground', domain: 'event', exclude: [] },
      event: 'press',
    };

    render(<TriggerSections block={trigger} onChange={vi.fn()} />, { wrapper: InAutomationTree });

    expect(screen.getByRole('heading', { name: 'From' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Domain' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Exclude' })).toBeDefined();
    expect(screen.getByRole('radio', { name: 'Press' })).toBeDefined();
    expect(screen.queryByRole('radio', { name: 'Double press' })).toBeNull();
  });

  it('renders Which ones for group entity conditions', () => {
    const onChange = vi.fn();
    const condition: Extract<ConditionNode, { type: 'entity' }> = {
      type: 'entity',
      target: {
        kind: 'entities',
        entityIds: [partialEntityId('light.a'), partialEntityId('light.b')],
        domain: 'light',
      },
      members: 'all',
      match: { kind: 'state', states: ['on'] },
    };

    render(<ConditionSections block={condition} onChange={onChange} />, {
      wrapper: InAutomationTree,
    });

    expect(screen.getByRole('heading', { name: 'Target' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Which ones' })).toBeDefined();
    fireEvent.click(screen.getByRole('radio', { name: 'At least one' }));
    expect(onChange).toHaveBeenCalledWith({ ...condition, members: 'any' });
  });
});
