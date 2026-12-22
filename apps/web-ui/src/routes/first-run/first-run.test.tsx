/**
 * The first run, screen by screen: a new house from its account to its last screen, and a house
 * brought back from its two files.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BackupFirstRunCheck, MaintenanceState, SetupTown } from '@nebulahome/contracts';

import { fetchSetupTowns } from '@/auth/api';
import { useSession } from '@/auth/session-store';
import {
  checkFirstRunArchive,
  fetchMaintenance,
  startFirstRunRestore,
  uploadFirstRunArchive,
} from '@/backup/api';
import { applyLanguage } from '@/i18n/language';
import { ApiError } from '@/lib/api-error';
import { AuthLayout } from '@/routes/auth-layout';
import { FirstRun, useFirstRunFrame } from '@/routes/first-run';
import { resetFirstRun, unitsFor, useFirstRun } from '@/routes/first-run/store';
import type { HouseMapProps } from '@/routes/library/house-map';

vi.mock('@/auth/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchSetupTowns: vi.fn(),
}));

vi.mock('@/backup/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkFirstRunArchive: vi.fn(),
  fetchMaintenance: vi.fn(),
  startFirstRunRestore: vi.fn(),
  uploadFirstRunArchive: vi.fn(),
}));

/** The map, which needs a browser: what it was last given, and what it says back. */
const map = vi.hoisted((): { props: unknown } => ({ props: null }));

vi.mock('@/routes/library/house-map', () => {
  /**
   * Stands in for the map.
   *
   * @param props - What the map is given.
   * @returns Something to find it by.
   */
  function HouseMap(props: unknown): string {
    map.props = props;

    return 'the map';
  }

  return { HouseMap };
});

const LONG_ENOUGH = 'correct horse battery';
const KEY_ID = '4f2ad310'.repeat(4);
const KEY_FILE = JSON.stringify({
  format: 'nebulahome-backup-key',
  version: 1,
  keyId: KEY_ID,
  key: 'ef'.repeat(32),
  createdAt: '2026-01-01T00:00:00.000Z',
});
const FACTS: BackupFirstRunCheck = {
  madeAt: new Date('2026-12-20T03:15:00Z'),
  sections: ['configuration'],
  platformVersion: '2026.12.0',
  keyId: KEY_ID,
  restorable: 'needs-key',
  machineVersion: '2026.12.0',
  maxUploadBytes: 1e9,
};
const NORMAL: MaintenanceState = {
  state: 'normal',
  runId: null,
  phase: null,
  percent: null,
  outcome: null,
  message: null,
  tokensInvalidBefore: null,
};
const RUN_ID = '22222222-2222-4222-8222-222222222222';

/**
 * A town.
 *
 * @param name - Its name.
 * @param latitude - Where it is.
 * @returns It.
 */
function town(name: string, latitude = 45.6): SetupTown {
  return { name, province: 'VI', region: 'Veneto', latitude, longitude: 11.62 };
}

/**
 * The first run in its frame, as the session's routes draw it.
 *
 * @returns The page.
 */
function Page() {
  const frame = useFirstRunFrame('setup-required', false);

  return (
    <AuthLayout {...frame}>
      <FirstRun />
    </AuthLayout>
  );
}

/** Draws the page. */
function open(): void {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );
}

/**
 * What the map was last given.
 *
 * @returns Its props.
 */
function mapProps(): HouseMapProps {
  return map.props as HouseMapProps;
}

/**
 * Types into a field found by its label.
 *
 * @param label - The label.
 * @param value - What to type.
 */
function type(label: string | RegExp, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

/**
 * Presses a button.
 *
 * @param name - What it says.
 */
function press(name: RegExp): void {
  fireEvent.click(screen.getByRole('button', { name }));
}

/**
 * Whether a button can be pressed.
 *
 * @param name - What it says.
 * @returns True when it can.
 */
function isOn(name: RegExp): boolean {
  return !screen.getByRole('button', { name }).hasAttribute('disabled');
}

/** Fills the account and goes on to the house. */
async function passAccount(): Promise<void> {
  press(/New house/u);
  type(/^Your name/u, 'Mattia Carli');
  type(/^Password/u, LONG_ENOUGH);
  press(/Continue/u);
  await screen.findByText('the map');
}

/**
 * Chooses a file for a tile.
 *
 * @param accept - The kind of file the tile takes.
 * @param file - The file.
 * @throws {Error} When there is no such tile.
 */
function choose(accept: string, file: File): void {
  const input = document.querySelector(`input[accept^="${accept}"]`);

  if (input === null) {
    throw new Error(`No tile takes ${accept}`);
  }

  fireEvent.change(input, { target: { files: [file] } });
}

/** Chooses a backup and the key it was made with. */
async function chooseBoth(): Promise<void> {
  press(/Restore/u);
  choose('.nhbk', new File(['NHBACKUP…'], 'mine.nhbk'));
  choose('.json', new File([KEY_FILE], 'key.json'));
  await waitFor(() => {
    expect(isOn(/^Restore/u)).toBe(true);
  });
}

beforeEach(() => {
  // jsdom draws nothing: the sky stays empty, without a word about it at each screen.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  resetFirstRun();
  vi.mocked(fetchSetupTowns).mockReset().mockResolvedValue([]);
  vi.mocked(fetchMaintenance).mockReset().mockResolvedValue(NORMAL);
  vi.mocked(checkFirstRunArchive).mockReset().mockResolvedValue(FACTS);
  vi.mocked(uploadFirstRunArchive).mockReset().mockResolvedValue('mine.nhbk');
  vi.mocked(startFirstRunRestore).mockReset().mockResolvedValue(RUN_ID);
  useSession.setState({ createFirstOwner: vi.fn().mockResolvedValue(undefined), language: 'en' });
});

describe('a new house', () => {
  it('takes two steps, says a title and a line at each, and counts no step that is not there', async () => {
    open();

    expect(screen.getByRole('heading', { name: 'Let’s begin' })).toBeTruthy();

    await passAccount();

    expect(screen.getByRole('heading', { name: 'Your house' })).toBeTruthy();
    expect(screen.getByText('Search for the town, or click on the map.')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Step 2 of 2: House' })).toBeTruthy();

    press(/Back/u);

    expect(screen.getByLabelText(/^Your name/u)).toHaveProperty('value', 'Mattia Carli');
  });

  it('suggests a username, and says what is wrong only once something is', () => {
    open();
    press(/New house/u);
    type(/^Your name/u, 'Mattia Carli');

    expect(screen.getByLabelText(/^Username/u)).toHaveProperty('value', 'mattia.carli');

    type(/^Username/u, 'Mattia');
    expect(screen.getByText('Only lower case, digits, dot and dashes')).toBeTruthy();
    type(/^Username/u, 'mattia');

    type(/^Password/u, 'short');
    expect(screen.queryByText('At least 12 characters')).toBeNull();
    fireEvent.blur(screen.getByLabelText(/^Password/u));
    expect(screen.getByText('At least 12 characters')).toBeTruthy();
    expect(isOn(/Continue/u)).toBe(false);

    type(/^Password/u, LONG_ENOUGH);
    expect(isOn(/Continue/u)).toBe(true);

    type(/^Username/u, 'm');
    fireEvent.blur(screen.getByLabelText(/^Username/u));
    expect(screen.getByText('At least 2 characters')).toBeTruthy();
    expect(isOn(/Continue/u)).toBe(false);
  });

  it('gives the focus to the title of a screen with nothing to type', () => {
    open();
    // jsdom leaves the focus where a click was; a browser takes it with the button that goes.
    press(/Restore/u);

    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Restore a backup' }));
  });

  it('puts the pin on the town picked, and asks no more of it', async () => {
    vi.mocked(fetchSetupTowns).mockResolvedValue([town('Vicenza'), town('Lugo di Vicenza')]);
    open();
    await passAccount();

    // The radius is the ring's, on the map: no slider beside it.
    expect(screen.queryByRole('slider')).toBeNull();

    fireEvent.focus(screen.getByLabelText(/^Town/u));
    type(/^Town/u, 'vic');
    fireEvent.mouseDown(await screen.findByRole('option', { name: /^Vicenza/u }));

    expect(screen.getByLabelText(/^Town/u)).toHaveProperty('value', 'Vicenza');
    expect(mapProps().value).toEqual({ latitude: 45.6, longitude: 11.62 });
    expect(
      screen.getByText('Drag the house onto the exact spot, and the ring for its radius.'),
    ).toBeTruthy();
    expect(vi.mocked(fetchSetupTowns).mock.calls.map(([query]) => query)).toEqual([{ q: 'vic' }]);
  });

  it('makes no house where it was when Enter is pressed on a town still being looked for', async () => {
    const createFirstOwner = vi.fn().mockResolvedValue(undefined);

    useSession.setState({ createFirstOwner });
    open();
    await passAccount();
    type(/^Name of the house/u, 'Casa Carli');
    act(() => {
      mapProps().onChange({ latitude: 45, longitude: 9 });
    });
    fireEvent.focus(screen.getByLabelText(/^Town/u));
    type(/^Town/u, 'vic');

    // `fireEvent` answers false when the key's own doing - sending the form - was stopped.
    expect(fireEvent.keyDown(screen.getByLabelText(/^Town/u), { key: 'Enter' })).toBe(false);
    expect(createFirstOwner).not.toHaveBeenCalled();
  });

  it('says so when no town is called that', async () => {
    open();
    await passAccount();
    fireEvent.focus(screen.getByLabelText(/^Town/u));
    type(/^Town/u, 'xyz');

    expect(await screen.findByText('No such town: click on the map')).toBeTruthy();
  });

  it('writes the town of where the pin was left, never of where it was before', async () => {
    let answerFirst: (towns: SetupTown[]) => void = () => undefined;

    vi.mocked(fetchSetupTowns).mockImplementation(async (query) =>
      'latitude' in query && query.latitude === 45
        ? new Promise((resolve) => {
            answerFirst = resolve;
          })
        : Promise.resolve([town('Asiago')]),
    );
    open();
    await passAccount();
    act(() => {
      mapProps().onChange({ latitude: 45, longitude: 11 });
    });
    await waitFor(() => {
      expect(fetchSetupTowns).toHaveBeenCalledTimes(1);
    });
    act(() => {
      mapProps().onChange({ latitude: 46, longitude: 11 });
    });
    await waitFor(() => {
      expect(screen.getByLabelText(/^Town/u)).toHaveProperty('value', 'Asiago');
    });
    await act(async () => {
      answerFirst([town('Padova')]);
      await Promise.resolve();
    });

    expect(screen.getByLabelText(/^Town/u)).toHaveProperty('value', 'Asiago');
  });

  it('moves the house to the coordinates typed, whichever way their decimals are written', async () => {
    open();
    await passAccount();
    press(/^Coordinates/u);
    type('Latitude', '145');
    type('Longitude', '9');

    expect(screen.getByText(/latitude must be a number between -90 and 90/u)).toBeTruthy();
    expect(mapProps().value).toBeNull();

    type('Latitude', '45,4642');

    expect(mapProps().value).toEqual({ latitude: 45.4642, longitude: 9 });
    expect(screen.getByText('45.4642, 9.0000')).toBeTruthy();
  });

  it('goes on without a map when there is no internet: the town is enough', async () => {
    open();
    await passAccount();
    act(() => {
      mapProps().onUnavailable?.();
    });

    expect(screen.queryByText('the map')).toBeNull();
    expect(screen.getByText('No position yet')).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Radius of the house' })).toBeTruthy();
    expect(screen.getByText('There is no map without internet: the town is enough.')).toBeTruthy();
  });

  it('makes the account and the house in one request, and waits to be entered', async () => {
    const createFirstOwner = vi.fn().mockResolvedValue(undefined);

    useSession.setState({ createFirstOwner });
    open();
    await passAccount();

    expect(isOn(/Create my home/u)).toBe(false);

    type(/^Name of the house/u, ' Casa Carli ');
    act(() => {
      mapProps().onChange({ latitude: -33.8688, longitude: 151.2093 });
      mapProps().onRadiusChange?.(32.5);
    });
    fireEvent.click(screen.getByRole('radio', { name: 'Imperial' }));
    press(/Create my home/u);

    expect(await screen.findByRole('heading', { name: 'Casa Carli is ready' })).toBeTruthy();
    expect(createFirstOwner).toHaveBeenCalledTimes(1);
    expect(createFirstOwner.mock.calls[0]?.[0]).toMatchObject({
      username: 'mattia.carli',
      displayName: 'Mattia Carli',
      locale: 'en',
      home: {
        name: 'Casa Carli',
        latitude: -33.8688,
        longitude: 151.2093,
        radius: 32.5,
        temperatureUnit: 'fahrenheit',
        unitSystem: 'imperial',
      },
    });
    // The account exists and has signed in: this screen stays, without the password.
    expect(useFirstRun.getState()).toMatchObject({ isHeld: true, draft: { password: '' } });

    press(/Come in/u);
    await waitFor(
      () => {
        expect(useFirstRun.getState().isHeld).toBe(false);
      },
      { timeout: 2000 },
    );
  });

  it('says that somebody else set the house up, and shows the way in', async () => {
    useSession.setState({
      createFirstOwner: vi
        .fn()
        .mockRejectedValue(new ApiError({ code: 'CONFLICT', status: 409, message: 'Taken' })),
    });
    open();
    await passAccount();
    type(/^Name of the house/u, 'Casa Carli');
    act(() => {
      mapProps().onChange({ latitude: 45, longitude: 9 });
    });
    press(/Create my home/u);

    expect(await screen.findByText('This house has already been set up.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(useFirstRun.getState().isHeld).toBe(false);
  });
});

describe('a house brought back', () => {
  it('waits for the backup and its own key', async () => {
    open();
    press(/Restore/u);

    expect(isOn(/^Restore/u)).toBe(false);

    choose('.nhbk', new File(['NHBACKUP…'], 'mine.nhbk'));
    choose('.json', new File([KEY_FILE.replace(KEY_ID, '09ab'.repeat(8))], 'other.json'));

    expect(
      await screen.findByText('It belongs to other backups: the one starting with 4f2a is needed'),
    ).toBeTruthy();
    expect(isOn(/^Restore/u)).toBe(false);

    choose('.json', new File(['{}'], 'something.json'));
    expect(await screen.findByText('This is not the key of a backup')).toBeTruthy();

    // The backup itself, dropped on the wrong tile, is not read whole to be told.
    const huge = new File(['NHBACKUP'], 'mine.nhbk');
    const read = vi.spyOn(huge, 'text');

    Object.defineProperty(huge, 'size', { value: 5e9 });
    choose('.json', huge);
    expect(await screen.findByText('This is not the key of a backup')).toBeTruthy();
    expect(read).not.toHaveBeenCalled();

    choose('.json', new File([KEY_FILE], 'key.json'));
    expect(await screen.findByText('Opens this backup')).toBeTruthy();
    expect(isOn(/^Restore/u)).toBe(true);
  });

  it('says which version a backup of another one needs, and tells two builds of one apart', async () => {
    vi.mocked(checkFirstRunArchive).mockResolvedValue({
      ...FACTS,
      platformVersion: '2026.11.0',
      restorable: 'schema-mismatch',
    });
    open();
    press(/Restore/u);
    choose('.nhbk', new File(['NHBACKUP…'], 'old.nhbk'));

    expect(
      await screen.findByText(/^It is from 2026\.11\.0 and this machine runs 2026\.12\.0/u),
    ).toBeTruthy();

    vi.mocked(checkFirstRunArchive).mockResolvedValue({ ...FACTS, restorable: 'schema-mismatch' });
    choose('.nhbk', new File(['NHBACKUP…'], 'mine.nhbk'));

    expect(
      await screen.findByText('Made by another build: this machine cannot open it'),
    ).toBeTruthy();
  });

  it('says what is no backup, and what there is no room for', async () => {
    vi.mocked(checkFirstRunArchive).mockRejectedValue(
      new ApiError({
        code: 'VALIDATION',
        status: 400,
        message: 'No',
        details: { reason: 'not-a-backup' },
      }),
    );
    open();
    press(/Restore/u);
    choose('.nhbk', new File(['PK'], 'holiday.nhbk'));

    expect(await screen.findByText('This is not a Nebula backup')).toBeTruthy();

    vi.mocked(checkFirstRunArchive).mockResolvedValue({ ...FACTS, maxUploadBytes: 3 });
    choose('.nhbk', new File(['NHBACKUP…'], 'mine.nhbk'));

    expect(await screen.findByText(/^It is .* and this machine has room for/u)).toBeTruthy();
  });

  it('sends the file, follows the restore, and ends on the way to sign in', async () => {
    open();
    await chooseBoth();
    vi.mocked(fetchMaintenance).mockResolvedValue({
      ...NORMAL,
      runId: RUN_ID,
      phase: 'verifying',
      percent: 15,
    });
    press(/^Restore/u);

    expect(await screen.findByRole('heading', { name: 'Restoring' })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('49');
    });
    expect(vi.mocked(startFirstRunRestore).mock.calls[0]?.[0]).toEqual({
      archiveName: 'mine.nhbk',
      keyFile: KEY_FILE,
    });

    vi.mocked(fetchMaintenance).mockResolvedValue({
      ...NORMAL,
      runId: RUN_ID,
      outcome: 'restored',
      message: 'The environment sets the instance keys itself',
    });

    expect(
      await screen.findByRole('heading', { name: 'The house is back' }, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByText('The environment sets the instance keys itself')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sign in/u })).toBeTruthy();
  });

  it('says why it stopped, and tries again without sending the file twice', async () => {
    open();
    await chooseBoth();
    vi.mocked(fetchMaintenance)
      .mockResolvedValueOnce({
        ...NORMAL,
        state: 'restoring',
        runId: RUN_ID,
        phase: 'restoring_database',
        percent: 50,
      })
      .mockResolvedValue({
        ...NORMAL,
        runId: RUN_ID,
        outcome: 'failed',
        message: 'Not enough room on the data volume to open the backup',
      });
    press(/^Restore/u);

    expect(
      await screen.findByRole('heading', { name: 'Restore stopped' }, { timeout: 4000 }),
    ).toBeTruthy();
    // It opened with its key, and stopped after.
    expect(screen.getByText('Opened with its key').closest('li')?.textContent).toContain('passed');
    expect(screen.getByText('Settings and history in place').closest('li')?.textContent).toContain(
      'failed',
    );
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('70');
    expect(screen.getByText('Not enough room on the data volume to open the backup')).toBeTruthy();

    vi.mocked(startFirstRunRestore).mockResolvedValue('33333333-3333-4333-8333-333333333333');
    press(/Try again/u);

    expect(await screen.findByRole('heading', { name: 'Restoring' })).toBeTruthy();
    await waitFor(() => {
      expect(startFirstRunRestore).toHaveBeenCalledTimes(2);
    });
    expect(uploadFirstRunArchive).toHaveBeenCalledTimes(1);
  });

  it('opens on a restore that is under way, and does not offer to repeat it without its files', async () => {
    vi.mocked(fetchMaintenance).mockResolvedValue({
      ...NORMAL,
      runId: RUN_ID,
      phase: 'downloading',
      percent: 5,
    });
    open();

    expect(await screen.findByRole('heading', { name: 'Restoring' })).toBeTruthy();

    vi.mocked(fetchMaintenance).mockResolvedValue({
      ...NORMAL,
      runId: RUN_ID,
      outcome: 'manual',
      message: 'The previous database is kept',
    });

    expect(
      await screen.findByRole('heading', { name: 'Restore stopped' }, { timeout: 4000 }),
    ).toBeTruthy();
    // Nor does it say the machine is as it was, when it is not.
    expect(screen.queryByText('This machine was left as it was.')).toBeNull();
    expect(screen.queryByRole('button', { name: /Try again/u })).toBeNull();
  });
});

describe('the language of the house', () => {
  afterEach(async () => {
    await applyLanguage('en');
  });

  it('changes at once, from the list under the two ways', () => {
    open();
    press(/^Language: English/u);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Italiano' }));

    expect(useSession.getState().language).toBe('it');
  });
});

describe('unitsFor', () => {
  it('suggests Fahrenheit where the browser speaks American English', () => {
    expect(unitsFor('en-US')).toBe('imperial');
    expect(unitsFor('en-GB')).toBe('metric');
    expect(unitsFor('it-IT')).toBe('metric');
  });
});
