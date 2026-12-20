/**
 * The fields a block's panel adds: the colour card, a duration's presets, an entity field that
 * shows its state or reads as "any", a control block's glyph and a running icon well.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AppIcon, IconWell } from '@nebulahome/ui';

import { ColorPicker } from '@/components/color-picker';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { OffsetStepper } from '@/routes/library/automation-tree/panel/fields/panel-fields';
import { DurationField } from '@/routes/library/duration-field';
import { ControlBlock } from '@/routes/library/entity/controls/control-block';
import { EntityField } from '@/routes/library/entity-field';
import { anEntity } from '@/testing/fixtures';

describe('ColorPicker as a card', () => {
  it('chooses a common lamp colour at once and names the light after it', () => {
    const onCommit = vi.fn();

    render(
      <ColorPicker
        look="card"
        value={{ hue: 28, saturation: 88 }}
        onChange={vi.fn()}
        onCommit={onCommit}
      />,
    );

    expect(screen.getByRole('radio', { name: 'Orange' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('slider', { name: 'Hue' }).getAttribute('aria-valuetext')).toBe(
      'Orange, hue 28°',
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Candle' }));

    expect(onCommit).toHaveBeenCalledWith({ hue: 32, saturation: 22 });
  });

  it('turns the ring and moves the saturation with the arrows, ten at a time with Shift', () => {
    const onCommit = vi.fn();

    render(
      <ColorPicker
        look="card"
        value={{ hue: 100, saturation: 40 }}
        onChange={vi.fn()}
        onCommit={onCommit}
      />,
    );

    const ring = screen.getByRole('slider', { name: 'Hue' });

    fireEvent.keyDown(ring, { key: 'ArrowRight' });
    fireEvent.keyDown(ring, { key: 'ArrowLeft', shiftKey: true });

    fireEvent.keyDown(screen.getByRole('slider', { name: 'Saturation' }), {
      key: 'ArrowRight',
      shiftKey: true,
    });

    expect(onCommit.mock.calls).toEqual([
      [{ hue: 101, saturation: 40 }],
      [{ hue: 90, saturation: 40 }],
      [{ hue: 100, saturation: 50 }],
    ]);
  });

  it('takes a colour typed as RGB or pasted in any common form, and shows it in its own', () => {
    const onCommit = vi.fn();

    render(
      <ColorPicker
        look="card"
        hasSwatches={false}
        value={{ hue: 200, saturation: 50 }}
        onChange={vi.fn()}
        onCommit={onCommit}
      />,
    );

    expect(screen.queryByRole('radiogroup', { name: 'Common colours' })).toBeNull();

    const hex = screen.getByRole<HTMLInputElement>('textbox', { name: 'Hex' });

    fireEvent.paste(hex, { clipboardData: { getData: () => 'rgb(255, 136, 0)' } });
    expect(onCommit).toHaveBeenLastCalledWith({ hue: 32, saturation: 100 });

    fireEvent.click(screen.getByRole('radio', { name: 'RGB' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'RGB' }), {
      target: { value: '0, 128, 255' },
    });

    expect(onCommit).toHaveBeenLastCalledWith({ hue: 210, saturation: 100 });
  });
});

describe('DurationField', () => {
  it('decomposes into the largest even unit and converts edits and unit changes', () => {
    const onChange = vi.fn();

    function Controlled() {
      const [value, setValue] = useState<number | null>(300_000);

      return (
        <DurationField
          label="For at least"
          value={value}
          maxMs={3_600_000}
          isOptional
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
      );
    }

    render(<Controlled />);

    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'For at least' });

    expect(input.value).toBe('5');
    expect(screen.getByRole('button', { name: 'Unit: min' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Common durations' })).toBeNull();

    // Non-digit characters are rejected.
    fireEvent.change(input, { target: { value: '5a' } });
    expect(input.value).toBe('5');
    expect(onChange).not.toHaveBeenCalled();

    // Valid integer update multiplies by the active unit.
    fireEvent.change(input, { target: { value: '10' } });
    expect(onChange).toHaveBeenLastCalledWith(600_000);

    // Clearing an optional field emits null.
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);

    // Re-enter value and switch unit.
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unit: min' }));
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);

    expect(items).toEqual(['s', 'min', 'h']);
    fireEvent.click(screen.getByRole('menuitem', { name: 's' }));
    expect(onChange).toHaveBeenLastCalledWith(2_000);
  });

  it('validates against maxMs and hides units larger than maxMs', () => {
    const onChange = vi.fn();

    render(
      <DurationField label="Time out after" value={10_000} maxMs={60_000} onChange={onChange} />,
    );

    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Time out after' });

    expect(input.value).toBe('10');
    fireEvent.change(input, { target: { value: '90' } });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('At most 1 min.');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Unit: s' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['s', 'min']);
  });

  it('shows ms only for sub-second values or bounds', () => {
    render(<DurationField label="Debounce" value={250} maxMs={10_000} onChange={vi.fn()} />);

    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Debounce' }).value).toBe('250');
    fireEvent.click(screen.getByRole('button', { name: 'Unit: ms' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['ms', 's']);
  });

  it('supports compact size and hidden label', () => {
    const { container } = render(
      <DurationField label="Hold" value={5_000} size="compact" isLabelHidden onChange={vi.fn()} />,
    );

    const label = container.querySelector('label');

    expect(label?.className).toContain('sr-only');
    expect(screen.getByRole('textbox', { name: 'Hold' }).parentElement?.className).toContain(
      'h-control-sm',
    );
  });
});

describe('OffsetStepper', () => {
  it('supports custom before, exact time, and after offsets with a single label', () => {
    const onChange = vi.fn();

    function Controlled() {
      const [value, setValue] = useState<number | undefined>(undefined);

      return (
        <OffsetStepper
          label="Offset"
          isLabelHidden={false}
          value={value}
          max={720}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
      );
    }

    const { container } = render(<Controlled />);

    expect(container.querySelectorAll('label').length).toBe(4); // 1 field label + 3 radio labels
    expect(screen.getByText('Offset')).toBeTruthy();
    expect(screen.queryByRole('spinbutton')).toBeNull();

    // Switch from Exact time to Before: seeds 15 min.
    fireEvent.click(screen.getByRole('radio', { name: 'Before' }));
    expect(onChange).toHaveBeenLastCalledWith(-15);

    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Offset' });

    expect(input.value).toBe('15');
    fireEvent.change(input, { target: { value: '45' } });
    expect(onChange).toHaveBeenLastCalledWith(-45);

    // Switch unit to hours with an in-bounds value.
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unit: min' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'h' }));
    expect(onChange).toHaveBeenLastCalledWith(-120);

    // Exceeding max shows an alert and does not emit.
    onChange.mockClear();
    fireEvent.change(input, { target: { value: '20' } });
    expect(screen.getByRole('alert').textContent).toContain('At most 12 h.');
    expect(onChange).not.toHaveBeenCalled();

    // Switch to After with valid value, then back to Exact time.
    fireEvent.change(input, { target: { value: '1' } });
    fireEvent.click(screen.getByRole('radio', { name: 'After' }));
    expect(onChange).toHaveBeenLastCalledWith(60);

    fireEvent.click(screen.getByRole('radio', { name: 'Exact time' }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    expect(screen.queryByRole('textbox', { name: 'Offset' })).toBeNull();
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

  it('always shows the state now of the entity it holds', () => {
    render(
      <QueryClientProvider client={cache()}>
        <EntityField label="Entity" value="light.desk" onChange={vi.fn()} />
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
