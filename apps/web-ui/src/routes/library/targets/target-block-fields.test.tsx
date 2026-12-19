import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { anEntity } from '@/testing/fixtures';

import { DomainField, pickDefaultDomain } from './domain-field';
import { ExcludeField } from './exclude-field';
import { OnFailureField } from './on-failure-field';
import { WhichOnesField } from './which-ones-field';

vi.mock('@/routes/library/automation/editor-house', () => ({
  useEditorHouse: () => ({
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
    stateOf: () => undefined,
  }),
}));

vi.mock('@/routes/library/device-icon', () => ({
  useCatalogueIcons: () => new Map(),
}));

describe('target block fields', () => {
  it('selects default domain by count and breaks ties by DOMAIN_ORDER', () => {
    const switchA = anEntity({ entityId: 'switch.a', domain: 'switch', name: 'Switch A' });
    const lightA = anEntity({ entityId: 'light.a', domain: 'light', name: 'Light A' });
    const switchB = anEntity({ entityId: 'switch.b', domain: 'switch', name: 'Switch B' });

    expect(pickDefaultDomain([switchA, lightA])).toBe('light');
    expect(pickDefaultDomain([switchA, lightA, switchB])).toBe('switch');
    expect(pickDefaultDomain([switchA, lightA], 'switch')).toBe('switch');
    expect(pickDefaultDomain([lightA], 'switch')).toBe('light');
  });

  it('hides DomainField for one domain and renders segmented or select for multiple', () => {
    const lightA = anEntity({ entityId: 'light.a', domain: 'light', name: 'Light A' });
    const switchA = anEntity({ entityId: 'switch.a', domain: 'switch', name: 'Switch A' });
    const onChange = vi.fn();

    const { rerender } = render(
      <DomainField members={[lightA]} value="light" onChange={onChange} />,
    );
    expect(screen.queryByRole('radiogroup')).toBeNull();

    rerender(<DomainField members={[lightA, switchA]} value="light" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: /Switches/u }));
    expect(onChange).toHaveBeenCalledWith('switch');
  });

  it('renders ExcludeField as chips up to 4 members and drops stale excluded ids', () => {
    const lightA = anEntity({
      entityId: 'light.a',
      domain: 'light',
      name: 'Lamp A',
      areaKey: 'kitchen',
    });
    const lightB = anEntity({
      entityId: 'light.b',
      domain: 'light',
      name: 'Lamp B',
      areaKey: 'hall',
    });
    const onChange = vi.fn();

    render(
      <ExcludeField
        members={[lightA, lightB]}
        value={['light.a', 'light.gone']}
        domain="light"
        onChange={onChange}
      />,
    );

    const chipA = screen.getByLabelText('Lamp A').closest('label');
    expect(chipA?.getAttribute('title')).toBe('Excluded. Press to put it back.');

    fireEvent.click(screen.getByLabelText('Lamp B'));
    expect(onChange).toHaveBeenCalledWith(['light.a', 'light.b']);
  });

  it('renders ExcludeField as a grouped dropdown summary from 5 members', () => {
    const members = ['a', 'b', 'c', 'd', 'e'].map((suffix, index) =>
      anEntity({
        entityId: `light.${suffix}`,
        domain: 'light',
        name: `Lamp ${suffix.toUpperCase()}`,
        areaKey: index < 3 ? 'kitchen' : 'hall',
      }),
    );

    render(<ExcludeField members={members} value={[]} domain="light" onChange={vi.fn()} />);

    expect(screen.getByRole('combobox', { name: 'Exclude' }).textContent).toContain('None');
  });

  it('renders WhichOnesField and OnFailureField with expected options and captions', () => {
    const onWhich = vi.fn();
    const onFail = vi.fn();

    render(
      <>
        <WhichOnesField value="all" onChange={onWhich} />
        <OnFailureField value="partial" onChange={onFail} />
      </>,
    );

    fireEvent.click(screen.getByRole('radio', { name: 'At least one' }));
    expect(onWhich).toHaveBeenCalledWith('any');

    expect(screen.getByText('Leave partial: what could be set stays set.')).toBeDefined();
    fireEvent.click(screen.getByRole('radio', { name: 'Roll back' }));
    expect(onFail).toHaveBeenCalledWith('rollback');
  });
});
