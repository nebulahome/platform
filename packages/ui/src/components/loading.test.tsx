import { readFileSync } from 'node:fs';
import path from 'node:path';

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Loading, LOADING_DELAY_MS } from './loading.js';
import { Logo } from './logo.js';
import { Spinner } from './spinner.js';

/** The class that keeps a wait hidden at first. */
const LATE = 'animate-loading-in';

/**
 * Lets time go by.
 *
 * @param ms - How long, in milliseconds.
 */
function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** When the next test starts: a faked clock begins at nought, and a wait remembers the last one. */
let startsAt = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout'] });
  startsAt += 60_000;
  vi.advanceTimersByTime(startsAt);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Loading', () => {
  it('tells a screen reader it is loading, and not the name of the product', () => {
    render(<Loading />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('writes what is being read, when it is said', () => {
    render(<Loading label="Asking Docker Hub…" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^Asking Docker Hub…$/u);
    expect(screen.getByText('Asking Docker Hub…')).not.toHaveClass('sr-only');
  });

  it('shows nothing for a moment', () => {
    render(<Loading />);

    expect(screen.getByRole('status')).toHaveClass(LATE);
  });

  it('takes over at once from a mark that was on, so it does not go out and come back', () => {
    const { rerender } = render(<Loading key="code" size="page" />);

    pass(LOADING_DELAY_MS + 50);
    rerender(<Loading key="data" size="page" />);

    expect(screen.getByRole('status')).not.toHaveClass(LATE);
  });

  it('takes over from one that went a moment ago', () => {
    const { rerender } = render(<Loading />);

    pass(LOADING_DELAY_MS + 50);
    rerender(<p>Header</p>);
    pass(100);
    rerender(<Loading />);

    expect(screen.getByRole('status')).not.toHaveClass(LATE);
  });

  it('waits its moment again after one nobody saw, or one long gone', () => {
    const { rerender } = render(<Loading key="quick" />);

    pass(50);
    rerender(<Loading key="next" />);
    expect(screen.getByRole('status')).toHaveClass(LATE);

    pass(LOADING_DELAY_MS + 50);
    rerender(<p>Content</p>);
    pass(1000);
    rerender(<Loading key="later" />);
    expect(screen.getByRole('status')).toHaveClass(LATE);
  });

  it('waits its moment whatever a smaller one is doing', () => {
    const { rerender } = render(<Loading size="line" />);

    pass(LOADING_DELAY_MS + 50);
    rerender(
      <>
        <Loading size="line" />
        <Loading size="page" className="the-page" />
      </>,
    );

    expect(document.querySelector('.the-page')).toHaveClass(LATE);
  });

  it('knows the delay the stylesheet has', () => {
    const theme = readFileSync(path.resolve('src/theme.css'), 'utf8');
    const declared = /--animate-loading-in:\s*loading-in\s+\d+ms\s+\S+\s+(\d+)ms/u.exec(theme);

    expect(Number(declared?.[1])).toBe(LOADING_DELAY_MS);
  });
});

describe('Logo', () => {
  it('cuts each mark on the page with a mask of its own', () => {
    const { container } = render(
      <>
        <Logo />
        <Logo />
      </>,
    );
    const ids = [...container.querySelectorAll('mask')].map((mask) => mask.id);

    expect(new Set(ids).size).toBe(2);
    expect(
      [...container.querySelectorAll('rect[mask]')].map((ring) => ring.getAttribute('mask')),
    ).toEqual(ids.map((id) => `url(#${id})`));
  });
});

describe('Spinner', () => {
  it('is silent beside words, and says what is under way when there are none', () => {
    const { container, rerender } = render(<Spinner />);

    expect(container.querySelector('svg')).toHaveClass('animate-orbit');
    expect(screen.queryByRole('status')).toBeNull();

    rerender(<Spinner label="Sending" size={22} className="text-cyan" />);
    expect(screen.getByRole('status', { name: 'Sending' })).toBeTruthy();
    expect(container.querySelector('svg')).toHaveClass('text-cyan');
    expect(container.querySelector('svg')).toHaveAttribute('width', '22');
  });
});
