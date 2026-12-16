/**
 * The Area facet: ticking reports keys, a floor's heading ticks its rooms (mixed while some are),
 * "No room" and keys the house lost, Clear, what the trigger says, and a listbox its trigger owns
 * (so a Filter sheet stays open on a press in it).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NO_AREA } from '@/lib/area-tree';
import { fetchAreas, fetchIcons } from '@/library/api';
import { anArea } from '@/testing/fixtures';

import { RoomFilter, type RoomFilterProps } from './room-filter';

vi.mock('@/library/api', () => ({
  fetchAreas: vi.fn(),
  fetchIcons: vi.fn(),
  LIBRARY_QUERY_KEYS: { areas: ['library', 'areas'], icons: ['library', 'icons'] },
}));

const COUNTS = new Map([
  ['sala', 3],
  ['cucina', 1],
  ['studio', 2],
  ['taverna', 1],
  [NO_AREA, 4],
]);

/**
 * Renders the facet.
 *
 * @param props - What the test changes.
 * @returns The change callback.
 */
async function renderFilter(props: Partial<RoomFilterProps> = {}) {
  const onChange = vi.fn();

  render(
    <QueryClientProvider client={new QueryClient()}>
      <RoomFilter
        label="Area"
        values={[]}
        onChange={onChange}
        counts={COUNTS}
        countWord={(count) => `${String(count)} devices`}
        {...props}
      />
    </QueryClientProvider>,
  );
  await screen.findByRole('combobox', { name: 'Area' });

  return { onChange };
}

/** Opens the panel, once the house is read. */
async function open(): Promise<void> {
  fireEvent.click(screen.getByRole('combobox', { name: 'Area' }));
  await screen.findByRole('option', { name: /Sala/u });
}

/**
 * The listed rows' texts.
 *
 * @returns Each option's text.
 */
function rows(): string[] {
  return screen.getAllByRole('option').map((option) => option.textContent);
}

beforeEach(() => {
  vi.mocked(fetchAreas).mockResolvedValue([
    anArea('casa', 'house', null, { name: 'Casa' }),
    anArea('terra', 'floor', 'casa', { name: 'Piano Terra', level: 0 }),
    anArea('primo', 'floor', 'casa', { name: 'Primo Piano', level: 1 }),
    anArea('vuoto', 'floor', 'casa', { name: 'Soffitta', level: 2 }),
    anArea('sala', 'room', 'terra', { name: 'Sala' }),
    anArea('cucina', 'room', 'terra', { name: 'Cucina' }),
    anArea('bagno', 'room', 'terra', { name: 'Bagno' }),
    anArea('studio', 'room', 'primo', { name: 'Studio' }),
  ]);
  vi.mocked(fetchIcons).mockResolvedValue([]);
});

describe('RoomFilter', () => {
  it('lists what is counted in house order, no room first and lost keys last', async () => {
    await renderFilter();
    await open();

    expect(rows()).toEqual([
      'No room4 devices',
      'Cucina1 devices',
      'Sala3 devices',
      'Studio2 devices',
      'taverna (gone)1 devices',
    ]);
    expect(screen.getByRole('group', { name: 'Other' })).toBeTruthy();
  });

  it('ticks and unticks by key', async () => {
    const { onChange } = await renderFilter({ values: ['sala'] });

    await open();
    fireEvent.click(screen.getByRole('option', { name: /Cucina/u }));
    fireEvent.click(screen.getByRole('option', { name: /Sala/u }));
    fireEvent.click(screen.getByRole('option', { name: /No room/u }));

    expect(onChange).toHaveBeenNthCalledWith(1, ['sala', 'cucina']);
    expect(onChange).toHaveBeenNthCalledWith(2, []);
    expect(onChange).toHaveBeenNthCalledWith(3, ['sala', NO_AREA]);
  });

  it('ticks a floor’s rooms from its heading, mixed while some are', async () => {
    const { onChange } = await renderFilter({ values: ['sala'] });

    await open();

    const heading = screen.getByRole('checkbox', { name: 'Piano Terra' });

    expect(heading.getAttribute('aria-checked')).toBe('mixed');

    fireEvent.click(heading);

    expect(onChange).toHaveBeenCalledWith(['sala', 'cucina']);
  });

  it('offers the whole house and the whole floors when they are counted', async () => {
    await renderFilter({
      counts: new Map([
        ['casa', 1],
        ['primo', 2],
        ['studio', 1],
      ]),
      canPickHouse: true,
      canPickFloors: true,
    });
    fireEvent.click(screen.getByRole('combobox', { name: 'Area' }));
    await screen.findByRole('option', { name: /Studio/u });

    expect(rows()).toEqual(['Whole house1 devices', 'Whole floor2 devices', 'Studio1 devices']);
  });

  it('clears every choice', async () => {
    const { onChange } = await renderFilter({ values: ['sala', NO_AREA] });

    await open();
    fireEvent.click(screen.getByRole('button', { name: /clear 2/iu }));

    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('says Any, the names, or the first and how many more', async () => {
    await renderFilter();

    const trigger = screen.getByRole('combobox', { name: 'Area' });

    expect(trigger.textContent).toContain('Any');
  });

  it('sums up two names, or the first and how many more', async () => {
    await renderFilter({ values: [NO_AREA, 'sala', 'studio'] });

    const trigger = screen.getByRole('combobox', { name: 'Area' });

    expect(trigger.textContent).toContain('No room');
    expect(trigger.textContent).toContain('+2');
  });

  it('names its listbox from the trigger', async () => {
    await renderFilter();
    await open();

    const trigger = screen.getByRole('combobox', { name: 'Area' });

    expect(trigger.getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
  });
});
