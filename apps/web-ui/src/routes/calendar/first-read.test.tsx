/**
 * What the calendar and its settings say before they know, and when they never will (RULES.md
 * 15.8). Each holds back, or refuses, the one answer it used to do without.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CALENDAR_QUERY_KEYS } from '@/routes/calendar/api';
import { CalendarPage } from '@/routes/calendar/calendar-page';
import { EventDialog } from '@/routes/calendar/dialogs/event-dialog';
import { CalendarSettingsPage } from '@/routes/calendar/settings/calendar-settings-page';
import { DeleteCalendarDialog } from '@/routes/calendar/settings/delete-calendar-dialog';
import { useCalendarBook } from '@/routes/calendar/use-calendars';
import { SETTINGS_QUERY_KEYS } from '@/settings/api';
import { sampleCalendars, sampleOccurrences } from '@/testing/calendar-samples';
import { settingsAnswer } from '@/testing/calendar-settings-samples';
import { renderHeld } from '@/testing/held-house';

const REFUSED = 'You are not allowed to do that';
const SERIES_ID = '00000000-0000-4000-8000-00000000e001';

/**
 * What the sample house answers.
 *
 * @param path - The path, with its query.
 * @returns The body.
 */
const said = (path: string): unknown => settingsAnswer(path, new URLSearchParams());

const GIVES = {
  '/calendars': { items: sampleCalendars() },
  '/calendar/occurrences': { items: sampleOccurrences() },
  '/calendar/holidays': {
    items: [
      {
        key: 'christmas',
        date: '2026-12-25',
        name: 'Christmas Day',
        kind: 'national',
        isHidden: false,
        eventId: null,
      },
    ],
  },
  '/calendar/places': said('/calendar/places?country=IT&region=LOM'),
  '/calendar/places/suggest': said('/calendar/places/suggest'),
  '/calendar/feeds': said('/calendar/feeds'),
  '/settings': said('/settings'),
  '/automations/house': {
    timeZone: 'Europe/Rome',
    position: { latitude: 45.4642, longitude: 9.19 },
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the calendar', () => {
  it.each(['agenda', 'week', 'month', 'year'])(
    'says nothing of its days in the %s until they are read',
    async (view) => {
      const { cache } = renderHeld(<CalendarPage />, {
        holds: ['/calendar/occurrences'],
        gives: GIVES,
        at: `/calendar?view=${view}&date=2026-12-03`,
      });

      await waitFor(() => {
        expect(cache.getQueryData(SETTINGS_QUERY_KEYS.server)).toBeDefined();
        expect(cache.getQueryData(CALENDAR_QUERY_KEYS.calendars)).toBeDefined();
      });
      expect(screen.getByRole('heading', { name: 'Calendar' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
      expect(screen.getAllByText('Loading…')).toHaveLength(1);
      expect(screen.queryByText('Nothing planned')).toBeNull();
      expect(screen.queryByText('Working day')).toBeNull();
      expect(screen.queryByText('Day off')).toBeNull();
    },
  );

  it('does not count its calendars until they are read', () => {
    renderHeld(<CalendarPage />, { holds: ['/calendars'], gives: GIVES });

    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('0 calendars')).toBeNull();
  });

  it('draws for somebody who may read neither the settings nor the house', async () => {
    renderHeld(<CalendarPage />, {
      refuses: ['/settings', '/automations/house'],
      gives: GIVES,
      at: '/calendar?view=month&date=2026-12-03',
    });

    expect(await screen.findByRole('region', { name: 'Month' })).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.queryByText(REFUSED)).toBeNull();
  });

  it('draws for somebody who does not ask for the settings at all', async () => {
    renderHeld(<CalendarPage />, {
      without: ['settings:read'],
      refuses: ['/automations/house'],
      gives: GIVES,
      at: '/calendar?view=month&date=2026-12-03',
    });

    expect(await screen.findByRole('region', { name: 'Month' })).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('says why when its days could not be read', async () => {
    renderHeld(<CalendarPage />, {
      refuses: ['/calendar/occurrences'],
      gives: GIVES,
      at: '/calendar?view=agenda&date=2026-12-03',
    });

    // In the view's place, and on the Today card, which reads its own days.
    expect(await screen.findAllByText(REFUSED)).toHaveLength(2);
    expect(screen.queryByText('Nothing planned')).toBeNull();
    expect(screen.queryByText('Working day')).toBeNull();
  });
});

describe('an event that repeats', () => {
  /**
   * The dialog of the first event of the sample, as one time of a series.
   *
   * @returns The dialog.
   */
  function Editing() {
    const { book } = useCalendarBook([]);
    const [first] = sampleOccurrences().filter((each) => each.source === 'user');

    return first === undefined ? null : (
      <EventDialog
        book={book}
        seed={{
          mode: 'edit',
          occurrence: { ...first, isRepeating: true, seriesId: SERIES_ID, canEdit: true },
        }}
        onClose={() => undefined}
      />
    );
  }

  it('is not saved over a rule that was not read, and says so', async () => {
    renderHeld(<Editing />, { gives: GIVES, refuses: [`/calendar/events/${SERIES_ID}`] });

    expect(await screen.findByText(`How it repeats could not be read: ${REFUSED}`)).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  });
});

describe('deleting a calendar', () => {
  const [calendar] = sampleCalendars();

  /**
   * Draws the dialog of the first calendar.
   *
   * @param options - What is held back or refused.
   * @returns Its Delete button.
   * @throws {Error} When the sample has no calendar.
   */
  const deleteButton = (options: Parameters<typeof renderHeld>[1]): HTMLElement => {
    if (calendar === undefined) {
      throw new Error('The sample has no calendar');
    }

    renderHeld(<DeleteCalendarDialog calendar={calendar} onClose={() => undefined} />, options);

    return screen.getByRole('button', { name: 'Delete calendar' });
  };

  it('waits to know what goes with it', () => {
    const button = deleteButton({ holds: [`/calendars/${calendar?.id ?? ''}/usage`] });

    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(button).toHaveProperty('disabled', true);
  });

  it('says that it could not be read, and can be done all the same', async () => {
    const button = deleteButton({ refuses: [`/calendars/${calendar?.id ?? ''}/usage`] });

    expect(await screen.findByText('What it takes with it could not be read.')).toBeTruthy();
    expect(button).toHaveProperty('disabled', false);
  });
});

describe('the holidays', () => {
  const HOLIDAYS = { gives: GIVES, at: '/calendar/settings?tab=holidays' };

  it('offer nothing to press until the settings are read, so nothing is saved over them', async () => {
    const { cache } = renderHeld(<CalendarSettingsPage />, { ...HOLIDAYS, holds: ['/settings'] });

    await waitFor(() => {
      expect(
        cache.getQueryData([...CALENDAR_QUERY_KEYS.holidays, new Date().getFullYear()]),
      ).toBeDefined();
    });

    const tab = within(screen.getByRole('tabpanel'));

    expect(tab.getByText('Loading…')).toBeTruthy();
    expect(tab.queryAllByRole('button')).toHaveLength(0);
    expect(tab.queryByLabelText('Country')).toBeNull();
    expect(tab.queryByText(/hidden/u)).toBeNull();
  });

  it('show the place the house has, once they are', async () => {
    renderHeld(<CalendarSettingsPage />, HOLIDAYS);

    expect((await screen.findByLabelText('Country')).textContent).toContain('Italy');
    expect(screen.getByLabelText('Town').textContent).toContain('Milan');
    expect(screen.getByText('1 · 0 hidden')).toBeTruthy();
  });

  it('say why when the settings are refused, and hide nothing over what is hidden', async () => {
    renderHeld(<CalendarSettingsPage />, { ...HOLIDAYS, refuses: ['/settings'] });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByLabelText('Country')).toBeNull();
    expect(screen.queryByText('Holidays need to know where the house is')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(
      vi.mocked(fetch).mock.calls.filter(([, init]) => (init?.method ?? 'GET') !== 'GET'),
    ).toHaveLength(0);
  });

  it('say why when the year could not be read, not that it has none', async () => {
    renderHeld(<CalendarSettingsPage />, { ...HOLIDAYS, refuses: ['/calendar/holidays'] });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText(/No holidays in/u)).toBeNull();
    expect(screen.queryByText(/hidden$/u)).toBeNull();
  });
});

describe('the links', () => {
  it('say why when they could not be read', async () => {
    renderHeld(<CalendarSettingsPage />, {
      gives: GIVES,
      refuses: ['/calendar/feeds'],
      at: '/calendar/settings?tab=share',
    });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText('No links yet')).toBeNull();
  });
});
