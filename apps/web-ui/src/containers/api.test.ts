/** Docker Hub not answering is told from Nebula Home not answering. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiRequest } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';

import { searchImages } from './api';

vi.mock('@/lib/api-client', () => ({ apiRequest: vi.fn() }));

beforeEach(() => {
  vi.mocked(apiRequest).mockReset();
});

describe('searchImages', () => {
  it.each([
    {
      why: 'nobody answered',
      details: { reason: 'fetch failed' },
      notice: { state: 'unreachable', reason: 'Docker Hub said no: fetch failed' },
    },
    {
      why: 'it answered with an error',
      details: { status: 502 },
      notice: { state: 'failing', reason: 'Docker Hub said no' },
    },
  ])('says that Docker Hub could not be searched: $why', async ({ details, notice }) => {
    vi.mocked(apiRequest).mockRejectedValue(
      new ApiError({ code: 'UPSTREAM', status: 502, message: 'Docker Hub said no', details }),
    );

    expect(await searchImages('jellyfin')).toEqual({ results: [], notice });
  });

  it('leaves any other failure to who asks', async () => {
    const error = new ApiError({ code: 'NETWORK', status: 0, message: 'fetch failed' });

    vi.mocked(apiRequest).mockRejectedValue(error);

    await expect(searchImages('jellyfin')).rejects.toBe(error);
  });
});
