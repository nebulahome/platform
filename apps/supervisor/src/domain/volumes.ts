/**
 * The volumes Docker names itself: one an image declares and nobody named gets a random name, which
 * only the container it was made for knows.
 */

/** The name Docker gives a volume it made for a container: 64 hex digits. */
const ANONYMOUS_NAME = /^[0-9a-f]{64}$/;

/**
 * Whether Docker made a volume for one container alone, rather than anyone naming it.
 *
 * Told from the name, not from the `com.docker.volume.anonymous` label, which older engines do not
 * set and a container's mounts do not carry.
 *
 * @param name - The volume's name.
 * @returns True for an anonymous volume.
 */
export function isAnonymousVolume(name: string): boolean {
  return ANONYMOUS_NAME.test(name);
}
