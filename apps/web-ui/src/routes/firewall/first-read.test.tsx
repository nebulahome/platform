/**
 * What the firewall's pages say before they know, and when they never will (RULES.md 15.8). Each
 * holds back, or refuses, the one answer it used to do without.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FIREWALL_QUERY_KEYS } from '@/firewall/api';
import { pageTopics } from '@/live/page-topics';
import { AddressesPage } from '@/routes/firewall/addresses-page';
import { FirewallPage } from '@/routes/firewall/firewall-page';
import { RequestsPage } from '@/routes/firewall/requests-page';
import {
  SAMPLE_ADDRESS,
  SAMPLE_ADDRESSES,
  SAMPLE_OVERVIEW,
  SAMPLE_SUMMARY,
} from '@/testing/firewall-samples';
import { renderHeld } from '@/testing/held-house';

const REFUSED = 'You are not allowed to do that';
const NOTHING_LATELY = 'Nothing in the last 5 minutes.';

const ADDRESS = `/firewall/addresses/${SAMPLE_ADDRESS.remote}`;
const GIVES = {
  '/firewall/status': SAMPLE_OVERVIEW,
  '/firewall/summary': SAMPLE_SUMMARY,
  '/firewall/addresses': SAMPLE_ADDRESSES,
  [ADDRESS]: SAMPLE_ADDRESS,
};

/** Where an address's requests are, and the route they are read by. */
const REQUESTS = { at: `${ADDRESS}/requests`, route: '/firewall/addresses/:ip/requests' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the firewall', () => {
  it('has its header and one mark until its state is read', async () => {
    const { cache } = renderHeld(<FirewallPage />, { holds: ['/firewall/status'], gives: GIVES });

    await waitFor(() => {
      expect(cache.getQueryData([...FIREWALL_QUERY_KEYS.summary, 'period=24h'])).toBeDefined();
    });
    expect(screen.getByRole('heading', { name: 'Firewall' })).toBeTruthy();
    expect(screen.getAllByText('Loading…')).toHaveLength(1);
    expect(screen.queryByText(NOTHING_LATELY)).toBeNull();
  });

  it('says why when its state is refused', async () => {
    renderHeld(<FirewallPage />, { refuses: ['/firewall/status'], gives: GIVES });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Firewall' })).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('goes on telling what happens now when the summary could not be read', async () => {
    renderHeld(<FirewallPage />, { refuses: ['/firewall/summary'], gives: GIVES });

    expect(await screen.findByText(REFUSED)).toBeTruthy();

    const pause = screen.getByRole('button', { name: 'Pause' });

    // The next summary has none before it to stand in, and still takes nothing else away.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Promise<Response>(() => undefined)),
    );
    fireEvent.click(screen.getByRole('radio', { name: '7 days' }));

    await waitFor(() => {
      expect(screen.queryByText(REFUSED)).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Pause' })).toBe(pause);
  });

  it('says that nothing came lately only once the live channel has said so', async () => {
    const follow = vi.spyOn(pageTopics, 'follow');

    renderHeld(<FirewallPage />, { gives: GIVES });
    expect(await screen.findByText('Activity')).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText(NOTHING_LATELY)).toBeNull();

    for (const [, tell] of follow.mock.calls) {
      tell({
        type: 'firewall_live',
        live: { at: new Date(), isFull: true, rows: [], removed: [] },
      });
    }

    expect(await screen.findByText(NOTHING_LATELY)).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('keeps what it shows while the first filter is read', async () => {
    renderHeld(<FirewallPage />, { gives: GIVES });
    expect(await screen.findByText('Activity')).toBeTruthy();

    const held = vi.fn(async () => new Promise<Response>(() => undefined));

    vi.stubGlobal('fetch', held);
    fireEvent.click(screen.getAllByRole('button', { name: /Stopped/u })[0]!);

    await waitFor(() => {
      expect(held).toHaveBeenCalled();
    });
    expect(screen.getByRole('button', { name: /Clear all/u })).toBeTruthy();
    expect(screen.getByText('Activity')).toBeTruthy();
  });
});

describe('the addresses', () => {
  it('count none until they are read', () => {
    renderHeld(<AddressesPage />, {
      holds: ['/firewall/addresses'],
      gives: GIVES,
      at: '/firewall/addresses?state=ok',
    });

    expect(screen.getByRole('heading', { name: 'Addresses' })).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText(/0–0 of 0|0 of 0/u)).toBeNull();
  });

  it('say why when they are refused', async () => {
    renderHeld(<AddressesPage />, { refuses: ['/firewall/addresses'], gives: GIVES });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText(/of 0/u)).toBeNull();
  });
});

describe('the requests of an address', () => {
  it('are not none until they are read', async () => {
    const { cache } = renderHeld(<RequestsPage />, {
      ...REQUESTS,
      holds: [`${ADDRESS}/requests`],
      gives: GIVES,
    });

    await waitFor(() => {
      expect(
        cache.getQueryData([...FIREWALL_QUERY_KEYS.address, SAMPLE_ADDRESS.remote]),
      ).toBeDefined();
    });
    expect(screen.getAllByText('Loading…')).toHaveLength(1);
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('No request matches.')).toBeNull();
  });

  it('say why when they are refused, beside what is known of the address', async () => {
    renderHeld(<RequestsPage />, {
      ...REQUESTS,
      refuses: [`${ADDRESS}/requests`],
      gives: GIVES,
    });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(await screen.findByText('Every 5 minutes, the last 2 hours')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('No request matches.')).toBeNull();
  });
});
