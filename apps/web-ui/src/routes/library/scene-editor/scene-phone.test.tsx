/**
 * The scene editor on a phone: a bar along the bottom, the panel as a sheet, and several blocks
 * chosen by holding one down.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { MOVIE_NIGHT, seedSceneHouse } from '@/testing/scene-samples';

import { SceneEditorPage } from './scene-editor-page';

/**
 * A block, by the start of what it says.
 *
 * @param start - "Floor lamp".
 * @returns Its button.
 */
const block = (start: string): HTMLElement =>
  screen.getByRole('button', { name: new RegExp(`^${start} · `, 'u') });

/**
 * Whether the sheet is up.
 *
 * @returns True while it is.
 */
const isSheetUp = (): boolean => screen.queryByRole('complementary', { name: 'Block' }) !== null;

/**
 * Puts a finger down on a block, for a while.
 *
 * @param element - The block.
 * @param ms - How long.
 * @param by - How far it moves meanwhile.
 */
function press(element: HTMLElement, ms: number, by = 0): void {
  const finger = { pointerType: 'touch', isPrimary: true, clientX: 50, clientY: 50 };

  fireEvent.pointerDown(element, finger);

  if (by !== 0) {
    fireEvent.pointerMove(element, { ...finger, clientY: 50 + by });
  }

  act(() => {
    vi.advanceTimersByTime(ms);
  });
  fireEvent.pointerUp(element, finger);

  // A finger that scrolled is no press.
  if (by === 0) {
    fireEvent.click(element);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('639.98px'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      public observe = vi.fn();
      public unobserve = vi.fn();
      public disconnect = vi.fn();
    },
  );
  useSession.setState({ can: () => true });

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  seedSceneHouse(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/scenes/${MOVIE_NIGHT.id}`]}>
        <Routes>
          <Route path="/scenes" element={<p>The list</p>} />
          <Route path="/scenes/:sceneId" element={<SceneEditorPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('on a phone', () => {
  it('opens a block in a sheet, which its handle closes', () => {
    press(block('Floor lamp'), 40);
    expect(isSheetUp()).toBe(true);

    const handle = screen.getByRole('button', { name: 'Make it taller' });

    Object.assign(handle, { setPointerCapture: vi.fn() });
    fireEvent.pointerDown(handle, { clientY: 400 });
    fireEvent.pointerMove(handle, { clientY: 480 });
    fireEvent.pointerUp(handle, { clientY: 480 });
    expect(isSheetUp()).toBe(false);
  });

  it('chooses several from a block held down, and sets them together', () => {
    // No corner marks until then: a finger has nothing to hover.
    expect(screen.queryByRole('button', { name: 'Choose Side lamp' })).toBeNull();

    press(block('Floor lamp'), 500);
    expect(isSheetUp()).toBe(false);

    press(block('Side lamp'), 40);

    const bar = within(screen.getByRole('toolbar', { name: 'Choosing' }));

    expect(bar.getByText('2 selected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Apply now' })).toBeNull();

    fireEvent.click(bar.getByRole('button', { name: 'Set together' }));
    expect(isSheetUp()).toBe(true);
    expect(screen.getByText('Floor lamp and Side lamp')).toBeTruthy();
  });

  it('does not take a scroll for a hold', () => {
    press(block('Floor lamp'), 500, 40);

    expect(screen.queryByRole('toolbar', { name: 'Choosing' })).toBeNull();
  });

  it('ends the choosing with the way back, before leaving', () => {
    press(block('Floor lamp'), 500);
    fireEvent.click(screen.getByRole('button', { name: 'Back to Scenes' }));

    expect(screen.queryByRole('toolbar', { name: 'Choosing' })).toBeNull();
    expect(block('Floor lamp')).toBeTruthy();
  });

  it('keeps the code under More', () => {
    fireEvent.click(screen.getByRole('button', { name: 'More' }));

    expect(screen.getByRole('menuitem', { name: 'Code' })).toBeTruthy();
  });
});
