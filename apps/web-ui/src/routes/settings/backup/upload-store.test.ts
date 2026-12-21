/**
 * One upload at a time, whose end is always said: a second one started meanwhile neither takes its
 * place nor is lost with it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BackupArchive } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { uploadArchive } from '@/backup/api';
import { ApiError } from '@/lib/api-error';
import { stoppedText, useUpload } from '@/routes/settings/backup/upload-store';
import { SAMPLE_ARCHIVES } from '@/testing/backup-samples';

vi.mock('@/backup/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  uploadArchive: vi.fn(),
}));

const NAS = { id: 'nas', name: 'NAS' };
const USB = { id: 'usb', name: 'USB' };
const [[ARCHIVE]] = Object.values(SAMPLE_ARCHIVES) as [[BackupArchive]];

/** The uploads asked for, each to be ended by the test. */
let sent: { done: (archive: BackupArchive) => void; fail: (error: Error) => void }[] = [];

beforeEach(() => {
  sent = [];
  vi.mocked(uploadArchive)
    .mockReset()
    .mockImplementation(
      async () =>
        new Promise((resolve, reject) => {
          sent.push({ done: resolve, fail: reject });
        }),
    );
  useUpload.setState({ job: null, isDialogOpen: false });
});

afterEach(async () => {
  for (const each of sent) {
    each.fail(new Error('The test is over'));
  }

  // Until the store has let each go.
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
});

describe('stoppedText', () => {
  const job = { loaded: 10, total: 10, locationName: 'NAS' };
  const dropped = new ApiError({ code: 'NETWORK', status: 0, message: 'unreachable' });

  it('says nothing was kept only when that is known', () => {
    expect(stoppedText({ ...job, loaded: 4, error: dropped })).toContain('Nothing was kept on NAS');
    // Arrived whole, and never answered: the backup service goes on with it.
    expect(stoppedText({ ...job, error: dropped })).toContain('may still be kept on NAS');
    expect(
      stoppedText({
        ...job,
        error: new ApiError({ code: 'INTERNAL', status: 500, message: 'The share is full' }),
      }),
    ).toContain('Nothing was kept on NAS');
  });
});

describe('an upload', () => {
  it('keeps its place until it ends: a second one is not started over it', async () => {
    const failed = vi.spyOn(toast, 'error');

    useUpload.getState().start(NAS, new File(['a'], 'a.nhbk'));
    useUpload.getState().start(USB, new File(['b'], 'b.nhbk'));

    expect(sent).toHaveLength(1);
    expect(useUpload.getState().job).toMatchObject({ locationId: 'nas' });

    sent[0]?.fail(new Error('the share went away'));

    // The first one's end is said, by its name.
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'The upload to NAS stopped' }),
      );
    });
  });

  it('can start again once it failed, with the dialog open on it', async () => {
    useUpload.setState({ isDialogOpen: true });
    useUpload.getState().start(NAS, new File(['a'], 'a.nhbk'));
    sent[0]?.fail(new Error('dropped'));

    await vi.waitFor(() => {
      expect(useUpload.getState().job?.phase).toBe('failed');
    });

    const { job } = useUpload.getState();

    useUpload.getState().start(NAS, job?.file ?? new File([], ''));

    expect(sent).toHaveLength(2);
    expect(useUpload.getState().job).toMatchObject({ phase: 'sending', file: job?.file });
  });

  it('asks before the tab is closed, only while it goes on', async () => {
    /**
     * Leaves the page, as closing the tab does.
     *
     * @returns Whether the browser would ask first.
     */
    const isAsked = (): boolean =>
      !globalThis.dispatchEvent(new Event('beforeunload', { cancelable: true }));

    expect(isAsked()).toBe(false);
    useUpload.getState().start(NAS, new File(['a'], 'a.nhbk'));
    expect(isAsked()).toBe(true);
    sent[0]?.done(ARCHIVE);

    await vi.waitFor(() => {
      expect(isAsked()).toBe(false);
    });
  });
});
