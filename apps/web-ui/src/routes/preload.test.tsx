/**
 * Which page an address opens, and what it takes for its code to be read ahead of it.
 */
import { fireEvent, render } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { MemoryRouter, Navigate, Route } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { knowPages, preloadPlace } from '@/routes/pages';
import { RequiresPermission } from '@/routes/settings/requires-permission';
import { usePreload, usePreloadActive } from '@/routes/use-preload';

const dialog = vi.hoisted(() => ({ preloadEntityDialog: vi.fn(async () => Promise.resolve()) }));

vi.mock('@/routes/library/entity/entity-dialog-host', () => dialog);

/** The pages read ahead, in the order they were asked for. */
let asked: string[] = [];

/**
 * A page read apart, in name only.
 *
 * @param name - What it is told by.
 * @returns The page.
 */
function page(name: string) {
  return Object.assign(() => null, {
    /**
     * Notes that it was asked for.
     *
     * @returns At once.
     */
    preload: async (): Promise<void> => {
      asked.push(name);

      return Promise.resolve();
    },
  });
}

const Settings = page('settings');
const Person = page('person');
const Approvals = page('approvals');
const Automations = page('automations');
const Tree = page('tree');
const Compose = page('compose');
const Container = page('container');
const PackageApp = page('package app');
const Package = page('package');
const Devices = page('devices');
const Device = page('device');

const ROUTES = (
  <Route element={<div />}>
    <Route index element={<Navigate to="/dashboards" replace />} />
    <Route path="/devices" element={<Devices />} />
    <Route path="/devices/:deviceId" element={<Device />} />
    <Route path="/automations" element={<Automations />}>
      <Route path="new" element={<Tree />} />
      <Route path=":automationId" element={<Tree />} />
    </Route>
    <Route path="/containers/:name" element={<Container />} />
    <Route path="/containers/compose/:project" element={<Compose />} />
    <Route path="/packages/:packageId" element={<Package />} />
    <Route path="/packages/:packageId/app/*" element={<PackageApp />} />
    <Route path="/settings" element={<Settings />}>
      <Route
        path="people/users/:userId"
        element={
          <RequiresPermission permission="user:read" section="People">
            <Person />
          </RequiresPermission>
        }
      />
      <Route path="people/users/approvals" element={<Approvals />} />
    </Route>
    <Route path="*" element={<p>Nothing here</p>} />
  </Route>
);

beforeEach(() => {
  asked = [];
  vi.useFakeTimers();
  dialog.preloadEntityDialog.mockClear();
  useSession.setState({ can: () => true });
  knowPages(ROUTES);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the pages an address opens', () => {
  it.each([
    ['/devices', ['devices']],
    ['/devices/abc', ['device']],
    ['/automations/new', ['automations', 'tree']],
    ['/automations/12', ['automations', 'tree']],
    ['/containers/web', ['container']],
    ['/containers/compose/stack', ['compose']],
    ['/packages/x', ['package']],
    ['/packages/x/app/deep/er', ['package app']],
    ['/settings/people/users/approvals', ['settings', 'approvals']],
    ['/settings/people/users/42?tab=access#top', ['settings', 'person']],
    ['/nowhere', []],
    ['/', []],
  ])('finds those of %s', async (place, pages) => {
    await preloadPlace(place);

    expect(asked).toEqual(pages);
  });

  it('leaves out one the person may not open', async () => {
    useSession.setState({ can: () => false });
    await preloadPlace('/settings/people/users/42');

    expect(asked).toEqual(['settings']);
  });

  it("reads the entity's dialog for an address that opens one", async () => {
    await preloadPlace('/devices?entity=light.lamp');

    expect(dialog.preloadEntityDialog).toHaveBeenCalledOnce();
  });
});

/**
 * The shell, as far as this goes, with links of every kind.
 *
 * @returns The links.
 */
function Links() {
  usePreload();

  return (
    <>
      <a href="/devices">Devices</a>
      <a href="/containers/web">
        <span>Container</span>
      </a>
      <button type="button" data-opens="/automations/new">
        New automation
      </button>
      <a href="https://example.com/devices">Elsewhere</a>
      <a href="/devices" target="_blank" rel="noreferrer">
        Another tab
      </a>
      <p>Words</p>
      {createPortal(<a href="/packages/x">In a menu</a>, document.body)}
    </>
  );
}

describe('meaning to open a page', () => {
  /**
   * Draws the links and finds one.
   *
   * @returns Finds what is drawn by its words.
   */
  function draw() {
    const { getByText } = render(
      <MemoryRouter>
        <Links />
      </MemoryRouter>,
    );

    return getByText;
  }

  it('is resting on what leads there, not crossing it', () => {
    const at = draw();

    fireEvent.pointerOver(at('Devices'), { pointerType: 'mouse' });
    vi.advanceTimersByTime(40);
    fireEvent.pointerOver(at('Container'), { pointerType: 'mouse' });
    vi.advanceTimersByTime(40);
    fireEvent.pointerOver(at('Words'), { pointerType: 'mouse' });
    vi.advanceTimersByTime(500);
    expect(asked).toEqual([]);

    fireEvent.pointerOver(at('Container'), { pointerType: 'mouse' });
    vi.advanceTimersByTime(80);
    expect(asked).toEqual(['container']);
  });

  it('is the keyboard on it', () => {
    const at = draw();

    fireEvent.focusIn(at('New automation'));
    vi.advanceTimersByTime(80);

    expect(asked).toEqual(['automations', 'tree']);
  });

  it('is pressing it, at once, whatever presses', () => {
    const at = draw();

    fireEvent.pointerOver(at('Devices'), { pointerType: 'touch' });
    vi.advanceTimersByTime(500);
    expect(asked).toEqual([]);

    fireEvent.pointerDown(at('Devices'), { pointerType: 'touch' });
    expect(asked).toEqual(['devices']);
  });

  it('is heard in what is drawn outside the shell', () => {
    const at = draw();

    fireEvent.pointerDown(at('In a menu'));

    expect(asked).toEqual(['package']);
  });

  it("is not another site's link, nor one for another tab", () => {
    const at = draw();

    fireEvent.pointerDown(at('Elsewhere'));
    fireEvent.pointerDown(at('Another tab'));

    expect(asked).toEqual([]);
  });

  it('is a row that stays active in a search', () => {
    /**
     * A search with an active row.
     *
     * @param props - What it needs.
     * @param props.place - Where the row leads.
     * @returns Nothing.
     */
    function Search(props: { readonly place: string | undefined }) {
      usePreloadActive(props.place);

      return null;
    }

    const { rerender } = render(<Search place="/devices" />);

    vi.advanceTimersByTime(40);
    rerender(<Search place="/devices/abc" />);
    vi.advanceTimersByTime(80);
    rerender(<Search place={undefined} />);
    vi.advanceTimersByTime(500);

    expect(asked).toEqual(['device']);
  });
});
