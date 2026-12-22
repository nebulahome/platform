/**
 * What is typed in the search for an image: words to look up on Docker Hub, or an image written
 * whole - another registry's, a certain tag - to take as it is.
 */
import {
  DOCKER_HUB,
  imageName,
  imageRepositorySchema,
  imageTagNameSchema,
  parseImageReference,
} from '@nebulahome/contracts';

/** An image written whole. */
export type ExactImage = {
  /** The registry it is in: `ghcr.io`, `docker.io`. */
  readonly registry: string;

  /** What to pull, without its tag: `ghcr.io/owner/app`, `nginx`. */
  readonly image: string;
  readonly tag: string;
};

/** What was typed. */
export type TypedImage = {
  /** What to ask Docker Hub for; empty for nothing it could know. */
  readonly query: string;

  /** The image as it was written, when it names a registry or a tag; null for words. */
  readonly exact: ExactImage | null;

  /** Whether it is pinned to a digest, which is not installed from here. */
  readonly isPinned: boolean;
};

/**
 * Reads what was typed. An image's name is lower case, whatever was typed; a tag's letters count.
 *
 * @param text - What was typed.
 * @returns What it is.
 */
export function typedImageOf(text: string): TypedImage {
  const reference = parseImageReference(text.trim());

  if (reference.digest !== null) {
    return { query: '', exact: null, isPinned: true };
  }

  const image = imageName({ ...reference, repository: reference.repository.toLowerCase() });
  const isWhole = reference.registry !== DOCKER_HUB || reference.isTagged;
  const isValid =
    imageRepositorySchema.safeParse(image).success &&
    imageTagNameSchema.safeParse(reference.tag).success;

  return {
    query: reference.registry === DOCKER_HUB ? image : '',
    exact: isWhole && isValid ? { registry: reference.registry, image, tag: reference.tag } : null,
    isPinned: false,
  };
}
