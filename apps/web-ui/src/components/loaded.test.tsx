import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Loaded } from '@/components/loaded';
import { ApiError } from '@/lib/api-error';
import { isWaiting } from '@/lib/is-waiting';

const READING = { data: undefined, error: null, fetchStatus: 'fetching' } as const;
const SWITCHED_OFF = { data: undefined, error: null, fetchStatus: 'idle' } as const;
const REFUSED = {
  data: undefined,
  error: new ApiError({ status: 403, code: 'PERMISSION', message: 'You may not read devices.' }),
  fetchStatus: 'idle',
} as const;

/**
 * Draws a list's length.
 *
 * @param list - The list.
 * @returns The line.
 */
function counted(list: readonly string[]) {
  return <p>{`${String(list.length)} devices`}</p>;
}

describe('Loaded', () => {
  it('waits, and says nothing of what it does not know', () => {
    render(<Loaded query={READING}>{counted}</Loaded>);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByText('0 devices')).toBeNull();
  });

  it('draws what it holds, an empty list too', () => {
    render(<Loaded query={{ data: [], error: null, fetchStatus: 'idle' }}>{counted}</Loaded>);

    expect(screen.getByText('0 devices')).toBeTruthy();
  });

  it('says why it could not be read', () => {
    render(<Loaded query={REFUSED}>{counted}</Loaded>);

    expect(screen.getByRole('alert').textContent).toBe('You may not read devices.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps what it holds while it is read again, and when that failed', () => {
    const { rerender } = render(
      <Loaded query={{ data: ['a'], error: null, fetchStatus: 'fetching' }}>{counted}</Loaded>,
    );

    expect(screen.getByText('1 devices')).toBeTruthy();

    rerender(<Loaded query={{ ...REFUSED, data: ['a'] }}>{counted}</Loaded>);
    expect(screen.getByText('1 devices')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not wait for a read that is switched off', () => {
    const { container } = render(<Loaded query={SWITCHED_OFF}>{counted}</Loaded>);

    expect(container.innerHTML).toBe('');
  });
});

describe('isWaiting', () => {
  it('is true while any first answer is to come, and not for one off, refused or here', () => {
    const here = { data: 1, error: null, fetchStatus: 'fetching' } as const;

    expect(isWaiting(here, READING)).toBe(true);
    expect(isWaiting(here, SWITCHED_OFF, REFUSED)).toBe(false);
  });
});
