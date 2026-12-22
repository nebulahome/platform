import { act, render, screen } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isOnlyPreloading, loadable } from '@/lib/loadable';
import { reloadForBuild } from '@/lib/reload-for-build';

vi.mock('@/lib/reload-for-build', () => ({ reloadForBuild: vi.fn(() => true) }));

/** One asking for the code: what it is answered with. */
type Ask = {
  readonly arrive: () => Promise<void>;
  readonly fail: (message: string) => Promise<void>;
};

/**
 * A component whose code comes when the test says so.
 *
 * @returns The component, and every time its code was asked for.
 */
function setup() {
  const asks: Ask[] = [];
  const Page = loadable<{ readonly name: string }>(
    async () =>
      new Promise((resolve, reject) => {
        asks.push({
          /** The code comes. */
          arrive: async () => {
            await act(async () => {
              resolve(({ name }) => <p>{`Page of ${name}`}</p>);
              await Promise.resolve();
            });
          },

          /**
           * It does not.
           *
           * @param message - Why.
           */
          fail: async (message) => {
            await act(async () => {
              reject(new Error(message));
              await Promise.resolve();
            });
          },
        });
      }),
  );

  return { Page, asks };
}

/** Says what was thrown while drawing. */
class Catch extends Component<{ readonly children: ReactNode }, { readonly said: string | null }> {
  public override state: { readonly said: string | null } = { said: null };

  /**
   * Keeps the message.
   *
   * @param error - What was thrown.
   * @returns The state.
   */
  public static getDerivedStateFromError(error: Error): { readonly said: string } {
    return { said: error.message };
  }

  /**
   * Draws the message, or what it holds.
   *
   * @returns The message or the children.
   */
  public override render(): ReactNode {
    return this.state.said ?? this.props.children;
  }
}

beforeEach(() => {
  vi.mocked(reloadForBuild).mockClear();
});

describe('loadable', () => {
  it('draws its wait, then itself', async () => {
    const { Page, asks } = setup();

    render(<Page name="Shelly" />);
    expect(screen.getByRole('status').textContent).toBe('Loading…');

    await asks[0]?.arrive();
    expect(screen.getByText('Page of Shelly')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('is drawn at once when it was read ahead', async () => {
    const { Page, asks } = setup();

    void Page.preload();
    await asks[0]?.arrive();
    render(<Page name="Shelly" />);

    expect(screen.getByText('Page of Shelly')).toBeTruthy();
    expect(asks).toHaveLength(1);
  });

  it('shares the reading under way with whoever opens it', async () => {
    const { Page, asks } = setup();

    void Page.preload();
    expect(isOnlyPreloading()).toBe(true);

    render(<Page name="Shelly" />);
    expect(isOnlyPreloading()).toBe(false);
    expect(asks).toHaveLength(1);

    await asks[0]?.arrive();
    expect(screen.getByText('Page of Shelly')).toBeTruthy();
    expect(isOnlyPreloading()).toBe(false);
  });

  it('asks again after a failure ahead, which nobody hears of', async () => {
    const { Page, asks } = setup();
    const ahead = Page.preload();

    await asks[0]?.fail('Failed to fetch dynamically imported module');
    await expect(ahead).resolves.toBeUndefined();

    render(<Page name="Shelly" />);
    expect(asks).toHaveLength(2);
    expect(reloadForBuild).not.toHaveBeenCalled();

    await asks[1]?.arrive();
    expect(screen.getByText('Page of Shelly')).toBeTruthy();
  });

  it('reads the app again when what failed ahead was a stylesheet, asked for only once', async () => {
    const { Page, asks } = setup();

    void Page.preload();
    await asks[0]?.fail('Unable to preload CSS for /assets/base-1234.css');
    render(<Page name="Shelly" />);

    expect(reloadForBuild).toHaveBeenCalledOnce();

    // Whoever chooses to stay is not left waiting.
    await asks[1]?.arrive();
    expect(screen.getByText('Page of Shelly')).toBeTruthy();
  });

  it('reads the app again for its styles though its code came at the second try', async () => {
    const { Page, asks } = setup();

    // Vite asks for a stylesheet once: the second try has the code, and no word of the styles.
    void Page.preload();
    await asks[0]?.fail('Unable to preload CSS for /assets/base-1234.css');
    void Page.preload();
    await asks[1]?.arrive();
    expect(reloadForBuild).not.toHaveBeenCalled();

    render(<Page name="Shelly" />);
    expect(reloadForBuild).toHaveBeenCalledOnce();
  });

  it('throws a failure to open where it is drawn', async () => {
    const { Page, asks } = setup();

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <Catch>
        <Page name="Shelly" />
      </Catch>,
    );
    await asks[0]?.fail('No such file');

    expect(screen.getByText('No such file')).toBeTruthy();
  });

  it('forgets a page left before its code came', async () => {
    const { Page, asks } = setup();
    const { unmount } = render(<Page name="Shelly" />);

    unmount();
    expect(isOnlyPreloading()).toBe(true);
    await asks[0]?.arrive();
    expect(isOnlyPreloading()).toBe(false);
  });
});
