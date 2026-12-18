/**
 * The editor's stage pieces: the panel over the canvas, the glass islands, the canvas save bar.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  AppIcon,
  CanvasPanel,
  CanvasPanelHead,
  CanvasPanelSection,
  IconButton,
  Island,
  IslandDivider,
  SaveBar,
} from '@nebulahome/ui';

describe('CanvasPanel', () => {
  it('is a named region while open, and out of reach while shut', () => {
    const onClose = vi.fn();
    const panel = (isOpen: boolean) => (
      <CanvasPanel
        isOpen={isOpen}
        label="Details"
        viewKey="details"
        head={<CanvasPanelHead title="Details" closeLabel="Close (Esc)" onClose={onClose} />}
      >
        <CanvasPanelSection title="Logic" aside="2 of 20" note="It holds when this is true">
          <span>Fields</span>
        </CanvasPanelSection>
      </CanvasPanel>
    );
    const { rerender } = render(panel(true));

    expect(screen.getByRole('complementary', { name: 'Details' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Logic/u }).textContent).toContain('2 of 20');
    expect(screen.getByText('It holds when this is true')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close (Esc)' }));

    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(panel(false));

    expect(screen.queryByRole('complementary', { name: 'Details' })).toBeNull();
  });
});

describe('Island', () => {
  it('is a toolbar whose arrow keys move between its controls', () => {
    render(
      <Island label="Zoom">
        <IconButton label="Zoom out">
          <AppIcon id="minus" size={16} />
        </IconButton>
        <IslandDivider />
        <IconButton label="Zoom in">
          <AppIcon id="plus" size={16} />
        </IconButton>
      </Island>,
    );

    const out = screen.getByRole('button', { name: 'Zoom out' });

    out.focus();
    fireEvent.keyDown(out, { key: 'ArrowRight' });

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Zoom in' }));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' });

    expect(document.activeElement).toBe(out);
    expect(screen.getByRole('toolbar', { name: 'Zoom' })).toBeTruthy();
  });
});

describe('SaveBar on a canvas', () => {
  it('says its words, and undoes only what can be undone', () => {
    const onUndo = vi.fn();
    const onSave = vi.fn();

    render(
      <SaveBar
        placement="canvas"
        count={1}
        label="Unsaved changes"
        history={{ canUndo: true, canRedo: false, onUndo, onRedo: vi.fn() }}
        onDiscard={vi.fn()}
        onSave={onSave}
      />,
    );

    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)' }).hasAttribute('disabled'),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Undo (Ctrl+Z)' }));
    fireEvent.click(screen.getByRole('button', { name: /Save/u }));

    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
