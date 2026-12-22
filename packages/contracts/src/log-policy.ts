/**
 * How much the services write: what `api` tells them, and each follows.
 *
 * A service writes from `info` up. Every step (`debug`) is written when the owner chose
 * "Everything", or while one source is being recorded; what is written is then saved.
 */
import { z } from 'zod';

import { logSourceSchema } from './log-source.js';
import { timestampSchema } from './timestamp.js';

/** The services whose every step can be recorded: ours that listen to the bus. */
export const RECORDABLE_SERVICES = [
  'api',
  'backup',
  'core',
  'hub',
  'netwatch',
  'packet-manager',
  'supervisor',
] as const;

/** How long a recording lasts, in minutes. Then it stops by itself. */
export const LOG_RECORDING_MINUTES = 30;

/** How much the services write. */
export const logPolicySchema = z.object({
  level: z.enum(['info', 'debug']),

  /** The one source whose every step is being written, and until when. */
  recording: logSourceSchema
    .extend({
      kind: z.enum(['service', 'integration', 'package']),
      until: timestampSchema,
    })
    .nullable(),
});

/** How much the services write. */
export type LogPolicy = z.output<typeof logPolicySchema>;

/** A source being recorded. */
export type LogRecording = NonNullable<LogPolicy['recording']>;
