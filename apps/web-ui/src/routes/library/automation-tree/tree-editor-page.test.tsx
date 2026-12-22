/**
 * The tree editor opens an automation from a fresh read, edits it block by block with Undo, and
 * saves it. The API module is stood in for; the cache, the router and React Flow are the real
 * ones.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AutomationRun, AutomationView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  fetchAutomation,
  fetchAutomationRuns,
  testAutomationBlock,
  updateAutomation,
} from '@/library/api';

import { TreeEditorPage } from './tree-editor-page';

vi.mock('@/library/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAutomation: vi.fn(),
  fetchAutomationRuns: vi.fn(),
  testAutomationBlock: vi.fn(),
  updateAutomation: vi.fn(),
}));

/** A run that waited, then stopped. */
const RUN: AutomationRun = {
  id: '00000000-0000-4000-8000-0000000000f1',
  automationId: '00000000-0000-4000-8000-0000000000e1',
  time: new Date('2026-12-18T17:00:00Z'),
  trigger: { kind: 'manual' },
  result: 'success',
  finishedAt: new Date('2026-12-18T17:00:05Z'),
  durationMs: 5000,
  trace: [
    {
      path: 'triggers.0',
      kind: 'trigger',
      type: 'manual',
      at: new Date('2026-12-18T17:00:00Z'),
      durationMs: 0,
      result: 'ok',
    },
    {
      path: 'then.0',
      kind: 'action',
      type: 'wait_duration',
      at: new Date('2026-12-18T17:00:00Z'),
      durationMs: 5000,
      result: 'ok',
    },
  ],
  error: null,
};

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
  mode: 'single',
  maxRuntimeMs: 300_000,
  isEnabled: true,
  lastTriggeredAt: null,
  lastRun: null,
  icon: null,
  recentRuns: [],
  missing: { entities: [], areas: [], tags: [] },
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
 * @param state - What the list hands the editor as it opens it.
 * @returns The rendered page.
 */
function openEditor(state?: object) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[{ pathname: `/automations/${EVENING.id}`, state }]}>
        <Routes>
          <Route path="/automations" element={<p>The list</p>} />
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
  vi.mocked(fetchAutomationRuns)
    .mockReset()
    .mockResolvedValue({ items: [RUN] });
  vi.mocked(testAutomationBlock).mockReset();
  useSession.setState({ can: () => true });
});

describe('the tree editor', () => {
  it('opens the automation with its trigger and its blocks', async () => {
    openEditor();

    expect(await screen.findByText('Evening lights')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Manual:/u })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Wait:/u })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Stop:/u })).toBeTruthy();
  });

  it('removes a selected block, brings it back with Undo, and saves in place of Run now', async () => {
    openEditor();

    const wait = await screen.findByRole('button', { name: /^Wait:/u });

    fireEvent.click(wait);
    expect(wait.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(document, { key: 'Delete' });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Wait:/u })).toBeNull();
    });
    expect(screen.getByRole('button', { name: /1 unsaved change/u })).toBeTruthy();
    // Save stands where Run now was.
    expect(screen.queryByRole('button', { name: /Run now/u })).toBeNull();

    fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
    expect(await screen.findByRole('button', { name: /^Wait:/u })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /unsaved change/u })).toBeNull();
    expect(screen.getByRole('button', { name: /Run now/u })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Wait:/u }));
    fireEvent.keyDown(document, { key: 'Delete' });
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateAutomation).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(updateAutomation).mock.calls[0]?.[1].definition).toMatchObject({
      triggers: [{ type: 'manual' }],
      then: [{ type: 'stop' }],
    });
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /unsaved change/u })).toBeNull();
    // What was saved is no longer a change: no block keeps the edited badge.
    expect(document.querySelector('[data-edited]')).toBeNull();
  });

  it('adds the block picked at the end of the trunk, selected', async () => {
    openEditor();

    fireEvent.click(await screen.findByRole('button', { name: 'Add an action' }));

    const picker = await screen.findByRole('dialog');

    fireEvent.click(
      within(picker).getByRole('option', { name: /^WaitPause for a set duration$/u }),
    );

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Wait:/u })).toHaveLength(2);
    });

    const added = screen.getAllByRole('button', { name: /^Wait:/u })[1];

    expect(added?.getAttribute('aria-pressed')).toBe('true');
  });

  it('imports a file in one dialog: what it holds, then its actions at the end', async () => {
    openEditor();

    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Import/u }));

    const dialog = await screen.findByRole('dialog', { name: 'Import' });
    const importButton = within(dialog).getByRole('button', { name: 'Import' });

    expect(importButton.hasAttribute('disabled')).toBe(true);

    const file = new File(
      [
        JSON.stringify({
          format: 'nebula-home/automations',
          version: 2,
          automations: [
            {
              key: 'porch',
              name: 'Porch light',
              description: '',
              mode: 'single',
              isEnabled: true,
              definition: {
                triggers: [{ type: 'manual' }],
                then: [{ type: 'wait_duration', durationMs: 1000 }],
              },
            },
          ],
        }),
      ],
      'porch.json',
      { type: 'application/json' },
    );
    const input = dialog.querySelector('input[type="file"]');

    if (input === null) {
      throw new Error('The dialog has no file input');
    }

    fireEvent.change(input, { target: { files: [file] } });

    expect(await within(dialog).findByText('Porch light')).toBeTruthy();
    expect(dialog.textContent).toContain('1 trigger · 0 conditions · 1 action');

    fireEvent.click(importButton);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Wait:/u })).toHaveLength(2);
    });
  });

  it('removes a block from its context menu', async () => {
    openEditor();

    fireEvent.contextMenu(await screen.findByRole('button', { name: /^Wait:/u }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Remove/u }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Wait:/u })).toBeNull();
    });
  });

  it('asks before leaving with changes, and keeps editing when told', async () => {
    openEditor();

    fireEvent.click(await screen.findByRole('button', { name: /^Wait:/u }));
    fireEvent.keyDown(document, { key: 'Delete' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to Automations' }));

    expect(await screen.findByText('Leave without saving?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Leave without saving?' })).toBeNull();
    });
    expect(screen.queryByText('The list')).toBeNull();
  });

  it('tags the blocks a test reached, the tested one last', async () => {
    vi.mocked(testAutomationBlock).mockResolvedValue({
      kind: 'action',
      result: 'ok',
      durationMs: 10,
      steps: [],
    });
    openEditor();

    fireEvent.click(await screen.findByRole('button', { name: /^Wait:/u }));
    fireEvent.click(screen.getByRole('button', { name: /^Test/u }));

    expect(await screen.findByText('Passed')).toBeTruthy();
  });

  it('draws a run on the tree: what ran is Done', async () => {
    openEditor({ showRun: RUN.id });

    await waitFor(() => {
      expect(screen.getAllByText('Done').length).toBeGreaterThan(0);
    });
    // Its runs are read first, which says so in a status of its own.
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('Exit');
    });
  });
});
