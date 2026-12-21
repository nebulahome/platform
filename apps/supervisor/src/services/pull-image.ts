/**
 * Pulling an image, the one way everything here does: the containers the owner installs or updates,
 * the ones an integration or a package runs, and Nebula Home's own update.
 */
import type { DockerEngine } from '../docker/engine.js';
import { PullProgressTracker } from '../domain/pull-progress.js';

/** How often progress is told at most: often enough for a bar, not a flood. */
const TELL_EVERY_MS = 1000;

/** How far a pull has got. */
export type PullStanding = {
  /** A whole percentage below a hundred. */
  readonly percent: number;

  /** The layers' size, as far as they have said it; null before any did. */
  readonly bytes: number | null;
};

/** What a pull takes. */
export type PullImageOptions = {
  readonly engine: Pick<DockerEngine, 'pull'>;

  /** The image, without a tag. */
  readonly image: string;
  readonly tag: string;

  /** How far it must move before it is told again, in percent; every percent when not said. */
  readonly stepPercent?: number;

  /** Told how far it has got. */
  readonly onProgress?: (standing: PullStanding) => void;

  /** Ends the pull. */
  readonly signal?: AbortSignal;
};

/**
 * Pulls an image, telling how far it has got at a pace a page can follow.
 *
 * @param options - The engine, the image, and whom to tell.
 * @returns The size of the layers downloaded; null when every one was on the machine already.
 * @throws {UpstreamError} When Docker could not pull it.
 */
export async function pullImage(options: PullImageOptions): Promise<number | null> {
  const { engine, image, tag, stepPercent = 1, onProgress, signal } = options;
  const tracker = new PullProgressTracker();
  let told: { readonly percent: number; readonly atMs: number } | null = null;

  await engine.pull(
    image,
    tag,
    (progress) => {
      tracker.add(progress);

      const percent = tracker.percent();
      const isDue =
        told === null ||
        (percent !== null &&
          percent - told.percent >= stepPercent &&
          Date.now() - told.atMs >= TELL_EVERY_MS);

      if (onProgress !== undefined && percent !== null && isDue) {
        told = { percent, atMs: Date.now() };
        onProgress({ percent, bytes: tracker.bytes() });
      }
    },
    signal,
  );

  return tracker.bytes();
}
