/**
 * What `netwatch` reads from the environment.
 *
 * It runs as root, the one process of the platform that touches the kernel's firewall (HANDOFF_FIREWALL.md §6.3).
 * It decides nothing: it counts the connections `conntrack` reports, tells them apart from the computer's other
 * programs, and applies the rules the api wrote, read with a role that can only read them.
 */
import { z } from 'zod';

import {
  busEnvSchema,
  databaseEnvSchema,
  dataEnvSchema,
  requireDataDirInProduction,
  runtimeEnvSchema,
} from '@nebulahome/config';

/** Name this service reports in log records and bus envelopes. */
export const SERVICE_NAME = 'netwatch';

/** Everything `netwatch` needs from the environment. */
export const netwatchEnvSchema = runtimeEnvSchema
  .extend(busEnvSchema.shape)
  .extend({
    /**
     * The database, as the read-only role `nebula_netwatch`: the rules and the firewall's settings. Without it
     * (working on the page with the fake source) no rule is applied, only the observation chain.
     */
    DATABASE_URL: databaseEnvSchema.shape.DATABASE_URL.optional(),
    NEBULA_DB_ROLES: databaseEnvSchema.shape.NEBULA_DB_ROLES,

    /**
     * Where the connections come from: `kernel`, the computer's `conntrack`; or `fake:<file>`, a recorded list of
     * conntrack lines replayed in a loop, for working on the page where there is no Linux kernel to read.
     */
    NETWATCH_SOURCE: z
      .string()
      .regex(/^(?:kernel|fake:.+)$/, 'kernel, or fake:<file>')
      .default('kernel'),

    /** The kernel's process folder: `/proc`, another one in tests. */
    NETWATCH_PROC_DIR: z.string().min(1).default('/proc'),

    /** The `conntrack` and `nft` commands. */
    NETWATCH_CONNTRACK: z.string().min(1).default('conntrack'),
    NETWATCH_NFT: z.string().min(1).default('nft'),

    /**
     * The users Nebula's processes run as (comma separated). Root in a container may not read where another
     * user's descriptors point, so their sockets are read as each of them.
     */
    NETWATCH_SCAN_USERS: z
      .string()
      .regex(/^[a-z][a-z0-9-]*(?:,[a-z][a-z0-9-]*)*$|^$/)
      .default('nebula,nebula-api')
      .transform((list) => list.split(',').filter((user) => user !== '')),

    /** How often a summary goes to `core`. */
    NETWATCH_WINDOW_MS: z.coerce.number().int().min(1000).max(60_000).default(5000),

    /** How often the open connections are listed, for their bytes and for the events lost under load. */
    NETWATCH_LIST_INTERVAL_MS: z.coerce.number().int().min(2000).max(120_000).default(10_000),

    /** `1` pauses every rule: the way back in for somebody locked out. Connections are still counted. */
    FIREWALL_OFF: z
      .enum(['0', '1', ''])
      .default('')
      .transform((value) => value === '1'),
  })
  .extend(dataEnvSchema.shape)
  .superRefine(requireDataDirInProduction);

/** The parsed environment. */
export type NetwatchConfig = z.output<typeof netwatchEnvSchema>;
