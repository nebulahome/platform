/**
 * One logger for each vendor, under the hub's: every line about a vendor's code, connections and
 * devices says whose it is, and all of them can be made to write every step at once.
 */
import { setEveryStep, type IsEveryStepOf } from '@nebulahome/bus';
import type { PlatformLogger } from '@nebulahome/logging';

/** The loggers made so far, by the logger they are of and the vendor. */
const made = new WeakMap<PlatformLogger, Map<string, PlatformLogger>>();

/**
 * The logger of a vendor; a logger made from it follows its level.
 *
 * @param logger - The hub's.
 * @param vendorId - The vendor; null for a device of no vendor, which keeps the hub's.
 * @returns The logger.
 */
export function vendorLoggerOf(logger: PlatformLogger, vendorId: string | null): PlatformLogger {
  if (vendorId === null) {
    return logger;
  }

  const loggers = made.get(logger) ?? new Map<string, PlatformLogger>();
  const found = loggers.get(vendorId) ?? logger.child({ vendorId });

  made.set(logger, loggers.set(vendorId, found));

  return found;
}

/**
 * Has each vendor write every step, or what the hub writes.
 *
 * @param logger - The hub's.
 * @param usual - The level the hub's was made with.
 * @param isEveryStepOf - Which sources write every step; the hub's own takes its vendors along.
 */
export function followVendors(
  logger: PlatformLogger,
  usual: string,
  isEveryStepOf: IsEveryStepOf,
): void {
  const isHub = isEveryStepOf({ kind: 'service', id: 'hub' });

  for (const [id, vendor] of made.get(logger) ?? []) {
    setEveryStep(vendor, usual, isHub || isEveryStepOf({ kind: 'integration', id }));
  }
}
