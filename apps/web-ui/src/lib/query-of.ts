/**
 * Query strings, for the clients that narrow a list.
 */

/**
 * A query string from the values given, leaving out the empty ones.
 *
 * @param values - The values.
 * @returns `?a=1&b=2`, or nothing.
 */
export function queryOf(values: Readonly<Record<string, string | number | undefined>>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}
