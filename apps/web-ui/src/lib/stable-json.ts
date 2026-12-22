/**
 * A value as JSON that reads the same whatever order its keys were written in: the database gives
 * a document's keys back in an order of its own, so two equal ones differ as plain JSON.
 *
 * @param value - The value.
 * @returns The JSON, every object's keys in alphabetical order.
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (key, each: unknown) =>
    typeof each === 'object' && each !== null && !Array.isArray(each)
      ? Object.fromEntries(
          Object.entries(each).toSorted(([one], [other]) => (one < other ? -1 : 1)),
        )
      : each,
  );
}
