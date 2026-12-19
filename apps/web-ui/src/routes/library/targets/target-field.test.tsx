/**
 * Tests for every face, tooltip, compact layout, optional clear, and empty-registry fallback of
 * {@link TargetField}.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { entityIdSchema } from '@nebulahome/contracts';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField, type TargetFieldProps } from '@/routes/library/targets/target-field';
import { aDevice, anArea, anEntity, aTag } from '@/testing/fixtures';

/**
 * Seeds a QueryClient with a representative house, devices, entities, and tags.
 *
 * @returns The seeded client.
 */
function seededCache(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const home = anArea('home', 'house', null, { name: 'My home' });
  const ground = anArea('ground', 'floor', home.id, { name: 'Ground floor', level: 0 });
  const kitchen = anArea('kitchen', 'room', ground.id, { name: 'Kitchen', icon: 'cooking-pot' });
  const night = aTag('night', { name: 'Night lights', color: 'indigo' });
  const lamp = aDevice({ id: 'lamp-dev', name: 'Desk controller' });
  const entities = [
    anEntity({
      entityId: 'light.a',
      name: 'Ceiling',
      source: 'lamp-dev',
      areaKey: 'kitchen',
      tagIds: [night.id],
      state: { on_off: { isOn: true } },
    }),
    anEntity({
      entityId: 'light.b',
      name: 'Counter',
      areaKey: 'kitchen',
      tagIds: [night.id],
      state: { on_off: { isOn: false } },
    }),
    anEntity({
      entityId: 'light.c',
      name: 'Strip',
      areaKey: 'kitchen',
      state: { on_off: { isOn: true } },
    }),
    anEntity({
      entityId: 'light.d',
      name: 'Pantry',
      areaKey: 'kitchen',
      state: { on_off: { isOn: false } },
    }),
    anEntity({
      entityId: 'switch.fan',
      name: 'Extractor',
      areaKey: 'kitchen',
      state: { on_off: { isOn: true } },
    }),
  ];

  client.setQueryData(LIBRARY_QUERY_KEYS.entities, entities);
  client.setQueryData(LIBRARY_QUERY_KEYS.devices, [lamp]);
  client.setQueryData(LIBRARY_QUERY_KEYS.areas, [home, ground, kitchen]);
  client.setQueryData(LIBRARY_QUERY_KEYS.tags, [night]);

  return client;
}

/**
 * Renders {@link TargetField} inside a seeded QueryClient.
 *
 * @param props - Field props.
 * @param client - Optional custom cache.
 * @returns Render result.
 */
function renderField(props: Partial<TargetFieldProps>, client: QueryClient = seededCache()) {
  const onChange = props.onChange ?? vi.fn();

  return {
    onChange,
    ...render(
      <QueryClientProvider client={client}>
        <TargetField
          label="Target"
          pick={PICK.anything}
          value={null}
          onChange={onChange}
          {...props}
        />
      </QueryClientProvider>,
    ),
  };
}

describe('TargetField', () => {
  it('renders empty placeholders for entity-only, anything, and custom emptyLabel', () => {
    const first = renderField({ pick: PICK.entity });
    expect(screen.getByText('Choose an entity…')).toBeTruthy();
    first.unmount();

    const second = renderField({ pick: PICK.anything });
    expect(screen.getByText('Choose an entity or a group…')).toBeTruthy();
    second.unmount();

    renderField({ pick: PICK.anything, isOptional: true, emptyLabel: 'Any event entity' });
    expect(screen.getByText('Any event entity')).toBeTruthy();
  });

  it('shows name, device note, reading, and full tooltip for one entity', () => {
    renderField({
      value: { kind: 'entity', entityId: entityIdSchema.parse('light.a') },
    });

    const trigger = screen.getByRole('button', { name: 'Target' });

    expect(screen.getByText('Ceiling')).toBeTruthy();
    expect(screen.getByText('Desk controller')).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
    expect(trigger.getAttribute('title')).toBe('Ceiling · Desk controller · light.a');
  });

  it('shows active domain count, +N tile stack from four, and active member names for several entities', () => {
    renderField({
      value: {
        kind: 'entities',
        entityIds: [
          entityIdSchema.parse('light.a'),
          entityIdSchema.parse('light.b'),
          entityIdSchema.parse('light.c'),
          entityIdSchema.parse('light.d'),
          entityIdSchema.parse('switch.fan'),
        ],
        domain: 'light',
      },
    });

    expect(screen.getByText('4 lights')).toBeTruthy();
    expect(screen.getByText('Ceiling, Counter, Strip, Pantry')).toBeTruthy();
    expect(screen.getByText('+2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Target' }).getAttribute('title')).toBe(
      'Ceiling, Counter, Strip, Pantry',
    );
  });

  it('shows mixed-domain entities count without a domain and flags partially missing lists', () => {
    renderField({
      value: {
        kind: 'entities',
        entityIds: [
          entityIdSchema.parse('light.a'),
          entityIdSchema.parse('switch.fan'),
          entityIdSchema.parse('light.missing'),
        ],
      },
    });

    expect(screen.getByText('2 entities')).toBeTruthy();
    expect(screen.getByText('1 missing')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Target' }).getAttribute('aria-invalid')).toBe(
      'true',
    );
  });

  it('shows room with floor tooltip, floor, whole house, and tag faces with counts', () => {
    const room = renderField({ value: { kind: 'area', areaKey: 'kitchen', exclude: [] } });
    expect(screen.getByText('Kitchen')).toBeTruthy();
    expect(screen.getByText('5 entities')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Target' }).getAttribute('title')).toBe(
      'Kitchen · Ground floor',
    );
    room.unmount();

    const floor = renderField({
      value: { kind: 'area', areaKey: 'ground', domain: 'light', exclude: [] },
    });
    expect(screen.getByText('Ground floor')).toBeTruthy();
    expect(screen.getByText('4 lights')).toBeTruthy();
    floor.unmount();

    const house = renderField({ value: { kind: 'area', areaKey: 'home', exclude: [] } });
    expect(screen.getByText('Whole house')).toBeTruthy();
    expect(screen.getByText('5 entities')).toBeTruthy();
    house.unmount();

    renderField({ value: { kind: 'tag', tagKey: 'night', exclude: [] } });
    expect(screen.getByText('Night lights')).toBeTruthy();
    expect(screen.getByText('2 entities')).toBeTruthy();
  });

  it('shows danger Missing face with mono key or address for deleted targets', () => {
    const entity = renderField({
      value: { kind: 'entity', entityId: entityIdSchema.parse('light.deleted') },
    });
    expect(screen.getByText('light.deleted')).toBeTruthy();
    expect(screen.getByText('Missing')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Target' }).getAttribute('title')).toBe(
      'light.deleted no longer exists. Choose another.',
    );
    entity.unmount();

    const area = renderField({ value: { kind: 'area', areaKey: 'old_room', exclude: [] } });
    expect(screen.getByText('old_room')).toBeTruthy();
    expect(screen.getByText('Missing')).toBeTruthy();
    area.unmount();

    renderField({ value: { kind: 'tag', tagKey: 'old_tag', exclude: [] } });
    expect(screen.getByText('old_tag')).toBeTruthy();
    expect(screen.getByText('Missing')).toBeTruthy();
  });

  it('hides the device note on compact entity fields and clears optional values', () => {
    const { onChange } = renderField({
      size: 'compact',
      isOptional: true,
      value: { kind: 'entity', entityId: entityIdSchema.parse('light.a') },
    });

    expect(screen.getByText('Ceiling')).toBeTruthy();
    expect(screen.queryByText('Desk controller')).toBeNull();
    expect(screen.getByText('On')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear Target' }));
    expect(onChange).toHaveBeenCalledWith(null, []);
  });

  it('falls back to a text field when an entity-only directory is empty or errored', () => {
    const emptyClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    emptyClient.setQueryData(LIBRARY_QUERY_KEYS.entities, []);

    const { onChange } = renderField({ pick: PICK.entity }, emptyClient);
    const input = screen.getByRole('textbox', { name: 'Target' });

    expect(
      screen.getByText('Nothing adopted yet, so this is typed rather than chosen.'),
    ).toBeTruthy();
    fireEvent.change(input, { target: { value: 'light.future' } });
    expect(onChange).toHaveBeenCalledWith({ kind: 'entity', entityId: 'light.future' }, []);
  });
});
