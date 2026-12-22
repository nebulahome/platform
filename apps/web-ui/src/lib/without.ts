/**
 * An object without one of its keys. Only for a key it can do without: the type stays the same.
 *
 * @param from - The object, left as it is.
 * @param key - The key.
 * @returns A copy that does not have it.
 */
export function without<T extends object>(from: T, key: keyof T): T {
  const copy = { ...from };

  Reflect.deleteProperty(copy, key);

  return copy;
}
