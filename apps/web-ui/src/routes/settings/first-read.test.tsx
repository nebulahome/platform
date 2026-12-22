/**
 * What the settings pages say before they know, and when one of their reads is refused
 * (RULES.md 15.8). Each holds back, or refuses, the one answer it used to do without.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  RoleView,
  SsoActivityResponse,
  SsoApprovalsPage,
  UserView,
} from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { BACKUP_QUERY_KEYS } from '@/backup/api';
import { FIREWALL_QUERY_KEYS } from '@/firewall/api';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { BackupSettings } from '@/routes/settings/backup-settings';
import { FirewallSettings } from '@/routes/settings/firewall-settings';
import { LogsPage } from '@/routes/settings/logs/logs-page';
import { ApprovalsQueuePage } from '@/routes/settings/people/approvals-queue';
import { PersonDetailPage } from '@/routes/settings/people/person-detail-page';
import { RolesPanel } from '@/routes/settings/roles-panel';
import { SoftwareSettings } from '@/routes/settings/software-settings';
import { SsoActivityPage } from '@/routes/settings/sso/sso-activity-page';
import { TurnOffSsoModal } from '@/routes/settings/sso/turn-off-modal';
import { WebhookCalls, WebhooksSettings } from '@/routes/settings/webhooks-settings';
import { SETTINGS_QUERY_KEYS } from '@/settings/api';
import { UPDATES_QUERY_KEY } from '@/settings/updates-api';
import { SAMPLE_LOCATIONS, SAMPLE_OWNER, SAMPLE_STATUS } from '@/testing/backup-samples';
import {
  SAMPLE_FIREWALL_SETTINGS,
  SAMPLE_GEOIP,
  SAMPLE_OVERVIEW,
  SAMPLE_RULES,
  SAMPLE_TRUSTED,
} from '@/testing/firewall-samples';
import { renderHeld } from '@/testing/held-house';
import { SAMPLE_UPDATES } from '@/testing/software-samples';

const REFUSED = 'You are not allowed to do that';
const NOW = new Date('2026-12-20T12:00:00Z');

const MEMBER: RoleView = {
  id: '00000000-0000-4000-8000-000000000102',
  key: 'member',
  name: 'Member',
  description: 'Everyday control.',
  icon: null,
  isBuiltin: true,
  sortOrder: 2,
  permissions: [],
  userCount: 1,
};

const MARCO: UserView = {
  id: '00000000-0000-4000-8000-000000000201',
  username: 'marco',
  email: null,
  displayName: 'Marco Rossi',
  role: 'member',
  locale: 'en',
  timezone: 'UTC',
  isActive: true,
  isTwoFactorEnabled: false,
  mustChangePassword: false,
  avatarUrl: null,
  lastLoginAt: NOW,
  lockedUntil: null,
  createdAt: NOW,
};

const NOBODY_WAITS: SsoApprovalsPage = {
  items: [],
  counts: { total: 0, ready: 0, conflicts: 0 },
  groups: [],
};

const ONE_WAITS: SsoApprovalsPage = {
  items: [
    {
      id: '00000000-0000-4000-8000-000000000401',
      providerId: '00000000-0000-4000-8000-000000000301',
      userId: null,
      externalId: 'ext-1',
      externalUsername: 'sara.v',
      email: null,
      emailVerified: false,
      displayName: 'Sara Verdi',
      groups: [],
      status: 'pending',
      suggestedUsername: 'sara',
      assignedRole: null,
      conflictUser: null,
      profileFromDirectory: true,
      lastVerifiedAt: NOW,
      lastSeenAt: NOW,
      createdAt: NOW,
    },
  ],
  counts: { total: 1, ready: 1, conflicts: 0 },
  groups: [],
};

const QUIET_WEEK: SsoActivityResponse = {
  buckets: [],
  signIns: [],
  uptimePercent24h: null,
  unreachableSince: null,
  items: [],
};

const FIREWALL = {
  '/firewall/status': SAMPLE_OVERVIEW,
  '/firewall/settings': SAMPLE_FIREWALL_SETTINGS,
  '/firewall/rules': { items: SAMPLE_RULES },
  '/firewall/trusted': { items: SAMPLE_TRUSTED },
  '/firewall/geoip': SAMPLE_GEOIP,
  '/firewall/proxies/suggestion': { suggestion: null },
};

afterEach(() => {
  vi.unstubAllGlobals();
  useSession.setState({ user: undefined });
});

/**
 * Waits until something has been read.
 *
 * @param cache - The page's cache.
 * @param key - What.
 */
async function read(
  cache: ReturnType<typeof renderHeld>['cache'],
  key: readonly unknown[],
): Promise<void> {
  await waitFor(() => {
    expect(cache.getQueryData(key)).toBeDefined();
  });
}

/** Checks that the page waits, and once. */
function expectOneMark(): void {
  expect(screen.getAllByText('Loading…')).toHaveLength(1);
}

describe('the approvals', () => {
  it('are not all clear before they are read', async () => {
    const holds = ['/sso/approvals'];
    const { cache } = renderHeld(<ApprovalsQueuePage />, { holds, gives: { '/sso': {} } });

    await waitFor(() => {
      expect(cache.isFetching()).toBe(1);
    });
    expectOneMark();
    expect(screen.queryByText('All clear')).toBeNull();
  });

  it('are all clear once nobody is found waiting', async () => {
    renderHeld(<ApprovalsQueuePage />, { gives: { '/sso/approvals': NOBODY_WAITS } });

    expect(await screen.findByText('All clear')).toBeTruthy();
  });

  it('keep the field somebody types in', async () => {
    const holds: string[] = [];

    renderHeld(<ApprovalsQueuePage />, { holds, gives: { '/sso/approvals': ONE_WAITS } });

    const field = await screen.findByLabelText<HTMLInputElement>('Search requests');

    holds.push('/sso/approvals');
    fireEvent.change(field, { target: { value: 'sar' } });
    await waitFor(() => {
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(([url]) => typeof url === 'string' && url.includes('q=sar')),
      ).toBe(true);
    });
    expect(screen.getByLabelText<HTMLInputElement>('Search requests')).toBe(field);
    expect(screen.getByText('Sara Verdi')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });
});

describe('the SSO activity', () => {
  it('does not say that nobody signed in before it knows', async () => {
    const { cache } = renderHeld(<SsoActivityPage />, { holds: ['/sso/activity'] });

    await waitFor(() => {
      expect(cache.isFetching()).toBe(1);
    });
    expectOneMark();
    expect(screen.queryByText(/No one signed in/u)).toBeNull();
    expect(screen.queryByText(/is waiting for the first answers/u)).toBeNull();
  });

  it('keeps its week while the log is narrowed', async () => {
    const holds: string[] = [];

    renderHeld(<SsoActivityPage />, { holds, gives: { '/sso/activity': QUIET_WEEK } });
    expect(await screen.findByText(/No one signed in/u)).toBeTruthy();

    holds.push('/sso/activity');
    fireEvent.click(screen.getByRole('radio', { name: 'Problems' }));
    expect(screen.getByText(/No one signed in/u)).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('says why it could not be read, and nothing about the week', async () => {
    renderHeld(<SsoActivityPage />, { refuses: ['/sso/activity'] });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText(/No one signed in/u)).toBeNull();
    expect(screen.getByRole('radio', { name: 'Problems' })).toBeTruthy();
  });
});

describe('turning SSO off', () => {
  it('cannot be pressed when who it converts could not be read', async () => {
    renderHeld(<TurnOffSsoModal isOpen providerLabel="Casa SSO" onClose={vi.fn()} />, {
      refuses: ['/sso/turn-off/preview'],
    });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Turn off SSO' }).disabled).toBe(
      true,
    );
    expect(screen.queryByText(/0 of 0/u)).toBeNull();
  });
});

describe('the software', () => {
  it('has no switch to press before its settings are read', async () => {
    const { cache } = renderHeld(<SoftwareSettings />, {
      holds: ['/settings'],
      gives: { '/system/updates': SAMPLE_UPDATES },
    });

    await read(cache, UPDATES_QUERY_KEY);
    expectOneMark();
    expect(screen.queryByRole('switch', { hidden: true })).toBeNull();
  });

  it('draws the updates without its settings, and says why they are not there', async () => {
    renderHeld(<SoftwareSettings />, {
      refuses: ['/settings'],
      gives: { '/system/updates': SAMPLE_UPDATES },
    });

    expect(await screen.findByText('Zigbee2MQTT')).toBeTruthy();
    expect(screen.queryByRole('switch', { hidden: true })).toBeNull();
    expect(screen.getAllByText(REFUSED).length).toBeGreaterThan(0);
    expect(screen.queryByText('Loading…')).toBeNull();
  });
});

describe('the webhooks', () => {
  it('wait for their settings, and count no calls', async () => {
    const { cache } = renderHeld(<WebhooksSettings />, { holds: ['/settings'] });

    await read(cache, LIBRARY_QUERY_KEYS.webhooks);
    expectOneMark();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText(/0 in the last 24 h/u)).toBeNull();
  });

  it('keep their settings when the list is refused, and count no calls', async () => {
    renderHeld(<WebhooksSettings />, { refuses: ['/webhooks'] });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'From the internet' })).toBeTruthy();
    expect(screen.queryByText(/No automation starts from a webhook/u)).toBeNull();
    expect(screen.queryByText(/0 in the last 24 h/u)).toBeNull();
  });

  it('have calls that say why they could not be read', async () => {
    renderHeld(<WebhookCalls />, { refuses: ['/webhooks/calls'] });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText('No calls in this time.')).toBeNull();
    expect(screen.queryByText('Loading…')).toBeNull();
  });
});

describe('the firewall settings', () => {
  it('wait once, for all of it', async () => {
    const { cache } = renderHeld(<FirewallSettings />, {
      holds: ['/firewall/rules'],
      gives: FIREWALL,
    });

    await read(cache, FIREWALL_QUERY_KEYS.trusted);
    await read(cache, FIREWALL_QUERY_KEYS.settings);
    expectOneMark();
    expect(screen.queryByText(/No rule yet/u)).toBeNull();
    expect(screen.queryByText('Trusted sessions')).toBeNull();
  });

  it('say in its own section what was refused, and ask for it once', async () => {
    renderHeld(<FirewallSettings />, { refuses: ['/firewall/trusted'], gives: FIREWALL });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.getByText('Trusted sessions')).toBeTruthy();
    expect(screen.queryByText('No session or token is open')).toBeNull();
    expect(screen.getByText('Automatic blocking')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(
      vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => typeof url === 'string' && url.includes('/firewall/trusted')),
    ).toHaveLength(1);
  });

  it('do not count rules that could not be read', async () => {
    renderHeld(<FirewallSettings />, { refuses: ['/firewall/rules'], gives: FIREWALL });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText('0 rules')).toBeNull();
    expect(screen.queryByText(/No rule yet/u)).toBeNull();
  });
});

describe('the roles', () => {
  it('are not said to be nobody’s before the people are read', async () => {
    const { cache } = renderHeld(<RolesPanel />, {
      holds: ['/users'],
      gives: { '/roles': { items: [MEMBER] } },
    });

    await read(cache, SETTINGS_QUERY_KEYS.roles);
    expectOneMark();
    expect(screen.queryByText('Nobody')).toBeNull();
  });

  it('draw without the people, and say why they are missing', async () => {
    renderHeld(<RolesPanel />, { refuses: ['/users'], gives: { '/roles': { items: [MEMBER] } } });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.getByText('Member')).toBeTruthy();
    expect(screen.queryByText('Nobody')).toBeNull();
    expect(screen.queryByText('Loading…')).toBeNull();
  });
});

describe('a person', () => {
  const page = {
    at: `/people/${MARCO.id}`,
    route: '/people/:userId',
    gives: { [`/users/${MARCO.id}`]: MARCO, '/roles': { items: [MEMBER] } },
  };

  it('has no 0 devices signed in before the sessions are read', async () => {
    useSession.setState({ user: { ...SAMPLE_OWNER, id: MARCO.id, role: 'member' } });
    renderHeld(<PersonDetailPage />, { ...page, holds: ['/users/me/sessions'] });

    expect(await screen.findByText('Active sessions')).toBeTruthy();
    expect(screen.queryByText(/0 devices signed in/u)).toBeNull();
  });

  it('is not told there is nobody to merge with before the people are read', async () => {
    useSession.setState({ user: SAMPLE_OWNER });
    renderHeld(<PersonDetailPage />, { ...page, holds: ['/users'] });
    fireEvent.click(await screen.findByRole('button', { name: 'Merge account…' }));

    const dialog = within(await screen.findByRole('dialog', { name: 'Merge two accounts' }));

    expect(dialog.getByText('Loading…')).toBeTruthy();
    expect(dialog.queryByText(/No other eligible accounts/u)).toBeNull();
  });
});

describe('the backups', () => {
  const gives = { '/backup': SAMPLE_STATUS, '/backup/locations': { items: SAMPLE_LOCATIONS } };

  it('do not say that nothing has run before the runs are read', async () => {
    const { cache } = renderHeld(<BackupSettings />, { holds: ['/backup/runs'], gives });

    await read(cache, BACKUP_QUERY_KEYS.status);
    await read(cache, BACKUP_QUERY_KEYS.locations);
    expectOneMark();
    expect(screen.queryByText('Nothing has run yet.')).toBeNull();
  });

  it('are not drawn as off when their settings are refused', async () => {
    renderHeld(<BackupSettings />, { refuses: ['/settings'], gives });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText(/Automatic backups are off/u)).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Automatic backups' })).toBeNull();
    expect(screen.getByText('Nothing has run yet.')).toBeTruthy();
  });
});

describe('the logs', () => {
  it('wait once for the graph and the lines', async () => {
    const { cache } = renderHeld(<LogsPage />, {
      holds: ['/logs', '/logs/summary'],
      at: '/logs?view=lines',
    });

    await waitFor(() => {
      expect(cache.isFetching()).toBe(2);
    });
    expectOneMark();
    expect(screen.queryByText('No line with these filters.')).toBeNull();
  });
});
