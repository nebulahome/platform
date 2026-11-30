/**
 * The quietest time of day, as the pages that run something at it (backups, the firewall's location data) show it.
 */

/**
 * The quarter hour a time starts.
 *
 * @param time - `HH:MM`.
 * @returns The quarter hour from midnight, 0 to 95.
 */
export function slotOfTime(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return Math.min(95, Math.floor((hours * 60 + minutes) / 15));
}
