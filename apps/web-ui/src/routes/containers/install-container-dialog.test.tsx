/**
 * Installing a container: an image found or written whole, its settings filled in from what it
 * declares, and what stands in the way said where it is.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { describeImage, fetchImageTags, installContainer, searchImages } from '@/containers/api';

import { InstallContainerDialog } from './install-container-dialog';

vi.mock(import('@/containers/api'), async (load) => ({
  ...(await load()),
  describeImage: vi.fn(),
  fetchImageTags: vi.fn(),
  installContainer: vi.fn(),
  searchImages: vi.fn(),
}));

const onClose = vi.fn();

/** Draws the dialog, open, on a machine that runs a jellyfin already. */
function renderDialog(): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InstallContainerDialog isOpen taken={['jellyfin']} onClose={onClose} />
    </QueryClientProvider>,
  );
}

/**
 * Types in the search.
 *
 * @param text - What.
 */
function type(text: string): void {
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
}

/** Searches for jellyfin and opens it. */
async function openJellyfin(): Promise<void> {
  type('jellyfin');
  fireEvent.click(await screen.findByRole('button', { name: /^jellyfin\/jellyfin/u }));
}

beforeEach(() => {
  onClose.mockReset();
  vi.mocked(installContainer).mockReset().mockResolvedValue();
  vi.mocked(fetchImageTags).mockResolvedValue({
    tags: [{ name: '10.11', updatedAt: null, bytes: null }],
  });
  vi.mocked(describeImage)
    .mockReset()
    .mockResolvedValue({
      version: null,
      description: null,
      ports: [{ container: 8096, protocol: 'tcp' }],
      env: [],
      volumes: ['/config'],
    });
  vi.mocked(searchImages).mockResolvedValue({
    results: [
      {
        repository: 'jellyfin/jellyfin',
        description: 'The Free Software Media System',
        stars: 1290,
        pulls: 612_000_000,
        isOfficial: false,
      },
    ],
    notice: null,
  });
});

describe('InstallContainerDialog', () => {
  it('fills the settings in from what the image declares, and installs it', async () => {
    renderDialog();
    await openJellyfin();

    // Named after it, as no other container is; its port and its folder as it declares them.
    expect(await screen.findByLabelText('On the machine')).toHaveProperty('value', '8096');
    expect(screen.getAllByLabelText('Name')[0]).toHaveProperty('value', 'jellyfin-2');

    fireEvent.click(screen.getByRole('button', { name: 'Install' }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(installContainer).mock.calls[0]?.[0]).toMatchObject({
      name: 'jellyfin-2',
      image: 'jellyfin/jellyfin',
      tag: 'latest',
      ports: [{ host: 8096, container: 8096, protocol: 'tcp' }],
      volumes: [{ kind: 'data', name: 'config', target: '/config', isReadOnly: false }],
    });
  });

  it('asks Docker Hub again when it did not answer, and lists what it then found', async () => {
    vi.mocked(searchImages).mockResolvedValueOnce({
      results: [],
      notice: { state: 'unreachable', reason: 'Docker Hub cannot be reached' },
    });
    renderDialog();
    type('jellyfin');

    expect(
      await screen.findByRole('heading', { name: 'Docker Hub is not answering' }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: /^jellyfin\/jellyfin/u })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Docker Hub is not answering' })).toBeNull();
  });

  it('takes an image of another registry with the tag it was written with', async () => {
    renderDialog();
    type('ghcr.io/owner/app:V2');

    fireEvent.click(await screen.findByRole('button', { name: /^ghcr\.io\/owner\/app/u }));
    await screen.findByLabelText('On the machine');
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));

    await waitFor(() => {
      expect(vi.mocked(installContainer).mock.calls[0]?.[0]).toMatchObject({
        image: 'ghcr.io/owner/app',
        tag: 'V2',
      });
    });
    expect(describeImage).toHaveBeenCalledWith('ghcr.io/owner/app', 'V2', expect.anything());
    expect(searchImages).not.toHaveBeenCalledWith('ghcr.io/owner/app', expect.anything());
  });

  it('waits for what the image declares, and keeps what was changed meanwhile', async () => {
    let answer: (value: Awaited<ReturnType<typeof describeImage>>) => void = () => undefined;

    vi.mocked(describeImage).mockImplementation(
      async () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    renderDialog();
    await openJellyfin();

    expect(await screen.findByText('Reading what the image declares…')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Install' })).toHaveProperty('disabled', true);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'films' } });
    answer({
      version: null,
      description: null,
      ports: [{ container: 8096, protocol: 'tcp' }],
      env: [],
      volumes: [],
    });

    expect(await screen.findByLabelText('On the machine')).toHaveProperty('value', '8096');
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'films');
  });

  it('says when an image could not be read, and lets the owner fill it in', async () => {
    vi.mocked(describeImage).mockRejectedValue(new Error('no answer'));
    renderDialog();
    await openJellyfin();

    expect(await screen.findByText(/could not be read/u)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add port' }));

    expect(screen.getByLabelText('On the machine')).toHaveProperty('value', '');
    expect(screen.getByRole('button', { name: 'Install' })).toHaveProperty('disabled', false);
  });

  it('sends nothing with something wrong in it, and goes to the field', async () => {
    renderDialog();
    await openJellyfin();

    const port = await screen.findByLabelText('On the machine');

    fireEvent.change(port, { target: { value: '99999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));

    expect(installContainer).not.toHaveBeenCalled();
    expect(await screen.findByText('Something to correct in the settings.')).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(port);
    });
  });

  it('starts afresh for each image: nothing of the last one stays', async () => {
    renderDialog();
    await openJellyfin();
    await screen.findByLabelText('On the machine');
    fireEvent.click(screen.getByRole('radio', { name: 'Host' }));
    fireEvent.click(screen.getByRole('button', { name: 'Results' }));
    await openJellyfin();
    await screen.findByLabelText('On the machine');

    expect(
      within(screen.getByRole('radiogroup', { name: 'Network' })).getByRole('radio', {
        name: 'Bridge',
      }),
    ).toHaveProperty('checked', true);
  });
});
