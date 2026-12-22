/**
 * Installing integrations from the Community Hub: the results, an integration's own page with
 * what installing it does, the owner's word asked for code nobody reviewed, the install itself,
 * an update to the newer release, and an installed integration opened rather than offered again.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { IntegrationListing } from '@nebulahome/contracts';

import { ApiError } from '@/lib/api-error';
import {
  fetchIntegrationDetail,
  installIntegration,
  searchIntegrationCatalogue,
} from '@/library/integration-catalogue-api';

import { InstallIntegrationsDialog } from './install-integrations-dialog';

vi.mock('@/library/integration-catalogue-api', () => ({
  searchIntegrationCatalogue: vi.fn(),
  fetchIntegrationDetail: vi.fn(),
  installIntegration: vi.fn(),
  removeIntegration: vi.fn(),
  INTEGRATION_CATALOGUE_KEYS: {
    all: ['integrations', 'catalogue'],
    search: (q: string) => ['integrations', 'catalogue', 'search', q],
    detail: (id: string) => ['integrations', 'catalogue', 'detail', id],
  },
}));

vi.mock('@/library/api', () => ({
  LIBRARY_QUERY_KEYS: {
    vendors: ['library', 'vendors'],
    devices: ['library', 'devices'],
    entities: ['library', 'entities'],
  },
}));

/**
 * An integration as a search lists it, with what a test does not care about filled in.
 *
 * @param fields - What differs.
 * @returns The listing.
 */
function aListing(fields: Partial<IntegrationListing>): IntegrationListing {
  return {
    id: 'hue',
    name: 'Philips Hue',
    description: 'Lights, switches and motion sensors through the Hue bridge, all local.',
    repository: 'nebulahome/integration-hue',
    color: '#3b9dff',
    logo: null,
    isOfficial: true,
    downloads: 41_800,
    stars: 120,
    internetRequired: false,
    origin: 'hub',
    latest: {
      version: '3.1.0',
      sdk: '^1.0.0',
      requires: { packages: {}, services: [] },
      bundleKind: 'declarative',
      publishedAt: new Date('2026-09-24T08:00:00.000Z'),
      changelogUrl: null,
      source: 'index',
    },
    newestVersion: '3.1.0',
    installedVersion: null,
    isBuiltIn: false,
    hasUpdate: false,
    hasNewBuild: false,
    unavailableReason: null,
    ...fields,
  };
}

const onInstalled = vi.fn();
const onOpen = vi.fn();

/** Draws the dialog, open. */
function renderDialog(): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InstallIntegrationsDialog
        isOpen
        onClose={vi.fn()}
        onInstalled={onInstalled}
        onOpen={onOpen}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(searchIntegrationCatalogue).mockReset();
  vi.mocked(installIntegration).mockReset();
  onInstalled.mockReset();
  onOpen.mockReset();
  vi.mocked(fetchIntegrationDetail).mockResolvedValue({
    kind: 'integration',
    id: 'hue',
    owner: 'nebulahome',
    homepageUrl: null,
    models: ['Hue Bridge v2', 'Lightstrips'],
    internetRequired: false,
    version: '3.1.0',
    publishedAt: new Date('2026-09-24T08:00:00.000Z'),
    transports: ['http'],
    bundleKind: 'declarative',
  });
  vi.mocked(searchIntegrationCatalogue).mockResolvedValue({
    items: [
      aListing({}),
      aListing({
        id: 'tuya',
        name: 'Tuya Lights',
        description: 'Bulbs and strips sold under many brands, through the Tuya cloud.',
        repository: 'tuya-local/integration-tuya',
        isOfficial: false,
        internetRequired: true,
        latest: {
          version: '0.9.0',
          sdk: '^1.0.0',
          requires: { packages: {}, services: [] },
          bundleKind: 'code',
          publishedAt: new Date('2026-09-01T08:00:00.000Z'),
          changelogUrl: null,
          source: 'index',
        },
      }),
      aListing({ id: 'govee', name: 'Govee', installedVersion: '1.0.0' }),
      aListing({ id: 'nanoleaf', name: 'Nanoleaf', installedVersion: '1.0.0', hasUpdate: true }),
    ],
    nextCursor: null,
    hubNotice: null,
  });
});

describe('InstallIntegrationsDialog', () => {
  it('lists the Hub’s integrations with who publishes them and what they need', async () => {
    renderDialog();

    expect(await screen.findByText('Philips Hue')).toBeTruthy();
    expect(screen.getByText('by tuya-local')).toBeTruthy();
    expect(screen.getByText('Needs the internet')).toBeTruthy();
    // What there is to install, and apart from it what the house has already.
    const fresh = within(screen.getByRole('region', { name: 'To install' }));
    const owned = within(screen.getByRole('region', { name: 'Already in the house' }));

    expect(fresh.getAllByRole('button')).toHaveLength(2);
    expect(owned.getAllByRole('button')).toHaveLength(2);
    expect(owned.getAllByRole('img', { name: 'Installed' })).toHaveLength(1);
    expect(owned.getByText('Update out')).toBeTruthy();
  });

  it('opens an integration’s page, says what installing it does, and installs it', async () => {
    vi.mocked(installIntegration).mockResolvedValue({
      vendorId: 'hue',
      action: 'installed',
      install: {
        build: '3.1.0-0a1b2c3d',
        version: '3.1.0',
        source: 'index',
        artifactSha256: 'a'.repeat(64),
        installedAt: '2026-10-07T08:00:00.000Z',
        installedBy: null,
      },
      warnings: [],
    });
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /^Philips Hue/u }));

    expect(await screen.findByText('Talks to its devices over HTTP')).toBeTruthy();
    expect(screen.getByText('Hue Bridge v2')).toBeTruthy();
    expect(screen.getByText('by nebulahome')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Install Philips Hue' }));

    await vi.waitFor(() => {
      expect(onInstalled).toHaveBeenCalledWith(expect.objectContaining({ vendorId: 'hue' }));
    });
    expect(installIntegration).toHaveBeenCalledWith('hue', undefined, false);
  });

  it('opens with the search ready to be typed in', async () => {
    renderDialog();

    expect((await screen.findByRole('searchbox')).hasAttribute('autofocus')).toBe(true);
  });

  it('finds what a model is called among many, and shows the rest when asked', async () => {
    vi.mocked(fetchIntegrationDetail).mockResolvedValue({
      kind: 'integration',
      id: 'hue',
      owner: 'nebulahome',
      homepageUrl: null,
      models: Array.from({ length: 131 }, (unused, index) => `Bulb ${String(index + 1)}`),
      internetRequired: false,
      version: '3.1.0',
      publishedAt: null,
      transports: [],
      bundleKind: 'declarative',
    });
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /^Philips Hue/u }));

    expect(await screen.findByRole('region', { name: 'Works with 131 models' })).toBeTruthy();
    // In the order a person counts: 10 after 9, and nothing past the first ten.
    expect(screen.getAllByTitle(/^Bulb/u).map((each) => each.title)).toEqual(
      Array.from({ length: 10 }, (unused, index) => `Bulb ${String(index + 1)}`),
    );

    fireEvent.click(screen.getByRole('button', { name: 'All 131 models' }));

    expect(screen.getAllByTitle(/^Bulb/u)).toHaveLength(131);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Find your model' }), {
      target: { value: '13' },
    });

    expect(screen.getAllByTitle(/^Bulb/u)).toHaveLength(4);
    expect(screen.getByText('4 of 131')).toBeTruthy();
  });

  it('asks once about code nobody reviewed, when the API says so, with nothing to tick', async () => {
    vi.mocked(installIntegration).mockRejectedValue(
      new ApiError({
        code: 'CONFLICT',
        status: 409,
        message: 'Trust the publisher',
        details: { reason: 'trust-required', reasons: ['code'], version: '0.9.0' },
      }),
    );
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /^Tuya Lights/u }));

    expect(await screen.findByText('Contains code')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Install Tuya Lights' }));

    // The same dialog asks it, and Back leaves things as they were.
    const question = await screen.findByRole('dialog', { name: 'Install Tuya Lights?' });

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(within(question).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(question).getByRole('button', { name: 'Back' }));

    expect(await screen.findByRole('button', { name: 'Install Tuya Lights' })).toBeTruthy();
    expect(installIntegration).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Install Tuya Lights' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Install anyway' }));

    await vi.waitFor(() => {
      expect(installIntegration).toHaveBeenLastCalledWith('tuya', undefined, true);
    });
  });

  it('goes back one view on Escape, and finds the search as it was', async () => {
    renderDialog();

    const search = await screen.findByRole('searchbox');

    fireEvent.change(search, { target: { value: 'hue' } });
    fireEvent.click(await screen.findByRole('button', { name: /^Philips Hue/u }));
    await screen.findByText('Hue Bridge v2');
    fireEvent.keyDown(document, { key: 'Escape' });

    expect((await screen.findByRole<HTMLInputElement>('searchbox')).value).toBe('hue');
  });

  it('updates an installed integration to its newer release', async () => {
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /^Nanoleaf/u }));
    fireEvent.click(await screen.findByRole('button', { name: 'Update to 3.1.0' }));

    await vi.waitFor(() => {
      expect(installIntegration).toHaveBeenCalledWith('nanoleaf', '3.1.0', false);
    });
  });

  it('asks for trust when the API holds an update back for it, and sends it again once given', async () => {
    vi.mocked(installIntegration).mockRejectedValueOnce(
      new ApiError({
        code: 'CONFLICT',
        status: 409,
        message: 'Trust the publisher',
        details: { reason: 'trust-required', reasons: ['cards'], version: '3.1.0' },
      }),
    );
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /^Nanoleaf/u }));
    fireEvent.click(await screen.findByRole('button', { name: 'Update to 3.1.0' }));

    const question = await screen.findByRole('dialog', { name: 'Update Nanoleaf to 3.1.0?' });

    expect(within(question).getByText(/^This release adds cards/u)).toBeTruthy();
    fireEvent.click(within(question).getByRole('button', { name: 'Update anyway' }));

    await vi.waitFor(() => {
      expect(installIntegration).toHaveBeenLastCalledWith('nanoleaf', '3.1.0', true);
    });
    expect(installIntegration).toHaveBeenCalledTimes(2);
  });

  it('opens an integration already installed and current rather than offering it again', async () => {
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /^Govee/u }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open its page' }));

    expect(onOpen).toHaveBeenCalledWith('govee');
    expect(installIntegration).not.toHaveBeenCalled();
  });
});
