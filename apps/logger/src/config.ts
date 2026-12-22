/**
 * What `logger` reads from the environment.
 */
import type { z } from 'zod';

import {
  databaseEnvSchema,
  dataEnvSchema,
  requireDataDirInProduction,
  runtimeEnvSchema,
} from '@nebulahome/config';

/** Name this service reports in its own lines. */
export const SERVICE_NAME = 'logger';

/** Everything `logger` needs from the environment. No bus: the lines do not pass through it. */
export const loggerEnvSchema = runtimeEnvSchema
  .extend(databaseEnvSchema.shape)
  .extend(dataEnvSchema.shape)
  .superRefine(requireDataDirInProduction);

/** The parsed environment. */
export type LoggerConfig = z.output<typeof loggerEnvSchema>;
