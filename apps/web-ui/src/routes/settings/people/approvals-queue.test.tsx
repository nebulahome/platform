/**
 * Component tests for `approvals-queue.tsx` and `approval-review-modal.tsx`:
 * - Single aligned `Resolve...` / `Review...` buttons per row
 * - Select all ready strictly excludes conflict rows from bulk approve
 * - Bulk approve invokes `bulkSsoApprovals` with ready ids only
 * - `1 / N` modal cycling across loaded requests
 * - Ready approval skips password prompt (D5); conflict link triggers password prompt when grace
 *   is expired (D5)
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SsoApprovalsPage, SsoIdentityView, UserView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  approveSsoIdentity,
  bulkSsoApprovals,
  declineSsoIdentity,
  fetchSsoApprovals,
  fetchSsoOverview,
} from '@/settings/api';

import { ApprovalsQueuePage } from './approvals-queue';

vi.mock('@/settings/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchSsoApprovals: vi.fn(),
  fetchSsoOverview: vi.fn(),
  approveSsoIdentity: vi.fn(),
  declineSsoIdentity: vi.fn(),
  bulkSsoApprovals: vi.fn(),
}));

const NOW = new Date('2026-12-20T12:00:00Z');
const PROVIDER_ID = '00000000-0000-4000-8000-000000000301';
const READY_ONE_ID = '00000000-0000-4000-8000-000000000401';
const READY_TWO_ID = '00000000-0000-4000-8000-000000000402';
const CONFLICT_ID = '00000000-0000-4000-8000-000000000403';
const LOCAL_USER_ID = '00000000-0000-4000-8000-000000000201';

const READY_ONE: SsoIdentityView = {
  id: READY_ONE_ID,
  providerId: PROVIDER_ID,
  userId: null,
  externalId: 'ext-ready-1',
  externalUsername: 'sara.v',
  email: 'sara@casa.lan',
  emailVerified: true,
  displayName: 'Sara Verdi',
  groups: ['family'],
  status: 'pending',
  suggestedUsername: 'sara',
  assignedRole: {
    id: '00000000-0000-4000-8000-000000000102',
    key: 'member',
    name: 'Member',
  },
  conflictUser: null,
  profileFromDirectory: true,
  lastVerifiedAt: NOW,
  lastSeenAt: NOW,
  createdAt: NOW,
};

const READY_TWO: SsoIdentityView = {
  ...READY_ONE,
  id: READY_TWO_ID,
  externalId: 'ext-ready-2',
  externalUsername: 'paolo.b',
  email: 'paolo@casa.lan',
  displayName: 'Paolo Bianchi',
  suggestedUsername: 'paolo',
};

const CONFLICT_ITEM: SsoIdentityView = {
  ...READY_ONE,
  id: CONFLICT_ID,
  externalId: 'ext-conflict',
  externalUsername: 'giulia.sso',
  email: 'giulia@casa.lan',
  displayName: 'Giulia Rossi',
  status: 'conflict',
  suggestedUsername: 'giulia.sso',
  conflictUser: {
    id: LOCAL_USER_ID,
    username: 'giulia',
    displayName: 'Giulia Rossi',
    email: 'giulia@casa.lan',
    role: 'member',
    matchedBy: 'email',
  },
};

const SAMPLE_PAGE: SsoApprovalsPage = {
  items: [READY_ONE, CONFLICT_ITEM, READY_TWO],
  counts: { total: 3, ready: 2, conflicts: 1 },
  groups: ['family', 'guests'],
};

const APPROVED_USER: UserView = {
  id: LOCAL_USER_ID,
  username: 'sara',
  email: 'sara@casa.lan',
  displayName: 'Sara Verdi',
  role: 'member',
  locale: 'en',
  timezone: 'UTC',
  isActive: true,
  isTwoFactorEnabled: false,
  mustChangePassword: false,
  avatarUrl: null,
  lastLoginAt: null,
  lockedUntil: null,
  createdAt: NOW,
};

/**
 * Signs in as the owner with configurable re-auth grace.
 *
 * @param reauthValidUntil - Grace deadline or null.
 */
function signInOwner(reauthValidUntil: Date | null = null): void {
  useSession.setState({
    status: 'signed-in',
    refreshUser: vi.fn().mockResolvedValue(undefined),
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'owner',
      displayName: 'Owner',
      role: 'owner',
      permissions: [],
      avatarUrl: null,
      locale: 'en',
      houseLocale: 'en',
      timezone: 'UTC',
      isTwoFactorEnabled: true,
      mustChangePassword: false,
      reauthValidUntil,
    },
  });
}

/**
 * Renders `ApprovalsQueuePage` with mocked API responses.
 *
 * @param page - Approvals page fixture.
 */
function renderQueue(page: SsoApprovalsPage = SAMPLE_PAGE): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  vi.mocked(fetchSsoApprovals).mockResolvedValue(page);
  vi.mocked(fetchSsoOverview).mockResolvedValue({
    provider: {
      id: PROVIDER_ID,
      kind: 'oidc',
      realm: 'https://sso.casa.lan',
      label: 'Casa SSO',
      isEnabled: true,
      publicUrl: 'https://nebula.casa.lan',
      defaultAccessPolicy: 'blocked',
      allowLocalCredentials: false,
      config: {
        kind: 'oidc',
        issuer: 'https://sso.casa.lan',
        clientId: 'nebula-home',
        clientSecret: { $sealed: true },
        scopes: ['openid', 'profile', 'email', 'offline_access'],
        groupsClaim: 'groups',
        usernameClaim: 'preferred_username',
        emailClaim: 'email',
        displayNameClaim: 'name',
        customCaPem: null,
        customCaInfo: null,
        allowInsecureHttp: false,
        isGoogleProvider: false,
        pkceMethod: 'S256',
      },
      health: {
        status: 'up',
        isReachable: true,
        unreachableSince: null,
        uptimePercent24h: 100,
        lastLatencyMs: 25,
        lastError: null,
        buckets: [],
      },
      unreachableSince: null,
      counts: { linked: 2, pending: 2, conflicts: 1, declined: 0, relink: 0 },
      lastSyncAt: NOW,
      lastSyncResult: null,
      updatedAt: NOW,
    },
    counts: { linked: 2, pending: 2, conflicts: 1, declined: 0, relink: 0 },
  });

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ApprovalsQueuePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ApprovalsQueuePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signInOwner(null);
  });

  it('renders single aligned Resolve and Review buttons and excludes conflicts from bulk approve', async () => {
    vi.mocked(bulkSsoApprovals).mockResolvedValue({
      action: 'approve',
      processedIds: [READY_ONE_ID, READY_TWO_ID],
      skipped: [],
    });
    renderQueue();

    expect(await screen.findByRole('button', { name: 'Resolve…' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Review…' })).toHaveLength(2);
    expect(screen.getByText('Same email as @giulia')).toBeTruthy();
    expect(
      screen.getByText('Conflicts are excluded from bulk approve and resolved individually.'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Select all ready (2)' }));
    const bulkBar = screen.getByText('2 selected').closest('div');

    expect(bulkBar?.className).toContain('bg-primary/10');
    fireEvent.click(screen.getByRole('button', { name: 'Approve 2' }));

    await waitFor(() => {
      expect(bulkSsoApprovals).toHaveBeenCalledWith({
        action: 'approve',
        identityIds: [READY_ONE_ID, READY_TWO_ID],
      });
    });
  });

  it('cycles 1 / N in the review modal and approves ready user without password prompt', async () => {
    vi.mocked(approveSsoIdentity).mockResolvedValue(APPROVED_USER);
    renderQueue();

    fireEvent.click(await screen.findByRole('button', { name: 'Resolve…' }));
    expect(await screen.findByText('1 / 3')).toBeTruthy();
    expect(screen.getByText('Resolve email match')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Next request' }));
    expect(await screen.findByText('2 / 3')).toBeTruthy();
    expect(screen.getByText('Approve sign-in request')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Approve and create' }));

    await waitFor(() => {
      expect(approveSsoIdentity).toHaveBeenCalledWith(READY_ONE_ID, { username: 'sara' });
    });
    expect(screen.queryByRole('dialog', { name: 'Confirm it is you' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Link existing account' })).toBeNull();
  });

  it('requires owner password confirmation when linking a conflicting identity to local account', async () => {
    vi.mocked(approveSsoIdentity).mockResolvedValue({ ...APPROVED_USER, username: 'giulia' });
    renderQueue();

    fireEvent.click(await screen.findByRole('button', { name: 'Resolve…' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Link accounts' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Link existing account' });
    const pwInput = within(confirmDialog).getByLabelText('Owner password');

    fireEvent.change(pwInput, { target: { value: 'owner-secret-password' } });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Confirm and link' }));

    await waitFor(() => {
      expect(approveSsoIdentity).toHaveBeenCalledWith(CONFLICT_ID, {
        conflictResolution: 'link',
        linkUserId: LOCAL_USER_ID,
        confirmPassword: 'owner-secret-password',
      });
    });
  });

  it('resolves a conflict by creating a separate account without password prompt', async () => {
    vi.mocked(approveSsoIdentity).mockResolvedValue({ ...APPROVED_USER, username: 'giulia.sso' });
    renderQueue();

    fireEvent.click(await screen.findByRole('button', { name: 'Resolve…' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Create as new separate account/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(approveSsoIdentity).toHaveBeenCalledWith(CONFLICT_ID, {
        username: 'giulia.sso',
        conflictResolution: 'create_new',
      });
    });
    expect(screen.queryByRole('dialog', { name: 'Link existing account' })).toBeNull();
  });

  it('declines directly without prompting for owner password', async () => {
    vi.mocked(declineSsoIdentity).mockResolvedValue(undefined);
    renderQueue();

    const reviewButtons = await screen.findAllByRole('button', { name: 'Review…' });
    const firstReview = reviewButtons[0];

    if (firstReview === undefined) {
      throw new Error('Missing Review button');
    }

    fireEvent.click(firstReview);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));

    await waitFor(() => {
      expect(declineSsoIdentity).toHaveBeenCalledWith(READY_ONE_ID);
    });
  });
});
