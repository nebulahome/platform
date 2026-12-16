/**
 * A popover that leaves as it came (`hasExit`): it stays a moment after it closes, fading, out of
 * the pointer's way, and is then removed; without it, or with less motion, it goes at once.
 */
import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Popover } from './popover.js';

/**
 * The popover under a button.
 *
 * @param props - Whether it is open, and whether it leaves.
 * @param props.isOpen - Whether it is open.
 * @param props.hasExit - Whether it fades out.
 * @returns The button and the popover.
 */
function Sample(props: { readonly isOpen: boolean; readonly hasExit: boolean }) {
  const { isOpen, hasExit } = props;
  const anchor = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button ref={anchor} type="button">
        Anchor
      </button>
      <Popover anchor={anchor} isOpen={isOpen} onClose={vi.fn()} label="Icons" hasExit={hasExit}>
        <p>Inside</p>
      </Popover>
    </>
  );
}

describe('Popover hasExit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // A DOM that animates: jsdom's does not, and there a popover goes at once.
    Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
      configurable: true,
      writable: true,
      value: () => [],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations');
    delete document.documentElement.dataset['motion'];
  });

  it('fades out for a moment, out of the pointer’s way, then goes', () => {
    const { rerender } = render(<Sample isOpen hasExit />);

    rerender(<Sample isOpen={false} hasExit />);

    const panel = screen.getByRole('dialog', { name: 'Icons' });

    expect(panel.className).toContain('animate-fall');
    // Not with its entrance as well: that one would win and the panel would sit still.
    expect(panel.className).not.toContain('animate-rise');
    expect(panel.className).toContain('pointer-events-none');

    act(() => {
      vi.advanceTimersByTime(130);
    });

    expect(screen.queryByRole('dialog', { name: 'Icons' })).toBeNull();
  });

  it('goes at once without it, or with less motion', () => {
    const { rerender } = render(<Sample isOpen hasExit={false} />);

    rerender(<Sample isOpen={false} hasExit={false} />);

    expect(screen.queryByRole('dialog', { name: 'Icons' })).toBeNull();

    document.documentElement.dataset['motion'] = 'reduced';
    rerender(<Sample isOpen hasExit />);
    rerender(<Sample isOpen={false} hasExit />);

    expect(screen.queryByRole('dialog', { name: 'Icons' })).toBeNull();
  });
});
