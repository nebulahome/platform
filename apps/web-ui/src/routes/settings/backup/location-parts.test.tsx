/**
 * What a location keeps is the owner's to choose: too little room is said, never acted on, and a
 * disk that is unplugged keeps its list until the owner says it was emptied.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BackupLocationView } from '@nebulahome/contracts';

import { archivesOf, fetchLocationArchives, scanLocation } from '@/backup/api';
import { formOf } from '@/backup/location-form';
import { ArchiveTable } from '@/routes/settings/backup/archive-table';
import { LocationCard } from '@/routes/settings/backup/location-card';
import { LocationEditDialog } from '@/routes/settings/backup/location-edit-dialog';
import { KeepFields } from '@/routes/settings/backup/location-fields';
import { SAMPLE_ARCHIVES, SAMPLE_LOCATIONS, SAMPLE_STATUS } from '@/testing/backup-samples';

vi.mock('@/backup/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchLocationArchives: vi.fn(),
  scanLocation: vi.fn(),
}));

const [SYSTEM, NAS] = SAMPLE_LOCATIONS as [BackupLocationView, BackupLocationView];
const LISTED = {
  items: SAMPLE_ARCHIVES[NAS.id] ?? [],
  scannedAt: new Date(),
  problem: null,
  isDisconnected: false,
};

/**
 * Renders a part around a cache.
 *
 * @param part - The part.
 * @param cache - The cache; an empty one when absent.
 */
function renderWithCache(
  part: ReactElement,
  cache: QueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
): void {
  render(
    <QueryClientProvider client={cache}>
      <MemoryRouter>{part}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(fetchLocationArchives).mockReset().mockResolvedValue(LISTED);
  vi.mocked(scanLocation).mockReset().mockResolvedValue(LISTED);
});

describe('KeepFields', () => {
  /**
   * The fields, for a disk with room for three.
   *
   * @param archiveCount - The backups there already.
   * @param removed - How many of them the next one removes.
   * @returns What changed the form.
   */
  function keepSeven(archiveCount: number, removed: number): ReturnType<typeof vi.fn> {
    const onChange = vi.fn();

    render(
      <KeepFields
        form={formOf(null)}
        onChange={onChange}
        frequency={{ mode: 'daily' }}
        each={3_000_000_000}
        slots={3}
        nextRunAt={null}
        archiveCount={archiveCount}
        removed={removed}
      />,
    );

    return onChange;
  }

  it('says that fewer fit, and leaves the number as it is', () => {
    const onChange = keepSeven(0, 0);

    expect(screen.getByText(/2 is the most that fits/u)).toBeDefined();
    expect(screen.getByText('7 backups')).toBeDefined();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('says how many of the backups there already the next one removes', () => {
    keepSeven(9, 3);

    expect(screen.getByText('The next backup removes the 3 oldest there.')).toBeDefined();
  });
});

describe('LocationEditDialog', () => {
  it('says how many backups go when fewer are kept, and nothing while it is as it was', async () => {
    const cache = new QueryClient();
    const kept = { ...LISTED.items[0], isKept: true };

    cache.setQueryData(archivesOf(NAS.id), {
      ...LISTED,
      items: [kept, ...LISTED.items.slice(1).map((archive) => ({ ...archive, isKept: false }))],
    });
    renderWithCache(
      <LocationEditDialog
        location={{ ...NAS, retention: { mode: 'count', value: 3 } }}
        status={SAMPLE_STATUS}
        frequency={{ mode: 'daily' }}
        each={null}
        onClose={vi.fn()}
      />,
      cache,
    );

    // Five that are not kept, and room for three: that they go is no news.
    expect(screen.queryByText(/The next backup removes/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lower Keep' }));

    expect(await screen.findByText('The next backup removes the 4 oldest there.')).toBeDefined();
  });
});

describe('ArchiveTable', () => {
  const props = {
    location: NAS,
    status: SAMPLE_STATUS,
    canAct: true,
    onRestore: vi.fn(),
    onDelete: vi.fn(),
    onDownloadKey: vi.fn(),
  };

  it("keeps an unplugged disk's list, and forgets it only after asking", async () => {
    vi.mocked(fetchLocationArchives).mockResolvedValue({
      ...LISTED,
      problem: 'The folder is empty, but there were backups in it: is the disk connected?',
      isDisconnected: true,
    });
    renderWithCache(<ArchiveTable {...props} />);

    expect(await screen.findByText(/Connect the disk and look again/u)).toBeDefined();
    expect(screen.getAllByRole('button', { name: 'More for this backup' }).length).toBeGreaterThan(
      0,
    );

    fireEvent.click(screen.getByRole('button', { name: 'I emptied it' }));
    expect(scanLocation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Forget them' }));

    await waitFor(() => {
      expect(scanLocation).toHaveBeenCalledWith(NAS.id, true);
    });
  });

  it('keeps the backups on the page when reading them again fails', async () => {
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    cache.setQueryData(archivesOf(NAS.id), LISTED);
    vi.mocked(fetchLocationArchives).mockRejectedValue(new Error('the API is restarting'));
    renderWithCache(<ArchiveTable {...props} />, cache);

    await waitFor(() => {
      expect(cache.getQueryState(archivesOf(NAS.id))?.status).toBe('error');
    });
    expect(screen.getAllByRole('button', { name: 'More for this backup' }).length).toBeGreaterThan(
      0,
    );
  });

  it('can look again when nothing could be read', async () => {
    vi.mocked(fetchLocationArchives).mockRejectedValue(new Error('the API is restarting'));
    renderWithCache(<ArchiveTable {...props} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Look again' }));

    await waitFor(() => {
      expect(scanLocation).toHaveBeenCalledWith(NAS.id, false);
    });
  });
});

describe('LocationCard', () => {
  it.each([
    ['this machine, which has no connection to try', SYSTEM, 0],
    ['a share', NAS, 1],
  ])('offers to try again: %s', (nothing, location, count) => {
    renderWithCache(
      <LocationCard
        location={{ ...location, lastResult: 'failure', lastError: 'It failed.' }}
        status={SAMPLE_STATUS}
        frequency={{ mode: 'daily' }}
        each={null}
        canWrite
        canAct
        highlighted={null}
        onEdit={vi.fn()}
        onUpload={vi.fn()}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
        onDownloadKey={vi.fn()}
      />,
    );

    expect(screen.queryAllByRole('button', { name: 'Try again' })).toHaveLength(count);
  });
});
