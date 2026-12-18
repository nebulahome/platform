/**
 * The fields a block's panel adds: the colour card, a duration's presets, an entity field that
 * shows its state or reads as "any", a control block's glyph and a running icon well.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AppIcon, IconWell } from '@nebulahome/ui';

import { ColorPicker } from '@/components/color-picker';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { DurationField } from '@/routes/library/duration-field';
import { ControlBlock } from '@/routes/library/entity/controls/control-block';
import { EntityField } from '@/routes/library/entity-field';
import { anEntity } from '@/testing/fixtures';

describe('ColorPicker as a card', () => {
  it('chooses a common colour at once, and folds the wheel open from Any colour', () => {
    const onCommit = vi.fn();

    render(
      <ColorPicker
        look="card"
        value={{ hue: 30, saturation: 100 }}
        onChange={vi.fn()}
        onCommit={onCommit}
      />,
    );

    expect(screen.getByRole('button', { name: 'Orange' }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Blue' }));

    expect(onCommit).toHaveBeenCalledWith({ hue: 230, saturation: 100 });

    const any = screen.getByRole('button', { name: 'Any colour' });

    expect(any.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(any);

    expect(any.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('30°')).toBeTruthy();
  });
});

describe('DurationField presets', () => {
  it('offers the common durations, None first when it may be empty', () => {
    const onChange = vi.fn();

    render(
      <DurationField
        label="For at least"
        value={30_000}
        isOptional
        presets={[null, 5_000, 60_000]}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Common durations' }));

    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);

    expect(items[0]).toBe('None');

    fireEvent.click(screen.getByRole('menuitem', { name: '1 min' }));

    expect(onChange).toHaveBeenCalledWith(60_000);
  });
});

describe('EntityField', () => {
  /**
   * A cache that holds one lamp.
   *
   * @returns The cache.
   */
  const cache = (): QueryClient => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });

    client.setQueryData(LIBRARY_QUERY_KEYS.entities, [
      anEntity({
        entityId: 'light.desk',
        name: 'Desk lamp',
        capabilities: [{ capability: 'on_off', params: {} }],
        state: { on_off: { isOn: true } },
      }),
    ]);

    return client;
  };

  it('shows the state now of the entity it holds', () => {
    render(
      <QueryClientProvider client={cache()}>
        <EntityField label="Entity" value="light.desk" showsState onChange={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(screen.getByText('On')).toBeTruthy();
  });

  it('reads as its empty label while nothing is chosen', () => {
    render(
      <QueryClientProvider client={cache()}>
        <EntityField
          label="From"
          isOptional
          emptyLabel="Any event entity"
          value=""
          onChange={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText('Any event entity')).toBeTruthy();
  });
});

describe('ControlBlock and IconWell', () => {
  it('draws a glyph before the title, and a ring round a well at work', () => {
    const { container } = render(
      <>
        <ControlBlock icon="palette" title="Colour" />
        <IconWell size={36} tone="cyan" isBusy>
          <AppIcon id="thermometer" size={16} />
        </IconWell>
      </>,
    );

    expect(screen.getByRole('region', { name: 'Colour' }).querySelector('svg')).not.toBeNull();
    expect(container.querySelector('.icon-well-busy')).not.toBeNull();
  });
});
