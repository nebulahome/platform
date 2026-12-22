import { describe, expect, it } from 'vitest';

import { fetchPlatformReleases, newestReleases } from './github-releases.js';

/**
 * A release as GitHub answers.
 *
 * @param tag - Its tag.
 * @param extra - What else differs.
 * @returns It.
 */
function release(tag: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tag_name: tag,
    html_url: `https://github.com/nebulahome/platform/releases/tag/${tag}`,
    body: `Notes of ${tag}`,
    draft: false,
    prerelease: tag.includes('-'),
    published_at: '2026-11-01T10:00:00Z',
    ...extra,
  };
}

describe('newestReleases', () => {
  it('picks the newest stable and the newest of all', () => {
    const found = newestReleases([
      release('v2026.11.1-beta.1'),
      release('v2026.11.0'),
      release('v2026.10.4'),
      release('package-sdk@1.3.0'),
    ]);

    expect(found.stable?.version).toBe('2026.11.0');
    expect(found.beta?.version).toBe('2026.11.1-beta.1');
    expect(found.beta?.notes).toBe('Notes of v2026.11.1-beta.1');
  });

  it('reads the channel from the tag, whatever GitHub flags', () => {
    const found = newestReleases([
      release('v2026.11.1', { prerelease: true }),
      release('v2026.11.2-alpha.1', { prerelease: false }),
    ]);

    expect(found.stable?.version).toBe('2026.11.1');
    expect(found.beta?.version).toBe('2026.11.1');
    expect(found.dev?.version).toBe('2026.11.2-alpha.1');
  });

  it('never offers a draft, and gives the stable to the beta channel when it is newest', () => {
    const found = newestReleases([
      release('v2026.12.0', { draft: true }),
      release('v2026.11.0'),
      release('v2026.11.0-beta.3'),
    ]);

    expect(found.stable?.version).toBe('2026.11.0');
    expect(found.beta?.version).toBe('2026.11.0');
  });

  it('gives dev builds to the dev channel only', () => {
    const found = newestReleases([
      release('v2026.11.1-alpha.2'),
      release('v2026.11.0-beta.1'),
      release('v2026.10.4'),
    ]);

    expect(found.stable?.version).toBe('2026.10.4');
    expect(found.beta?.version).toBe('2026.11.0-beta.1');
    expect(found.dev?.version).toBe('2026.11.1-alpha.2');
  });

  it('has nothing when there is no release', () => {
    expect(newestReleases([])).toEqual({ stable: null, beta: null, dev: null });
  });
});

describe('fetchPlatformReleases', () => {
  it('asks for GitHub’s latest release when the page holds no stable one', async () => {
    const asked: string[] = [];
    const found = await fetchPlatformReleases({
      timeoutMs: 1000,
      userAgent: 'NebulaHome/test',

      /**
       * GitHub, with a page of development builds only.
       *
       * @param input - What is asked.
       * @returns The page, or the latest stable release.
       */
      fetch: async (input) => {
        const url = String(input instanceof Request ? input.url : input);

        asked.push(url.replace('https://api.github.com/repos/nebulahome/platform', ''));

        return Promise.resolve(
          Response.json(
            url.endsWith('/latest') ? release('v2026.10.4') : [release('v2026.11.1-alpha.40')],
          ),
        );
      },
    });

    expect(asked).toEqual(['/releases?per_page=100', '/releases/latest']);
    expect(found.stable?.version).toBe('2026.10.4');
    expect(found.beta?.version).toBe('2026.10.4');
    expect(found.dev?.version).toBe('2026.11.1-alpha.40');
  });

  it.each([
    [
      '0',
      'GitHub answered 403: too many requests',
      { status: 403, resetsAt: '2026-12-22T19:41:30.000Z' },
    ],
    ['12', 'GitHub answered 403', { status: 403 }],
  ])('says when it may ask again, with %s requests left', async (left, message, details) => {
    const refused = fetchPlatformReleases({
      timeoutMs: 1000,
      userAgent: 'NebulaHome/test',

      /**
       * GitHub, refusing.
       *
       * @returns The refusal.
       */
      fetch: async () =>
        Promise.resolve(
          new Response('{}', {
            status: 403,
            headers: { 'x-ratelimit-remaining': left, 'x-ratelimit-reset': '1797968490' },
          }),
        ),
    });

    await expect(refused).rejects.toMatchObject({
      message: expect.stringContaining(message) as unknown,
      details,
    });
  });
});
