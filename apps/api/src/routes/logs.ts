/**
 * The log: what went wrong, every line, the lines as they come, all of it as a file, and the
 * recording of one source's every step.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  browserCrashSchema,
  logFilterSchema,
  logLineViewSchema,
  logProblemDetailSchema,
  logRecordingReplySchema,
  logRecordingRequestSchema,
  logsQuerySchema,
  logSummarySchema,
  logTailQuerySchema,
  logTailReplySchema,
  pageSchema,
  type Identity,
  type LogLineView,
  type LogProblemDetail,
  type LogRecordingReply,
  type LogSummary,
  type LogTailReply,
  type Page,
} from '@nebulahome/contracts';

import { isPermitted, requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { requireIdentity } from '../http/guard.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { auditOrigin } from '../services/audit.js';
import {
  readLogExport,
  readLogLines,
  readLogProblem,
  readLogSummary,
  readLogTail,
} from '../services/logs.js';

/** How much one person's browser may write: a page that fails without end must not fill the log. */
const BROWSER_LIMIT = { max: 10, timeWindow: 60_000 };

/** How often one person may download the log: each is read and written out whole. */
const EXPORT_LIMIT = { max: 6, timeWindow: 60_000 };

/** `/logs/problems/:fingerprint`. */
const problemParamsSchema = z.object({ fingerprint: z.string().regex(/^[0-9a-f]{32}$/u) });

/** `GET /logs/problems/:fingerprint`: the last time it happened, no later than this. */
const problemQuerySchema = z.object({ until: z.coerce.date().optional() });

/**
 * Whether somebody may know who asked for something, which is the audit trail's to tell.
 *
 * @param identity - Who is asking.
 * @returns True when they may.
 */
function mayKnowWho(identity: Identity): boolean {
  return isPermitted(identity.permissions, 'audit:read');
}

/**
 * Registers the log's routes.
 *
 * @param environment - Where routes are defined.
 * @param context - The service's collaborators.
 */
export function registerLogRoutes(environment: RouteEnvironment, context: ApiContext): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/logs/summary',
      summary: 'Read what went wrong in a period, and how much was written',
      tag: 'System',
      permission: 'logs:read',
      query: logFilterSchema,
      response: logSummarySchema,
    },

    /**
     * Reads the chart, its legend, the sources and the problems.
     *
     * @param route - The filter and who is asking.
     * @returns The summary.
     */
    async (route): Promise<LogSummary> => {
      requirePermission(route.identity, 'logs:read');

      return {
        ...(await readLogSummary(context.db, route.query)),
        recording: context.logPolicy.recording,
      };
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/logs/problems/:fingerprint',
      summary: 'Read the last time a problem happened, and what led to it',
      tag: 'System',
      permission: 'logs:read',
      params: problemParamsSchema,
      query: problemQuerySchema,
      response: logProblemDetailSchema,
    },

    /**
     * Reads one problem.
     *
     * @param route - Which, and who is asking.
     * @returns The detail.
     */
    async (route): Promise<LogProblemDetail> => {
      requirePermission(route.identity, 'logs:read');

      return readLogProblem(
        context.db,
        route.params.fingerprint,
        route.query.until,
        mayKnowWho(route.identity),
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/logs',
      summary: 'Read the lines, newest first',
      tag: 'System',
      permission: 'logs:read',
      query: logsQuerySchema,
      response: pageSchema(logLineViewSchema),
    },

    /**
     * Reads one page of lines.
     *
     * @param route - The filter, the page and who is asking.
     * @returns The page.
     */
    async (route): Promise<Page<LogLineView>> => {
      requirePermission(route.identity, 'logs:read');

      return readLogLines(context.db, route.query, mayKnowWho(route.identity));
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/logs/tail',
      summary: 'Follow the lines as they come, oldest first',
      tag: 'System',
      permission: 'logs:read',
      query: logTailQuerySchema,
      response: logTailReplySchema,
    },

    /**
     * Reads the newest lines, or those after a cursor.
     *
     * @param route - The sources, the cursor and who is asking.
     * @returns The lines.
     */
    async (route): Promise<LogTailReply> => {
      requirePermission(route.identity, 'logs:read');

      return readLogTail(context.db, route.query, mayKnowWho(route.identity));
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/logs/recording',
      summary: 'Write down every step of one source for half an hour',
      tag: 'System',
      permission: 'settings:write',
      body: logRecordingRequestSchema,
      response: logRecordingReplySchema,
    },

    /**
     * Starts a recording, in place of the one that runs.
     *
     * @param route - The source and who is asking.
     * @returns The recording.
     */
    async (route): Promise<LogRecordingReply> => {
      requirePermission(route.identity, 'settings:write');

      const recording = await context.logPolicy.record(route.body);

      await context.audit.record({
        action: 'logs.recording.start',
        resourceType: 'log',
        resourceId: route.body.id,
        result: 'success',
        ...auditOrigin(route),
        details: { ...route.body },
      });

      return { recording };
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/logs/recording',
      summary: 'Stop writing down every step',
      tag: 'System',
      permission: 'settings:write',
      response: logRecordingReplySchema,
    },

    /**
     * Stops the recording that runs.
     *
     * @param route - Who is asking.
     * @returns None.
     */
    async (route): Promise<LogRecordingReply> => {
      requirePermission(route.identity, 'settings:write');

      const stopped = context.logPolicy.recording;

      await context.logPolicy.record(null);

      if (stopped !== null) {
        await context.audit.record({
          action: 'logs.recording.stop',
          resourceType: 'log',
          resourceId: stopped.id,
          result: 'success',
          ...auditOrigin(route),
          details: { kind: stopped.kind, id: stopped.id },
        });
      }

      return { recording: null };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/logs/browser',
      summary: 'Write down what went wrong in the interface',
      tag: 'System',
      permission: null,
      body: browserCrashSchema,
      successStatus: 204,
      rateLimit: BROWSER_LIMIT,
    },

    /**
     * Writes one line: it reaches the log as any service's does.
     *
     * @param route - What went wrong and whose browser it was.
     */
    async (route): Promise<void> => {
      await Promise.resolve();

      const { message, ...where } = route.body;

      context.logger.error(
        {
          source: 'browser',
          ...where,
          userId: route.identity.userId,
          userAgent: route.request.headers['user-agent']?.slice(0, 500),
        },
        message,
      );
    },
  );

  const { server, basePath } = environment;

  server.get(
    `${basePath}/logs.txt`,
    { config: { rateLimit: EXPORT_LIMIT } },

    /**
     * Sends the lines as text.
     *
     * @param request - The filter, and who is asking.
     * @param reply - Where the file goes.
     * @returns The file.
     */
    async (request: FastifyRequest, reply: FastifyReply): Promise<string> => {
      const identity = requireIdentity(request);

      requirePermission(identity, 'logs:read');

      const text = await readLogExport(
        context.db,
        logFilterSchema.parse(request.query),
        mayKnowWho(identity),
      );

      void reply
        .type('text/plain; charset=utf-8')
        .header('content-disposition', 'attachment; filename="nebula-logs.txt"');

      return text;
    },
  );
}
