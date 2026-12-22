/**
 * The audit trail: a page of it, who it can be narrowed to, and all of it as a file.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  auditActorOptionSchema,
  auditEntryViewSchema,
  auditFilterSchema,
  auditQuerySchema,
  pageSchema,
  type AuditActorOption,
  type AuditEntryView,
  type Page,
} from '@nebulahome/contracts';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { collectionSchema } from '../http/collection.js';
import { requireIdentity } from '../http/guard.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { readAuditActors, readAuditExport, readAuditTrail } from '../services/audit-trail.js';
import { toCsv } from '../services/firewall-addresses.js';

/** `GET /audit/actors`: the period the people are taken from. */
const actorsQuerySchema = auditFilterSchema.pick({ period: true });

/**
 * Registers the audit trail's routes.
 *
 * @param environment - Where routes are defined.
 * @param context - The service's collaborators.
 */
export function registerAuditRoutes(environment: RouteEnvironment, context: ApiContext): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/audit',
      summary: 'Read who did what, newest first',
      tag: 'System',
      permission: 'audit:read',
      query: auditQuerySchema,
      response: pageSchema(auditEntryViewSchema),
    },

    /**
     * Reads one page of entries, narrowed.
     *
     * @param route - The filter, the page and who is asking.
     * @returns The page.
     */
    async (route): Promise<Page<AuditEntryView>> => {
      requirePermission(route.identity, 'audit:read');

      return readAuditTrail(context.db, route.query);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/audit/actors',
      summary: 'List who has an entry in the audit trail',
      tag: 'System',
      permission: 'audit:read',
      query: actorsQuerySchema,
      response: collectionSchema(auditActorOptionSchema),
    },

    /**
     * Lists the people, then Nebula itself and whoever never signed in.
     *
     * @param route - The period and who is asking.
     * @returns Who.
     */
    async (route): Promise<{ items: AuditActorOption[] }> => {
      requirePermission(route.identity, 'audit:read');

      return { items: await readAuditActors(context.db, route.query.period) };
    },
  );

  const { server, basePath } = environment;

  server.get(
    `${basePath}/audit.csv`,

    /**
     * Sends the entries as CSV.
     *
     * @param request - The filter, and who is asking.
     * @param reply - Where the file goes.
     * @returns The file.
     */
    async (request: FastifyRequest, reply: FastifyReply): Promise<string> => {
      requirePermission(requireIdentity(request), 'audit:read');

      const entries = await readAuditExport(context.db, auditFilterSchema.parse(request.query));

      void reply
        .type('text/csv; charset=utf-8')
        .header('content-disposition', 'attachment; filename="audit-trail.csv"');

      return toCsv(
        ['time', 'who', 'action', 'result', 'type', 'id', 'name', 'changes', 'address', 'device'],
        entries.map((entry) => [
          entry.time.toISOString(),
          entry.actor.name,
          entry.action,
          entry.result,
          entry.resource.type,
          entry.resource.id,
          entry.resource.name,
          entry.changes
            .map(({ field, from, to }) => `${field}: ${from ?? ''} -> ${to ?? ''}`)
            .join('; '),
          entry.ipAddress,
          entry.userAgent,
        ]),
      );
    },
  );
}
