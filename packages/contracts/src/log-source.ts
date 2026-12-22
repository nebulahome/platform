/**
 * Who wrote a line of the log.
 */
import { z } from 'zod';

/** What kinds of things write. `browser` is the interface, in somebody's browser. */
export const LOG_SOURCE_KINDS = ['service', 'integration', 'package', 'browser'] as const;

/** Who wrote a line: a service's name, a vendor's id or a package's id, with which it is. */
export const logSourceSchema = z.object({
  kind: z.enum(LOG_SOURCE_KINDS),
  id: z.string().min(1).max(200),
});

/** Who wrote a line. */
export type LogSource = z.output<typeof logSourceSchema>;
