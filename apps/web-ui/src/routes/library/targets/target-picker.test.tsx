/**
 * Tests for {@link TargetPicker}: tabs, selection semantics, device tri-state, `maxEntities`,
 * single-choice marker dot, `accept` counts, flat search, kind filter, footer labels, groups-only
 * refusal of a single entity, double-press confirm, and arrow-key navigation.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { entityIdSchema } from '@nebulahome/contracts';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { PICK } from '@/routes/library/targets/pick';
import { TargetPicker, type TargetPickerProps } from '@/routes/library/targets/target-picker';
import { aDevice, anArea, anEntity, aTag } from '@/testing/fixtures';

/**
 * Seeds a QueryClient with floors, rooms, a multi-entity device, entities across families, and
 * tags (including one empty tag).
 *
 * @returns The seeded client.
 */
function seededCache(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const home = anArea('home', 'house', null, { name: 'Home' });
  const ground = anArea('ground', 'floor', home.id, { name: 'Ground floor', level: 0 });
  const kitchen = anArea('kitchen', 'room', ground.id, { name: 'Kitchen', sortOrder: 0 });
  const pantry = anArea('pantry', 'room', ground.id, { name: 'Pantry', sortOrder: 1 });
  const emptyRoom = anArea('attic', 'room', ground.id, { name: 'Attic', sortOrder: 2 });
  const night = aTag('night', { name: 'Night lights', color: 'indigo' });
  const emptyTag = aTag('unused', { name: 'Unused', color: 'teal' });
  const meter = aDevice({ id: 'meter-1', name: 'Kitchen meter' });
  const singleLamp = aDevice({ id: 'lamp-1', name: 'Pendant' });
  const entities = [
    anEntity({
      entityId: 'light.alpha',
      name: 'Alpha lamp',
      source: 'lamp-1',
      areaKey: 'kitchen',
      areaName: 'Kitchen',
      tagIds: [night.id],
      state: { on_off: { isOn: true } },
    }),
    anEntity({
      entityId: 'light.beta',
      name: 'Beta lamp',
      areaKey: 'pantry',
      areaName: 'Pantry',
      tagIds: [night.id],
      state: { on_off: { isOn: false } },
    }),
    anEntity({
      entityId: 'sensor.power',
      name: 'Power',
      source: 'meter-1',
      areaKey: 'kitchen',
      areaName: 'Kitchen',
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
      deviceClass: 'power',
      state: { sensor_numeric: { value: 42 } },
    }),
    anEntity({
      entityId: 'sensor.voltage',
      name: 'Voltage',
      source: 'meter-1',
      areaKey: 'kitchen',
      areaName: 'Kitchen',
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
      deviceClass: 'voltage',
      state: { sensor_numeric: { value: 230 } },
    }),
    anEntity({
      entityId: 'light.disabled',
      name: 'Broken lamp',
      areaKey: 'kitchen',
      areaName: 'Kitchen',
      isEnabled: false,
    }),
  ];

  client.setQueryData(LIBRARY_QUERY_KEYS.entities, entities);
  client.setQueryData(LIBRARY_QUERY_KEYS.devices, [meter, singleLamp]);
  client.setQueryData(LIBRARY_QUERY_KEYS.areas, [home, ground, kitchen, pantry, emptyRoom]);
  client.setQueryData(LIBRARY_QUERY_KEYS.tags, [night, emptyTag]);

  return client;
}

/**
 * Renders {@link TargetPicker} inside a seeded QueryClient.
 *
 * @param props - Picker props.
 * @returns Render result and spies.
 */
function renderPicker(props: Partial<TargetPickerProps>) {
  const onChoose = props.onChoose ?? vi.fn();
  const onClose = props.onClose ?? vi.fn();

  return {
    onChoose,
    onClose,
    ...render(
      <QueryClientProvider client={seededCache()}>
        <TargetPicker
          isOpen
          onClose={onClose}
          pick={PICK.anything}
          value={null}
          onChoose={onChoose}
          {...props}
        />
      </QueryClientProvider>,
    ),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('TargetPicker', () => {
  it('derives tabs from pick and hides Segmented when only one tab is available', () => {
    const single = renderPicker({ pick: PICK.entity });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    single.unmount();

    const area = renderPicker({ pick: PICK.area });
    expect(screen.getByRole('radio', { name: 'Room' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Floor' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /Entit/u })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Tag' })).toBeNull();
    area.unmount();

    renderPicker({ pick: PICK.anything });
    expect(screen.getByRole('radio', { name: 'Entities' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Room' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Floor' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Tag' })).toBeTruthy();
  });

  it('replaces on row body press and adds or clears on checkbox press with maxEntities cap', () => {
    const { onChoose } = renderPicker({ pick: PICK.entities, maxEntities: 2 });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Alpha lamp to the choice' }));
    expect(screen.getByRole('button', { name: 'Use this one' })).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Beta lamp to the choice' }));
    expect(screen.getByText('2 entities')).toBeTruthy();
    expect(screen.getByText('At most 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use 2' })).toBeTruthy();
    expect(
      screen.getByRole('checkbox', { name: 'Add Power to the choice' }).hasAttribute('disabled'),
    ).toBe(true);

    // Pressing a row body replaces the whole selection with that one entity.
    fireEvent.click(screen.getByRole('button', { name: /Alpha lamp/u }));
    expect(screen.getByRole('button', { name: 'Use this one' })).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Beta lamp to the choice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use 2' }));

    expect(onChoose).toHaveBeenCalledWith(
      { kind: 'entities', entityIds: ['light.alpha', 'light.beta'] },
      expect.arrayContaining([
        expect.objectContaining({ entityId: 'light.alpha' }),
        expect.objectContaining({ entityId: 'light.beta' }),
      ]),
    );
  });

  it('supports tri-state device checkboxes and folds single-entity devices', () => {
    renderPicker({ pick: PICK.entities });

    // Single-entity device ("Pendant") has no collapsible header button.
    expect(screen.queryByRole('button', { name: /Pendant/u, expanded: true })).toBeNull();
    expect(screen.getByText('Pendant')).toBeTruthy();

    const deviceBox = screen.getByRole('checkbox', { name: 'Every entity of Kitchen meter' });
    expect(deviceBox.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Power to the choice' }));
    expect(deviceBox.getAttribute('aria-checked')).toBe('mixed');

    fireEvent.click(deviceBox);
    expect(deviceBox.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(deviceBox);
    expect(deviceBox.getAttribute('aria-checked')).toBe('false');
  });

  it('keeps one choice at a time and moves the marker dot to the owning tab', () => {
    renderPicker({
      pick: PICK.anything,
      value: { kind: 'entity', entityId: entityIdSchema.parse('light.alpha') },
    });

    const entitiesLabel = screen.getByRole('radio', { name: /^Entities/u }).closest('label');
    const roomLabel = screen.getByRole('radio', { name: /^Room/u }).closest('label');

    expect(
      entitiesLabel && within(entitiesLabel).getByRole('img', { name: 'Holds the choice' }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: /^Room/u }));
    fireEvent.click(screen.getByRole('button', { name: /Kitchen/u }));

    expect(
      roomLabel && within(roomLabel).getByRole('img', { name: 'Holds the choice' }),
    ).toBeTruthy();
    expect(
      entitiesLabel && within(entitiesLabel).queryByRole('img', { name: 'Holds the choice' }),
    ).toBeNull();
    const footer = screen.getByRole('contentinfo');
    expect(footer.textContent).toContain('Kitchen');
    expect(footer.textContent).toContain('3 entities');
  });

  it('counts only accepted entities on group tabs and disables zero-entity rows', () => {
    renderPicker({
      pick: PICK.anything,
      accept: (entity) => entity.domain === 'light',
    });

    fireEvent.click(screen.getByRole('radio', { name: 'Room' }));
    expect(screen.getByRole('button', { name: /Kitchen/u }).textContent).toContain('1 entity');
    const atticButton = screen.getByRole('button', { name: /Attic/u });
    expect(atticButton.hasAttribute('disabled')).toBe(true);
    expect(atticButton.textContent).toContain('No entities');

    fireEvent.click(screen.getByRole('radio', { name: 'Floor' }));
    expect(screen.getByRole('button', { name: /Whole house/u }).textContent).toContain(
      '2 entities',
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Tag' }));
    const unused = screen.getByRole('button', { name: /Unused/u });
    expect(unused.hasAttribute('disabled')).toBe(true);
  });

  it('renders a flat highlighted search list and narrows by kind dropdown', () => {
    renderPicker({ pick: PICK.entity });

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'alpha' } });
    expect(screen.getByText('Alpha', { selector: 'mark' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Ground floor' })).toBeNull();

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('combobox', { name: /^Kind/u }));
    fireEvent.click(screen.getByRole('option', { name: /Sensors/u }));

    expect(screen.getByText('Power')).toBeTruthy();
    expect(screen.queryByText('Alpha lamp')).toBeNull();
  });

  it('refuses a single ticked entity when pick is groups-only', () => {
    renderPicker({ pick: PICK.groups });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Alpha lamp to the choice' }));
    expect(screen.getByText('Choose at least two')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use this one' }).hasAttribute('disabled')).toBe(
      true,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Add Beta lamp to the choice' }));
    expect(screen.getByRole('button', { name: 'Use 2' }).hasAttribute('disabled')).toBe(false);
  });

  it('confirms a single entity on two presses within 400 ms and supports arrow-key movement', () => {
    vi.useFakeTimers();
    const { onChoose } = renderPicker({ pick: PICK.entity });
    const alpha = screen.getByRole('button', { name: /Alpha lamp/u });
    const beta = screen.getByRole('button', { name: /Beta lamp/u });

    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(beta);

    fireEvent.click(alpha);
    vi.advanceTimersByTime(250);
    fireEvent.click(alpha);

    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith({ kind: 'entity', entityId: 'light.alpha' }, [
      expect.objectContaining({ entityId: 'light.alpha' }),
    ]);
  });
});
