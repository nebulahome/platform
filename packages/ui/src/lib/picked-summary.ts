/** Summary of picked item names for a filter trigger. */
export type PickedSummary = {
  readonly text: string;
  readonly more: number;
  readonly isEmpty: boolean;
};

/**
 * Summarizes chosen names for a filter facet trigger: 0 shows `none`, 1–2 join with `, `, and
 * 3 or more show the first name with the remaining count.
 *
 * @param names - Display names of the selected items.
 * @param none - Fallback label when nothing is selected.
 * @returns The summary text, overflow count, and empty flag.
 */
export function pickedSummary(names: readonly string[], none: string): PickedSummary {
  if (names.length === 0) {
    return { text: none, more: 0, isEmpty: true };
  }

  if (names.length <= 2) {
    return { text: names.join(', '), more: 0, isEmpty: false };
  }

  return { text: names[0] ?? '', more: names.length - 1, isEmpty: false };
}
