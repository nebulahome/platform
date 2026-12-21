/**
 * What a container is called: the name in Docker's list, and the one it has while the container that
 * replaces it is tried - its own and a mark, so that a supervisor or an updater that died half-way
 * finds it again and knows whose name it holds.
 */

/** The mark, then when it was set aside. */
const ASIDE_NAME = /^(.+)-nebula-old-[0-9a-z]+$/;

/**
 * A container's name, without the slash Docker's API puts in front.
 *
 * @param names - The names the list gives it.
 * @returns The first, or an empty string for one with none.
 */
export function containerNameOf(names: readonly string[]): string {
  return (names[0] ?? '').replace(/^\//, '');
}

/**
 * The name a container is set aside under.
 *
 * @param name - Its own name.
 * @param now - When.
 * @returns `<name>-nebula-old-<time>`.
 */
export function asideNameOf(name: string, now: Date = new Date()): string {
  return `${name}-nebula-old-${now.getTime().toString(36)}`;
}

/**
 * The own name of a container set aside.
 *
 * @param name - What it is called now.
 * @returns The name it had, or null for a container that was not set aside.
 */
export function nameBeforeAside(name: string): string | null {
  return ASIDE_NAME.exec(name)?.[1] ?? null;
}
