import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { forgetListStates } from '@/lib/use-list-state';
import { fetchLogLines, fetchLogProblem, fetchLogSummary, startLogRecording } from '@/logs/api';
import { LogSettingsPage } from '@/routes/settings/logs/log-settings-page';
import { LogsPage } from '@/routes/settings/logs/logs-page';
import { updateServerSettings } from '@/settings/api';
import { DETAIL, logSampleCache, PROBLEMS, SUMMARY } from '@/testing/log-samples';

vi.mock('@/logs/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchLogSummary: vi.fn(),
  fetchLogLines: vi.fn(async () => Promise.resolve({ items: [] })),
  fetchLogProblem: vi.fn(),
  startLogRecording: vi.fn(async () => Promise.resolve(null)),
}));
vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  updateServerSettings: vi.fn(async () => Promise.resolve({ items: [] })),
}));

/**
 * Draws a page over the sample.
 *
 * @param page - The page.
 * @param address - Where it is opened.
 */
function show(page: React.ReactNode, address = '/'): void {
  render(
    <QueryClientProvider client={logSampleCache()}>
      <MemoryRouter initialEntries={[address]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * What the last summary was asked with.
 *
 * @returns The selection.
 */
function asked(): unknown {
  return vi.mocked(fetchLogSummary).mock.lastCall?.[0];
}

beforeEach(() => {
  forgetListStates();
  vi.mocked(fetchLogSummary).mockResolvedValue(SUMMARY);
  vi.mocked(fetchLogProblem).mockResolvedValue(DETAIL);
  useSession.setState({ can: () => true });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the Logs page', () => {
  it('says how many problems there are and which comes back most', () => {
    show(<LogsPage />);

    expect(screen.getByText('4 problems in the last 24 hours')).toBeTruthy();
    expect(screen.getByText('Most often: Shelly, Garage relay (41 times)')).toBeTruthy();
  });

  it('opens a problem on why, who asked and what led to it', async () => {
    show(<LogsPage />);
    fireEvent.click(screen.getByRole('button', { name: /could not read what its device/ }));

    expect(await screen.findByText('Anna, Safari on iPhone')).toBeTruthy();
    expect(screen.getByText('The answer to “lock” had no state in it')).toBeTruthy();
    expect(screen.getByText('Command handed over')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Front door' }).getAttribute('href')).toBe(
      `/devices/${PROBLEMS[1].device?.id ?? ''}`,
    );
  });

  it('goes from a problem to every line around it, half a minute each way', async () => {
    show(<LogsPage />, `/?open=${PROBLEMS[1].fingerprint}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Lines around it' }));

    const at = DETAIL.line.time.getTime();

    await waitFor(() => {
      expect(vi.mocked(fetchLogLines).mock.lastCall?.[0]).toMatchObject({
        from: new Date(at - 30_000).toISOString(),
        to: new Date(at + 30_000).toISOString(),
        levels: [],
      });
    });
  });

  it('shows what was around a problem, not only the request a link came for', async () => {
    show(<LogsPage />, `/?trace=01JF&open=${PROBLEMS[1].fingerprint}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Lines around it' }));
    await waitFor(() => {
      expect(vi.mocked(fetchLogLines).mock.lastCall?.[0]).toMatchObject({ trace: '' });
    });
  });

  it('opens the occurrence its row is about, not a later one', async () => {
    show(<LogsPage />, `/?open=${PROBLEMS[0].fingerprint}`);
    await waitFor(() => {
      expect(vi.mocked(fetchLogProblem).mock.lastCall?.slice(0, 2)).toEqual([
        PROBLEMS[0].fingerprint,
        PROBLEMS[0].lastAt,
      ]);
    });
  });

  it('does not say all is well when a filter is what hides the problems', async () => {
    vi.mocked(fetchLogSummary).mockResolvedValue({ ...SUMMARY, problems: [] });
    show(<LogsPage />, '/?q=nowhere');
    expect(await screen.findByText('No problem found')).toBeTruthy();
    expect(screen.queryByText('Nothing went wrong')).toBeNull();

    cleanup();
    forgetListStates();
    show(<LogsPage />, '/?period=1h');
    expect(await screen.findByText('Nothing went wrong')).toBeTruthy();
  });

  it('lets go of a stretch the period has moved past', async () => {
    show(<LogsPage />, '/?from=2020-01-01T00:00:00.000Z&to=2020-01-01T01:00:00.000Z');
    expect(screen.getByRole('button', { name: 'Show everything' })).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Show everything' })).toBeNull();
    });
  });

  it('keeps the lines there are when older ones cannot be read', async () => {
    vi.mocked(fetchLogLines).mockRejectedValue(new Error('away'));
    show(<LogsPage />, '/?view=lines');
    expect(screen.getByText('An automation run ended')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load older lines' }));
    await waitFor(() => {
      expect(vi.mocked(fetchLogLines)).toHaveBeenCalled();
    });
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByText('An automation run ended')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Load older lines' })).toBeTruthy();
  });

  it('narrows to a bar pressed and to a level alone, and shows everything again', async () => {
    show(<LogsPage />);

    const [bar] = SUMMARY.bars.slice(21);
    const bars = within(screen.getAllByRole('group')[0] ?? document.body);

    fireEvent.click(bars.getAllByRole('button')[21] ?? document.body);
    await waitFor(() => {
      expect(asked()).toMatchObject({ from: bar?.from.toISOString() });
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Warnings/ }));
    await waitFor(() => {
      expect(asked()).toMatchObject({ levels: ['warning'] });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show everything' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Show everything' })).toBeNull();
    });
  });

  it('records a source from its problem, for who may change settings', async () => {
    show(<LogsPage />, `/?open=${PROBLEMS[1].fingerprint}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    await waitFor(() => {
      expect(vi.mocked(startLogRecording).mock.lastCall?.[0]).toEqual(PROBLEMS[1].source);
    });

    cleanup();
    useSession.setState({ can: (permission) => permission !== 'settings:write' });
    show(<LogsPage />, `/?open=${PROBLEMS[1].fingerprint}`);
    expect(await screen.findByRole('button', { name: 'Lines around it' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('shows a device’s lines when a link came for them, and says so', async () => {
    show(<LogsPage />, '/?instance=garage-relay');

    expect(screen.getByText('Only garage-relay')).toBeTruthy();
    await waitFor(() => {
      expect(asked()).toMatchObject({ instance: 'garage-relay' });
    });
  });
});

describe('the log’s settings', () => {
  it('only shows the names hidden to who may not change them', () => {
    useSession.setState({ can: (permission) => permission === 'settings:read' });
    show(<LogSettingsPage />);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Locks' }).disabled).toBe(true);
  });

  it('shows what docker logs would say with each choice, and saves it', async () => {
    show(<LogSettingsPage />);

    expect(screen.getByText(/lock\.\[hidden\]/).textContent).not.toContain('Automation run');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Locks' }));
    fireEvent.click(screen.getAllByRole('radio', { name: 'Everything' })[1] ?? document.body);
    expect(screen.getByText(/lock\.front_door/).textContent).toContain('Automation run');

    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => {
      expect(vi.mocked(updateServerSettings).mock.lastCall?.[0]).toEqual({
        'logs.docker.hidden': ['camera', 'position', 'calendar'],
        'logs.docker.level': 'everything',
      });
    });
  });
});
