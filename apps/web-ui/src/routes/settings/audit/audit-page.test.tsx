import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUDIT_ACTIONS, type AuditEntryView } from '@nebulahome/contracts';

import { fetchAuditEntries } from '@/audit/api';
import { applyLanguage } from '@/i18n/language';
import { toMessage } from '@/lib/error-message';
import { forgetListStates } from '@/lib/use-list-state';
import { AuditPage } from '@/routes/settings/audit/audit-page';
import { AUDIT_SENTENCES } from '@/routes/settings/audit/audit-sentences';
import { auditLine, auditSentence, thingPath } from '@/routes/settings/audit/audit-text';

vi.mock('@/audit/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAuditEntries: vi.fn(),
  fetchAuditActors: vi.fn(async () =>
    Promise.resolve([{ key: 'system', name: 'system', avatarUrl: null }]),
  ),
}));

const MARTA = '00000000-0000-4000-8000-000000000001';
const ANNA = '00000000-0000-4000-8000-000000000002';

/**
 * An entry, with what a test is about changed.
 *
 * @param changes - What is changed.
 * @returns The entry.
 */
function entryOf(changes: Partial<AuditEntryView> = {}): AuditEntryView {
  return {
    id: crypto.randomUUID(),
    time: new Date(),
    actor: { type: 'user', userId: MARTA, name: 'Marta', avatarUrl: null },
    action: 'user.update',
    result: 'success',
    resource: { type: 'user', id: ANNA, name: 'Anna', exists: true },
    changes: [{ field: 'role', from: 'Resident', to: 'Admin' }],
    details: {},
    ipAddress: '192.168.1.24',
    isLocal: true,
    userAgent: null,
    traceId: null,
    ...changes,
  };
}

/**
 * What a sentence says, without its markup.
 *
 * @param entry - The entry.
 * @returns The words.
 */
function said(entry: AuditEntryView): string {
  const { container, unmount } = render(<p>{auditSentence(entry)}</p>);
  const words = container.textContent;

  unmount();

  return words;
}

/**
 * Draws the page with what the API answers.
 *
 * @param items - The entries it answers with.
 * @param address - Where the page is opened.
 */
function show(items: readonly AuditEntryView[], address = '/'): void {
  vi.mocked(fetchAuditEntries).mockResolvedValue({ items: [...items] });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[address]}>
        <AuditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  forgetListStates();
});

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  await applyLanguage('en');
});

describe('what an entry says', () => {
  it('has a sentence for every action, naming who did it', () => {
    for (const action of AUDIT_ACTIONS) {
      if (!action.startsWith('sso.')) {
        expect(AUDIT_SENTENCES, action).toHaveProperty([action]);
      }

      expect(said(entryOf({ action, changes: [] })), action).not.toMatch(/\{\{|[\uE000\uE001]/u);
    }
  });

  it('says it in Italian, with a name that has an apostrophe as it is', async () => {
    await applyLanguage('it');

    const actor = { type: 'user' as const, userId: MARTA, name: "Marta D'Angelo", avatarUrl: null };

    expect(said(entryOf({ actor }))).toBe("Marta D'Angelo ha cambiato il ruolo di Anna");
  });

  it('tells apart what went through and what did not', () => {
    const restore = { action: 'backup.restore', changes: [], resource: entryOf().resource };

    expect(said(entryOf(restore))).toBe('Marta restored a backup');
    expect(said(entryOf({ ...restore, result: 'denied' }))).toBe('Marta tried to restore a backup');
  });

  it('knows a lock from the rest, and what Nebula did on its own', () => {
    const door = { type: 'entity', id: 'lock.front', name: 'Front door', exists: true };
    const lock = { action: 'entity.command', resource: door, changes: [] };

    expect(said(entryOf({ ...lock, details: { capability: 'lock', command: 'unlock' } }))).toBe(
      'Marta unlocked Front door',
    );
    expect(said(entryOf({ ...lock, details: { capability: 'lock', command: 'open' } }))).toBe(
      'Marta unlocked Front door',
    );
    expect(said(entryOf({ ...lock, details: { capability: 'lock', command: 'lock' } }))).toBe(
      'Marta locked Front door',
    );

    const update = entryOf({
      actor: { type: 'system', userId: null, name: 'system', avatarUrl: null },
      action: 'package.update',
      resource: { type: 'package', id: 'music', name: 'Music', exists: true },
      changes: [{ field: 'version', from: '1.3.0', to: '1.4.0' }],
      details: { isAutomatic: true },
    });

    expect(said(update)).toBe('Nebula updated the package Music');
    expect(auditLine(update)).toBe('1.3.0 → 1.4.0, on its own');
    expect(
      auditLine(
        entryOf({
          action: 'settings.update',
          changes: [{ field: 'history.logs.retention_days', from: '7', to: '14' }],
        }),
      ),
    ).toBe('Logs: 7 → 14');
  });

  it('shows an action it does not know, and never the id of what is gone', () => {
    const gone = { type: 'device', id: ANNA, name: null, exists: false };

    expect(said(entryOf({ action: 'future.thing' }))).toBe('Marta · future.thing');
    expect(said(entryOf({ action: 'device.delete', resource: gone }))).toBe(
      'Marta removed the device something that is gone',
    );
    expect(thingPath(entryOf({ resource: gone }))).toBeNull();
  });
});

describe('the page', () => {
  it('opens an entry on what changed, and closes it again', async () => {
    show([entryOf()]);

    const row = await screen.findByRole('button', { name: /Marta changed the role of Anna/u });

    expect(screen.getByText('Today')).toBeDefined();
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('user.update')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open Anna' }).getAttribute('href')).toBe(
      `/settings/people/users/${ANNA}`,
    );
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('false');
  });

  it('asks for what the address says, and forgets it with Show everything', async () => {
    show([], `/?view=refused&period=7d&who=system,nonsense&q=lock`);

    await screen.findByText('No entry with these filters.');
    expect(vi.mocked(fetchAuditEntries).mock.calls[0]?.[0]).toEqual({
      view: 'refused',
      period: '7d',
      actors: ['system'],
      q: 'lock',
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Show everything' })[0]!);
    await waitFor(() => {
      expect(vi.mocked(fetchAuditEntries).mock.lastCall?.[0]).toEqual({
        view: 'all',
        period: '30d',
        actors: [],
        q: '',
      });
    });
  });

  it('narrows to somebody from the menu', async () => {
    show([entryOf()]);
    await screen.findByRole('button', { name: /Marta/u });
    fireEvent.click(screen.getByRole('combobox', { name: 'Who' }));
    fireEvent.click(await screen.findByRole('option', { name: /Nebula/u }));
    await waitFor(() => {
      expect(vi.mocked(fetchAuditEntries).mock.lastCall?.[0].actors).toEqual(['system']);
    });
  });

  it('says why when it cannot be read', async () => {
    show([]);
    cleanup();
    vi.mocked(fetchAuditEntries).mockRejectedValue(new Error('The server did not answer'));
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <AuditPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText(toMessage(new Error('The server did not answer'))),
    ).toBeDefined();
  });
});
