import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { isWaiting } from '@/lib/is-waiting';
import { keepFailures } from '@/lib/keep-failures';

/** What each drawing said, in order. */
const drawn: string[] = [];
const ask = vi.fn<() => Promise<string>>();

/**
 * A list read by itself, and once more by a section that comes when the wait is over.
 *
 * @param props - Where it is drawn.
 * @param props.isSection - Whether it is that section.
 * @returns Its state in a word.
 */
function List(props: { readonly isSection?: boolean }) {
  const list = useQuery({ queryKey: ['list'], queryFn: ask, retry: false });
  const said = isWaiting(list) ? 'waits' : (list.error?.message ?? list.data ?? 'nothing');

  if (props.isSection === true) {
    return null;
  }

  drawn.push(said);

  return (
    <>
      <p>{said}</p>
      {isWaiting(list) ? null : <List isSection />}
    </>
  );
}

/**
 * A page that can be left.
 *
 * @returns The list, and the way out of it.
 */
function Page() {
  const [isOpen, setOpen] = useState(true);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(!isOpen);
        }}
      >
        Open or leave
      </button>
      {isOpen ? <List /> : null}
    </>
  );
}

describe('keepFailures', () => {
  it('keeps why a read failed while it is asked again, until it is read or left', async () => {
    const client = new QueryClient();

    keepFailures(client);
    ask.mockRejectedValue(new Error('Refused'));
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );

    // The section that mounts then asks again, and what was refused stays refused.
    await screen.findByText('Refused');
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    await act(async () => client.invalidateQueries());

    expect(ask.mock.calls.length).toBeGreaterThan(2);
    expect(drawn.slice(drawn.indexOf('Refused'))).not.toContain('waits');

    ask.mockResolvedValue('Here');
    await act(async () => client.invalidateQueries());
    expect(await screen.findByText('Here')).toBeTruthy();
  });

  it('forgets a failure that comes after the page was left', async () => {
    const client = new QueryClient();
    let refuse: (error: Error) => void = () => undefined;

    keepFailures(client);
    ask.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        refuse = reject;
      }),
    );
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );

    const button = screen.getByRole('button');

    act(() => {
      button.click();
    });
    await act(async () => {
      refuse(new Error('Refused'));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(client.getQueryState(['list'])?.status).toBe('error');
    });

    ask.mockReturnValue(new Promise(() => undefined));
    drawn.length = 0;
    act(() => {
      button.click();
    });

    expect(await screen.findByText('waits')).toBeTruthy();
    expect(drawn).not.toContain('Refused');
  });

  it('waits again on a page that was left', async () => {
    const client = new QueryClient();

    keepFailures(client);
    ask.mockRejectedValue(new Error('Refused'));
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );
    await screen.findByText('Refused');

    const button = screen.getByRole('button');

    act(() => {
      button.click();
    });
    ask.mockReturnValue(new Promise(() => undefined));
    act(() => {
      button.click();
    });

    expect(await screen.findByText('waits')).toBeTruthy();
  });
});
