/**
 * The tree editor opens an automation from a fresh read, edits it block by block with Undo, and
 * saves it. The API module is stood in for; the cache, the router and React Flow are the real
 * ones.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AutomationView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { fetchAutomation, updateAutomation } from '@/library/api';

import { TreeEditorPage } from './tree-editor-page';

vi.mock('@/library/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAutomation: vi.fn(),
  updateAutomation: vi.fn(),
}));

/** An automation with one trigger and two blocks. */
const EVENING: AutomationView = {
  id: '00000000-0000-4000-8000-0000000000e1',
  key: 'evening_lights',
  name: 'Evening lights',
  description: '',
  definition: {
    triggers: [{ type: 'manual' }],
    then: [{ type: 'wait_duration', durationMs: 5000 }, { type: 'stop' }],
  },
  definitionVersion: 1,
  mode: 'single',
  maxRuntimeMs: 300_000,
  isEnabled: true,
  lastTriggeredAt: null,
  lastRun: null,
  icon: null,
  recentRuns: [],
  missingEntities: [],
};

/** Measures nothing: jsdom has no layout. */
class NoResize {
  /** Observes nothing. */
  public observe(): void {
    // jsdom lays nothing out.
  }

  /** Stops observing nothing. */
  public unobserve(): void {
    // jsdom lays nothing out.
  }

  /** Lets go of nothing. */
  public disconnect(): void {
    // jsdom lays nothing out.
  }
}

/**
 * Opens the editor on the automation.
 *
 * @returns The rendered page.
 */
function openEditor() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/automations/${EVENING.id}`]}>
        <Routes>
          <Route path="/automations/:automationId" element={<TreeEditorPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', NoResize);
});

beforeEach(() => {
  vi.mocked(fetchAutomation).mockReset().mockResolvedValue(EVENING);
  vi.mocked(updateAutomation).mockReset().mockResolvedValue(EVENING);
  useSession.setState({ can: () => true });
});

describe('the tree editor', () => {
  it('opens the automation with its trigger and its blocks', async () => {
    openEditor();

    expect(await screen.findByText('Evening lights')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Manual:/u })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Wait a fixed time:/u })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^End this run:/u })).toBeTruthy();
  });

  it('removes a selected block, brings it back with Undo, and saves', async () => {
    openEditor();

    const wait = await screen.findByRole('button', { name: /^Wait a fixed time:/u });

    fireEvent.click(wait);
    expect(wait.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(document, { key: 'Delete' });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Wait a fixed time:/u })).toBeNull();
    });
    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
    expect(await screen.findByRole('button', { name: /^Wait a fixed time:/u })).toBeTruthy();
    expect(screen.queryByText('Unsaved changes')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Wait a fixed time:/u }));
    fireEvent.keyDown(document, { key: 'Delete' });
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateAutomation).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(updateAutomation).mock.calls[0]?.[1].definition).toMatchObject({
      triggers: [{ type: 'manual' }],
      then: [{ type: 'stop' }],
    });
    await waitFor(() => {
      expect(screen.queryByText('Unsaved changes')).toBeNull();
    });
  });

  it('adds the block picked at the end of the trunk, selected', async () => {
    openEditor();

    fireEvent.click(await screen.findByRole('button', { name: 'Add an action' }));

    const picker = await screen.findByRole('dialog');

    fireEvent.click(within(picker).getByRole('option', { name: /Wait a fixed time/u }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Wait a fixed time:/u })).toHaveLength(2);
    });

    const added = screen.getAllByRole('button', { name: /^Wait a fixed time:/u })[1];

    expect(added?.getAttribute('aria-pressed')).toBe('true');
  });
});
