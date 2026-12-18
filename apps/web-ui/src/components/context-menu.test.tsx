/**
 * The kit's context menu, pressed buttons and quiet notes: a menu opened at a point, its keys
 * and how it closes; a button that shows its view is open; a note with no alarm in it.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Button, ContextMenu, Note } from '@nebulahome/ui';

describe('ContextMenu', () => {
  it('opens at a point, focuses its first choice and walks with the keys', () => {
    const onClose = vi.fn();
    const onCopy = vi.fn();

    render(
      <ContextMenu
        label="Block"
        heading="Hall light · turn on"
        at={{ x: 40, y: 60 }}
        onClose={onClose}
        items={[
          { label: 'Open', shortcut: '↵', onSelect: vi.fn() },
          { label: 'Copy', shortcut: 'Ctrl C', onSelect: onCopy },
          { label: 'Remove', tone: 'danger', onSelect: vi.fn() },
        ]}
      />,
    );

    const menu = screen.getByRole('menu', { name: 'Block' });

    expect(screen.getByText('Hall light · turn on')).toBeTruthy();
    expect(screen.getByText('Ctrl C')).toBeTruthy();
    expect(document.activeElement?.textContent).toContain('Open');

    fireEvent.keyDown(menu, { key: 'End' });

    expect(document.activeElement?.textContent).toContain('Remove');

    fireEvent.keyDown(menu, { key: 'Home' });
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    fireEvent.click(document.activeElement as HTMLElement);

    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape and on a press outside it', () => {
    const onClose = vi.fn();

    render(
      <ContextMenu
        label="Block"
        at={{ x: 0, y: 0 }}
        onClose={onClose}
        items={[{ label: 'Open', onSelect: vi.fn() }]}
      />,
    );

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.pointerDown(document.body);

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('draws nothing while shut', () => {
    render(<ContextMenu label="Block" at={null} onClose={vi.fn()} items={[]} />);

    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('Button isPressed', () => {
  it('says whether its view is open', () => {
    const { rerender } = render(
      <Button variant="bare" isPressed>
        History
      </Button>,
    );

    expect(screen.getByRole('button', { name: 'History' }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    rerender(<Button variant="bare">History</Button>);

    expect(screen.getByRole('button', { name: 'History' }).hasAttribute('aria-pressed')).toBe(
      false,
    );
  });
});

describe('Note neutral', () => {
  it('is a plain note, not a status', () => {
    render(<Note tone="neutral">Not reached in the last run.</Note>);

    expect(screen.getByRole('note').textContent).toContain('Not reached');
  });
});
