/**
 * Nebula Home's releases on GitHub (ARCHITECTURE.md 11): the newest stable one and
 * the newest of all, betas included, asked of the public API without a token - sixty calls an
 * hour per address, and the supervisor asks every six hours and on Check now: the hundred newest,
 * and GitHub's latest release as well when none of them is stable.
 *
 * A beta is a version with a `-beta.K` suffix, a dev build one with `-alpha.K`: the tag decides,
 * as it does on the Community Hub, and GitHub's prerelease flag is not read. Drafts are never
 * offered.
 */
import { z } from 'zod';

import {
  compareVersions,
  errorMessage,
  UpstreamError,
  type PlatformRelease,
} from '@nebulahome/contracts';

/** Where the releases are. */
const RELEASES_URL = 'https://api.github.com/repos/nebulahome/platform/releases?per_page=100';

/** The newest stable release, wherever it is in the list. */
const LATEST_URL = 'https://api.github.com/repos/nebulahome/platform/releases/latest';

/** One release, as GitHub answers. */
const githubReleaseSchema = z.looseObject({
  tag_name: z.string(),
  html_url: z.string(),
  body: z.string().nullish(),
  draft: z.boolean(),
  published_at: z.string().nullish(),
});

/** A product release tag: `v2026.11.0`, `v2026.11.0-beta.1` or `v2026.11.0-alpha.3`. */
const TAG = /^v(\d+\.\d+\.\d+(?:-(?:alpha|beta)\.\d+)?)$/;

/** The newest of each channel: dev takes everything, beta betas and stables. */
export type PlatformReleases = {
  readonly stable: PlatformRelease | null;
  readonly beta: PlatformRelease | null;
  readonly dev: PlatformRelease | null;
};

/** What asking GitHub takes. */
export type GithubReleasesOptions = {
  readonly timeoutMs: number;

  /** Sent as the user agent, which GitHub requires: `NebulaHome/<version>`. */
  readonly userAgent: string;

  /** Replaced by a test. */
  readonly fetch?: typeof fetch;
};

/**
 * Picks the newest stable release and the newest of all from GitHub's answer.
 *
 * @param body - The answer.
 * @returns The two; null where there is none.
 */
export function newestReleases(body: unknown): PlatformReleases {
  const releases = z
    .array(githubReleaseSchema)
    .parse(body)
    .flatMap((release): (PlatformRelease & { isPrerelease: boolean; isAlpha: boolean })[] => {
      const version = TAG.exec(release.tag_name)?.[1];

      return release.draft || version === undefined || release.published_at == null
        ? []
        : [
            {
              version,
              notes: (release.body ?? '').slice(0, 65_536),
              url: release.html_url,
              publishedAt: new Date(release.published_at),
              isPrerelease: version.includes('-'),
              isAlpha: version.includes('-alpha.'),
            },
          ];
    })
    .sort((left, right) => compareVersions(right.version, left.version));
  /**
   * Leaves out what only picking needed.
   *
   * @param release - A release, or undefined for none.
   * @returns It as the page has it, or null.
   */
  const strip = (release: (typeof releases)[number] | undefined): PlatformRelease | null =>
    release === undefined
      ? null
      : {
          version: release.version,
          notes: release.notes,
          url: release.url,
          publishedAt: release.publishedAt,
        };

  return {
    stable: strip(releases.find((release) => !release.isPrerelease)),
    beta: strip(releases.find((release) => !release.isAlpha)),
    dev: strip(releases[0]),
  };
}

/**
 * Asks GitHub for the releases: the hundred newest, and GitHub's latest release when no stable one
 * is among them - a run of development builds can push it out of the page.
 *
 * @param options - The timeout, the user agent, and a fetch to use instead of the global one.
 * @returns The newest of each channel.
 * @throws {UpstreamError} When GitHub cannot be reached or refuses - while the repository is
 * private, it answers 404.
 */
export async function fetchPlatformReleases(
  options: GithubReleasesOptions,
): Promise<PlatformReleases> {
  const page = await ask(RELEASES_URL, options);
  const releases = newestReleases(page);

  if (releases.stable !== null || !Array.isArray(page)) {
    return releases;
  }

  const listed: unknown[] = page;
  // GitHub answers 404 while no stable release was ever published.
  const latest = await ask(LATEST_URL, options, true);

  return latest === null ? releases : newestReleases([...listed, latest]);
}

/**
 * Asks GitHub one address.
 *
 * @param url - The address.
 * @param options - The timeout, the user agent, and a fetch to use instead of the global one.
 * @param isMissingOk - Whether a 404 is an answer, null, rather than a failure.
 * @returns What it answered.
 * @throws {UpstreamError} When GitHub cannot be reached or refuses.
 */
async function ask(
  url: string,
  options: GithubReleasesOptions,
  isMissingOk = false,
): Promise<unknown> {
  let response: Response;

  try {
    response = await (options.fetch ?? globalThis.fetch)(url, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': options.userAgent,
      },
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  } catch (error: unknown) {
    throw new UpstreamError('GitHub cannot be reached', {
      details: { reason: errorMessage(error) },
    });
  }

  if (isMissingOk && response.status === 404) {
    return null;
  }

  if (!response.ok) {
    const resetsAt = limitResetOf(response);

    throw new UpstreamError(
      resetsAt === null
        ? `GitHub answered ${String(response.status)}`
        : `GitHub answered ${String(response.status)}: too many requests came from this network's address, and it takes more from ${resetsAt} on`,
      { details: { status: response.status, ...(resetsAt === null ? {} : { resetsAt }) } },
    );
  }

  return response.json();
}

/**
 * When GitHub takes requests again from an address that made too many. It counts everything behind
 * one public address together, sixty an hour without an account: this house asks a few times a day,
 * and whatever else is on its network can use up the rest.
 *
 * @param response - The refusal.
 * @returns When, in ISO 8601; null when it refused for something else.
 */
function limitResetOf(response: Response): string | null {
  const resetsAt = Number(response.headers.get('x-ratelimit-reset'));

  return response.headers.get('x-ratelimit-remaining') === '0' && resetsAt > 0
    ? new Date(resetsAt * 1000).toISOString()
    : null;
}
