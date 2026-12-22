import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { DataAndRetention } from '@/routes/settings/data-and-retention';
import { updateServerSettings } from '@/settings/api';
import { logSampleCache } from '@/testing/log-samples';

vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  updateServerSettings: vi.fn(async () => Promise.resolve({ items: [] })),
}));

/**
 * Draws the page and chooses how long the log is kept.
 *
 * @param days - The choice.
 */
function keepLogs(days: string): void {
  useSession.setState({ can: () => true });
  render(
    <QueryClientProvider client={logSampleCache()}>
      <MemoryRouter>
        <DataAndRetention />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('combobox', { name: /Logs/ }));
  fireEvent.click(screen.getByRole('option', { name: days }));
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('asks before a shorter duration, which deletes what is older', async () => {
  keepLogs('7 days');

  expect(await screen.findByText('Logs: older than 7 days')).toBeTruthy();
  expect(updateServerSettings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save and delete' }));
  await waitFor(() => {
    expect(updateServerSettings).toHaveBeenCalledWith({ 'history.logs.retention_days': 7 });
  });
});

it('saves a longer one at once', async () => {
  keepLogs('30 days');
  await waitFor(() => {
    expect(updateServerSettings).toHaveBeenCalledWith({ 'history.logs.retention_days': 30 });
  });
});
