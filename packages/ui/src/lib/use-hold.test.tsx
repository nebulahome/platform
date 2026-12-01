/**
 * A hold acts once, and only when it lasts: letting go, a scroll taking the pointer, the focus
 * leaving or a key repeating never make it act early or twice.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useHold } from './use-hold.js';

/**
 * A bare button held for a second.
 *
 * @param props - What it calls.
 * @param props.onConfirm - Called once the hold is complete.
 * @returns The button, with how far the hold has got as its text.
 */
function Held(props: { readonly onConfirm: () => void }) {
  const { progress, handlers } = useHold(1000, false, props.onConfirm);

  return (
    <button type="button" {...handlers}>
      {progress.toFixed(1)}
    </button>
  );
}

/**
 * Lets time pass, frame by frame.
 *
 * @param ms - How long.
 */
function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('useHold', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('acts once a pointer has held it long enough', () => {
    const onConfirm = vi.fn();

    render(<Held onConfirm={onConfirm} />);
    fireEvent.pointerDown(screen.getByRole('button'));
    wait(500);
    expect(onConfirm).not.toHaveBeenCalled();
    wait(600);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button').textContent).toBe('0.0');
  });

  it('does nothing when the pointer is taken by a scroll or the focus leaves', () => {
    const onConfirm = vi.fn();

    render(<Held onConfirm={onConfirm} />);
    const button = screen.getByRole('button');

    fireEvent.pointerDown(button);
    wait(500);
    fireEvent.pointerCancel(button);
    wait(1000);
    fireEvent.pointerDown(button);
    wait(500);
    fireEvent.blur(button);
    wait(1000);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('is held by Space, and a repeating key does not restart it', () => {
    const onConfirm = vi.fn();

    render(<Held onConfirm={onConfirm} />);
    const button = screen.getByRole('button');

    fireEvent.keyDown(button, { key: ' ' });
    wait(600);
    fireEvent.keyDown(button, { key: ' ', repeat: true });
    wait(500);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.keyUp(button, { key: ' ' });
  });
});
