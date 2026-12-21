/**
 * A download's ticket: good once, for ten minutes, and its file let go when nobody came for it.
 */
import { describe, expect, it, vi } from 'vitest';

import { BackupDownloads, DOWNLOAD_TICKET_TTL_MS } from './backup-downloads.js';

const STAGED = { token: 'T'.repeat(43), fileName: 'nebulahome.nhbk', bytes: 7 };

describe('BackupDownloads', () => {
  it('issues tickets of 32 random bytes', () => {
    const downloads = new BackupDownloads(vi.fn());

    expect(downloads.issue(STAGED)).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(downloads.issue(STAGED)).not.toBe(downloads.issue(STAGED));
  });

  it('is good once', () => {
    const downloads = new BackupDownloads(vi.fn());
    const ticket = downloads.issue(STAGED);

    expect(downloads.peek(ticket)).toMatchObject(STAGED);
    expect(downloads.take(ticket)).toMatchObject(STAGED);
    expect(downloads.take(ticket)).toBeNull();
  });

  it('expires, and releases the file of a ticket nobody used', () => {
    let now = 0;
    const release = vi.fn();
    const downloads = new BackupDownloads(release, () => now);
    const ticket = downloads.issue(STAGED);

    now = DOWNLOAD_TICKET_TTL_MS;
    downloads.sweep();

    expect(downloads.take(ticket)).toBeNull();
    expect(release).toHaveBeenCalledWith(STAGED.token);
  });
});
