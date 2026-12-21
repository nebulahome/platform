/**
 * The parts of the Backup page that stayed, now built from the kit: they still do what they did.
 * The restore dialog sends the key file chosen, the folder browser walks into a folder and hands
 * it back, and the progress card still tells a screen reader how the backup goes.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { browseFolders, startRestore } from '@/backup/api';
import { BackupProgressCard } from '@/routes/settings/backup-progress-card';
import { FolderBrowserDialog } from '@/routes/settings/folder-browser-dialog';
import { RestoreDialog } from '@/routes/settings/restore-dialog';
import { SAMPLE_ARCHIVES } from '@/testing/backup-samples';

vi.mock('@/backup/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startRestore: vi.fn(),
  browseFolders: vi.fn(),
}));

/**
 * Renders a part around a cache of its own.
 *
 * @param part - The part.
 */
function renderWithCache(part: ReactElement): void {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {part}
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(startRestore).mockReset().mockResolvedValue('00000000-0000-4000-8000-00000000aa77');
  vi.mocked(browseFolders).mockReset();
});

describe('RestoreDialog', () => {
  it('sends the key file chosen for a backup made with another key', async () => {
    const archive = Object.values(SAMPLE_ARCHIVES)
      .flat()
      .find((each) => each.restorable === 'needs-key');

    if (archive === undefined) {
      throw new Error('The samples hold no backup made with another key');
    }

    renderWithCache(<RestoreDialog archive={archive} onClose={vi.fn()} />);

    const key = new File(['{"format":"nebulahome-backup-key"}'], 'key.json');

    fireEvent.drop(screen.getByText(/another installation/u), { dataTransfer: { files: [key] } });
    await screen.findByText('key.json');
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => {
      expect(startRestore).toHaveBeenCalledWith(
        expect.objectContaining({
          archiveName: archive.name,
          keyFile: '{"format":"nebulahome-backup-key"}',
        }),
      );
    });
  });
});

describe('RestoreDialog, for a backup made with this key', () => {
  it('sends no key file, whatever was chosen for another backup: it would become the key here', async () => {
    const all = Object.values(SAMPLE_ARCHIVES).flat();
    const theirs = all.find((each) => each.restorable === 'needs-key');
    const ours = all.find((each) => each.restorable === 'ok');

    if (theirs === undefined || ours === undefined) {
      throw new Error('The samples hold no such backups');
    }

    const cache = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={cache}>
        <RestoreDialog archive={theirs} onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.drop(screen.getByText(/another installation/u), {
      dataTransfer: { files: [new File(['{"a":"key"}'], 'key.json')] },
    });
    await screen.findByText('key.json');
    rerender(
      <QueryClientProvider client={cache}>
        <RestoreDialog archive={ours} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => {
      expect(startRestore).toHaveBeenCalled();
    });
    expect(vi.mocked(startRestore).mock.calls[0]?.[0]).not.toHaveProperty('keyFile');
  });
});

describe('FolderBrowserDialog', () => {
  it('walks into a folder and hands it back', async () => {
    vi.mocked(browseFolders).mockImplementation(async (path?: string) =>
      Promise.resolve({
        path: path ?? '/',
        parent: '/',
        directories: path === '/mnt' ? ['usb'] : [],
        isTruncated: false,
        isWritable: path !== '/mnt',
      }),
    );

    const onChoose = vi.fn();

    renderWithCache(
      <FolderBrowserDialog isOpen start="/mnt" onClose={vi.fn()} onChoose={onChoose} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /usb/u }));
    await screen.findByText('No folders in here.');
    fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }));

    expect(onChoose).toHaveBeenCalledWith('/mnt/usb');
  });
});

describe('BackupProgressCard', () => {
  it('tells a screen reader how far the backup is', () => {
    render(
      <BackupProgressCard
        run={{
          runId: '00000000-0000-4000-8000-00000000aa09',
          phase: 'uploading',
          startedAt: new Date(),
          bytesDone: 1,
          bytesTotal: 2,
          ending: null,
          isLeaving: false,
        }}
        hasHistory
        hasPackages={false}
        hasContainers={false}
        locationCount={2}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).not.toBeNull();
  });
});
