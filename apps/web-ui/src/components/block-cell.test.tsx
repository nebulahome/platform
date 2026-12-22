/**
 * A cell of a scene's grid: it opens on a press, is chosen by its corner mark, and says by name
 * and by data what the styles draw; and the rows of an editor's panel beside it.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AppIcon,
  BlockCell,
  BlockStatus,
  CanvasPanel,
  ChoiceChips,
  PanelRow,
  SelectField,
  Slider,
} from '@nebulahome/ui';

const GLYPH = <AppIcon id="lightbulb" size={18} />;

describe('BlockCell', () => {
  it('opens on a press, handing the event on, and is chosen by the mark on its corner', () => {
    const onSelect = vi.fn();
    const onToggle = vi.fn();

    render(
      <BlockCell
        tint="var(--color-lamp)"
        glyph={GLYPH}
        name="Floor lamp"
        words="On · 40 % · Amber"
        label="Floor lamp: On, 40 %, Amber"
        isEdited
        pick={{ label: 'Choose Floor lamp', isAlwaysShown: false, onToggle }}
        onSelect={(event) => {
          onSelect(event.ctrlKey);
        }}
      />,
    );

    const cell = screen.getByRole('button', { name: 'Floor lamp: On, 40 %, Amber' });

    fireEvent.click(cell, { ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Choose Floor lamp' }));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith(true);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(cell.hasAttribute('data-edited')).toBe(true);
    expect(cell.style.getPropertyValue('--lane')).toBe('var(--color-lamp)');
  });

  it('says it is chosen, how many it stands for, and how it went', () => {
    render(
      <BlockCell
        tint="var(--color-lamp)"
        glyph={GLYPH}
        name="Kitchen"
        count="3 lights"
        words="On"
        label="Kitchen, 3 lights: On"
        isGroup
        isPicked
        status={
          <BlockStatus tone="danger" isIconOnly title="2 did not answer">
            <AppIcon id="x" size={13} />
          </BlockStatus>
        }
        pick={{ label: 'Choose Kitchen', isAlwaysShown: true, onToggle: vi.fn() }}
        onSelect={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Choose Kitchen' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByText('3 lights')).toBeTruthy();
    expect(screen.getByRole('img', { name: '2 did not answer' })).toBeTruthy();
  });
});

describe('PanelRow in an editor’s panel', () => {
  it('holds a control or a bar, and is taken away by its cross', () => {
    const onRemove = vi.fn();

    render(
      <>
        <PanelRow size="panel" title="Power" control={<button type="button">On</button>} />
        <PanelRow size="panel" isBar onRemove={onRemove} removeLabel="Leave the brightness">
          <Slider
            look="bar"
            size="row"
            label="Brightness"
            isLabelHidden
            min={0}
            max={100}
            value={40}
            low={30}
            display="30–40 %"
            onChange={vi.fn()}
          />
        </PanelRow>
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Leave the brightness' }));

    const bar = screen.getByRole('slider', { name: 'Brightness' }).parentElement;

    expect(screen.getByText('Power')).toBeTruthy();
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(bar?.style.getPropertyValue('--slider-low')).toBe('75%');
    expect(bar?.dataset['size']).toBe('row');
  });
});

describe('Choices that are none, or need a second line', () => {
  it('says so in a menu whose value is none of its options', () => {
    render(
      <SelectField
        label="Mode"
        options={[{ value: 'heat', label: 'Heat' }]}
        value=""
        placeholder="Mixed"
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByRole('combobox').textContent).toContain('Mixed');
  });

  it('writes a chip’s note under its label', () => {
    render(
      <ChoiceChips
        label="Exclude"
        tone="exclude"
        options={[{ value: 'a', label: 'Kitchen lamp', note: 'Channel 1' }]}
        value={[]}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText('Channel 1')).toBeTruthy();
  });
});

describe('CanvasPanel, from one block to another', () => {
  const animate = vi.fn(() => new EventTarget() as unknown as Animation);

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    animate.mockClear();
  });

  const panel = (id: string, isOpen = true) => (
    <CanvasPanel isOpen={isOpen} label="Block" viewKey={id} swap="dissolve" head={<b>{id}</b>}>
      <Slider
        look="bar"
        label="Brightness"
        min={0}
        max={100}
        value={id === 'one' ? 20 : 80}
        display=""
        onChange={vi.fn()}
      />
    </CanvasPanel>
  );

  it('leaves a picture of the last over the next, out of reach, and glides its bars', () => {
    Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true });

    const { container, rerender } = render(panel('one'));

    rerender(panel('two'));

    const picture = container.querySelector<HTMLElement>('[data-leaving]');

    expect(picture?.textContent).toContain('one');
    expect(picture?.getAttribute('aria-hidden')).toBe('true');
    expect(picture?.querySelector('[id]')).toBeNull();
    expect(animate).toHaveBeenCalledWith(
      [{ '--slider-at': '20%' }, { '--slider-at': '80%' }],
      expect.anything(),
    );

    (animate.mock.results[0]?.value as unknown as EventTarget).dispatchEvent(new Event('finish'));

    expect(container.querySelector('[data-leaving]')).toBeNull();
  });

  it('pictures the last view, not the next, though development mounts each twice', () => {
    Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true });

    const { container, rerender } = render(<StrictMode>{panel('one')}</StrictMode>);

    rerender(<StrictMode>{panel('two')}</StrictMode>);
    rerender(<StrictMode>{panel('three')}</StrictMode>);

    const pictures = [...container.querySelectorAll('[data-leaving]')];

    expect(pictures.map((picture) => picture.querySelector('b')?.textContent)).toEqual(['two']);
  });

  it('leaves none while the panel is shut, or where nothing can move', () => {
    const { container, rerender } = render(panel('one'));

    rerender(panel('two'));

    expect(container.querySelector('[data-leaving]')).toBeNull();

    Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true });
    rerender(panel('two', false));
    rerender(panel('one', true));

    expect(container.querySelector('[data-leaving]')).toBeNull();
  });
});
