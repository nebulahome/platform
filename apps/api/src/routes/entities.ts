/**
 * Reading entities and commanding them.
 *
 * The command endpoint is the only place in the API where a request reaches a physical device,
 * and it is the reason `Idempotency-Key` exists: RULES.md 14 puts it plainly, pressing a button
 * twice must not open a garage door twice.
 */
import { createHash } from 'node:crypto';

import { z } from 'zod';

import {
  type CapabilityName,
  capabilityNameSchema,
  commandNameOf,
  entityCommandRequestSchema,
  type EntityCommandResponse,
  entityCommandResponseSchema,
  entityQuerySchema,
  entityUpdateSchema,
  type EntityView,
  entityViewSchema,
  IDEMPOTENCY_KEY_HEADER,
  NotFoundError,
  type Page,
  pageQuerySchema,
  pageSchema,
  parseEntityId,
  ValidationError,
} from '@nebulahome/contracts';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { IdempotencyStore } from '../http/idempotency.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { requireBus } from '../services/ask-service.js';
import { auditOrigin } from '../services/audit.js';
import { requireCanEditCalendar } from '../services/calendar-access.js';
import { syncCalendarsOnCore } from '../services/calendar-core.js';
import { readCalendar } from '../services/calendar-store.js';
import { isAuditedCapability, sendCommand } from '../services/commands.js';
import {
  findEntity,
  listEntities,
  updateEntity,
  withSources,
  type EntityDetail,
} from '../services/entities.js';
import { syncEntityOnCore, syncLinksOnCore } from '../services/links.js';

import { forRequest } from './devices.js';

/** The path parameters of the single-entity routes. */
const entityParamsSchema = z.object({
  /** `<domain>.<object_id>`. */
  entityId: z.string().min(3).max(255),
});

/** The path parameters of the command route. */
const commandParamsSchema = entityParamsSchema.extend({
  /** Which capability the command targets. */
  capability: capabilityNameSchema,
});

/** What a command endpoint answers with. */
const COMMAND_ACCEPTED_STATUS = 202;

/**
 * How long a command may wait while its package or integration is updated: `core`'s
 * `CORE_UPDATE_WAIT_MS` as it ships. `core` drops a command it held past the caller's wait, so a
 * shorter value only fails the command sooner.
 */
const COMMAND_UPDATE_WAIT_MS = 120_000;

/**
 * Digests a command so a repeated idempotency key can be recognised as the same request.
 *
 * @param entityId - The target.
 * @param capability - Which capability.
 * @param command - The command body.
 * @returns A short digest of all three.
 */
function fingerprint(entityId: string, capability: string, command: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify({ entityId, capability, command }))
    .digest('base64url');
}

/**
 * The entity a request names, when the caller may see it.
 *
 * @param context - The service context.
 * @param identity - Who is asking.
 * @param entityId - The entity.
 * @returns It.
 * @throws {NotFoundError} When no entity is registered under that identifier, and also when one
 * is but the caller may not see it: a `403` would confirm the entity exists.
 */
async function findVisibleEntity(
  context: ApiContext,
  identity: Parameters<typeof requirePermission>[0],
  entityId: string,
): Promise<EntityDetail> {
  const found = await findEntity(context.db, entityId);

  if (found === undefined) {
    throw new NotFoundError(`No entity ${entityId}`, { details: { entityId } });
  }

  try {
    requirePermission(identity, 'entity:read', found.scopes);
  } catch {
    throw new NotFoundError(`No entity ${entityId}`, { details: { entityId } });
  }

  return found;
}

/**
 * Registers the entity endpoints.
 *
 * @param environment - The server, the registry and the version prefix.
 * @param context - The service context.
 */
export function registerEntityRoutes(environment: RouteEnvironment, context: ApiContext): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/entities',
      summary: 'List entities the caller may see',
      tag: 'Entities',
      permission: 'entity:read',
      query: entityQuerySchema.extend(pageQuerySchema.shape),
      response: pageSchema(entityViewSchema),
    },

    /**
     * Lists entities.
     *
     * The permission is not checked up front with an unscoped `requirePermission`: a member with
     * `entity:read` for one area holds the permission, just not everywhere, and refusing the
     * whole request would be wrong. The filtering happens per row instead, so the answer is the
     * subset they may see.
     *
     * @param route - The parsed query and who is asking.
     * @returns A page of entities.
     */
    async (route): Promise<Page<EntityView>> => {
      const result = await listEntities(context.db, route.identity, route.query, {
        limit: route.query.limit,
        ...(route.query.cursor === undefined ? {} : { cursor: route.query.cursor }),
      });

      return result.nextCursor === undefined
        ? { items: result.items }
        : { items: result.items, nextCursor: result.nextCursor };
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/entities/:entityId',
      summary: 'Read one entity',
      tag: 'Entities',
      permission: 'entity:read',
      params: entityParamsSchema,
      response: entityViewSchema,
    },

    /**
     * Reads one entity.
     *
     * @param route - The path parameters and who is asking.
     * @returns The entity.
     * @throws {NotFoundError} When no entity is registered under that identifier, and also when
     * one is but the caller may not see it. Answering `403` there would confirm the entity
     * exists, which is exactly what a caller without `entity:read` for it must not learn.
     */
    async (route): Promise<EntityView> => {
      const found = await findVisibleEntity(context, route.identity, route.params.entityId);

      // A linked entity's page shows what each of its sources says, which `core` holds.
      return withSources(context.bus, found.view, context.config.API_BUS_TIMEOUT_MS);
    },
  );

  defineRoute(
    environment,
    {
      method: 'PATCH',
      url: '/entities/:entityId',
      summary: 'Rename an entity, change its icon, or change the tags on it',
      tag: 'Entities',
      permission: 'entity:write',
      params: entityParamsSchema,
      body: entityUpdateSchema,
      response: entityViewSchema,
    },

    /**
     * Changes an entity's name, icon or tags.
     *
     * @param route - The body, the path parameters and who is asking.
     * @returns The entity as it now stands.
     * @throws {NotFoundError} When no entity is registered under that identifier, or the caller
     * may not see it - for the reason the read route gives.
     */
    async (route): Promise<EntityView> => {
      const found = await findVisibleEntity(context, route.identity, route.params.entityId);

      requirePermission(route.identity, 'entity:write', found.scopes);

      // Shown in a calendar is an event of that calendar, read only: its editors' to place there.
      if (typeof route.body.calendarId === 'string') {
        requireCanEditCalendar(
          route.identity,
          await readCalendar(context.db, route.body.calendarId),
        );
      }

      const view = await updateEntity(context.db, context.icons, found, route.body);

      if (route.body.calendarId !== undefined) {
        await syncCalendarsOnCore(forRequest(context, route.request.traceId));
      }

      if (route.body.transport !== undefined) {
        // The way it is read first changed: `core` reads its order again.
        await syncLinksOnCore(forRequest(context, route.request.traceId), [found.rowId]);
      }

      if (route.body.isEnabled !== undefined) {
        // Commands and recording go by `core`'s own copy of the flag.
        await syncEntityOnCore(forRequest(context, route.request.traceId), view.entityId);
      }

      await context.audit.record({
        action: 'entity.update',
        resourceType: 'entity',
        resourceId: view.entityId,
        result: 'success',
        ...auditOrigin(route),
        details: {
          changed: Object.keys(route.body),
          ...(route.body.shownAs === undefined ? {} : { shownAs: route.body.shownAs }),
        },
      });

      return view;
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/entities/:entityId/capabilities/:capability/commands',
      summary: 'Command one capability of one entity',
      tag: 'Entities',
      permission: 'entity:control',
      params: commandParamsSchema,
      body: entityCommandRequestSchema,
      response: entityCommandResponseSchema,
      successStatus: COMMAND_ACCEPTED_STATUS,
    },

    /**
     * Sends a command and waits for the owning adapter to accept it.
     *
     * `202`, not `200`: the adapter has taken the command, the device has not necessarily done
     * it yet. The resulting state arrives over the WebSocket or on the next read.
     *
     * @param route - The path parameters, the body and who is asking.
     * @returns The acknowledgement.
     * @throws {NotFoundError} When the entity is not registered, or the caller may not see it.
     * @throws {ValidationError} When the entity does not declare the capability being commanded.
     * @throws {DeviceUnavailableError} When the bus is unreachable, or the adapter did not
     * answer in time.
     */
    async (route): Promise<EntityCommandResponse> => {
      const found = await findVisibleEntity(context, route.identity, route.params.entityId);

      requirePermission(route.identity, 'entity:control', found.scopes);

      const capability: CapabilityName = route.params.capability;

      // Checked here as well as in `core` so the caller gets a 400 naming the entity rather than
      // a bus round-trip that fails with less context. `core` remains the authority: it holds the
      // capability's command schema, which this service deliberately does not.
      if (!found.view.capabilities.some((entry) => entry.capability === capability)) {
        throw new ValidationError(
          `Entity ${route.params.entityId} has no ${capability} capability`,
          {
            details: {
              entityId: route.params.entityId,
              capability,
              declared: found.view.capabilities.map((entry) => entry.capability),
            },
          },
        );
      }

      const bus = requireBus(context, { entityId: route.params.entityId });

      const header = route.request.headers[IDEMPOTENCY_KEY_HEADER];
      const idempotencyKey = (Array.isArray(header) ? header[0] : header) ?? null;
      const digest = fingerprint(route.params.entityId, capability, route.body.command);
      const storeKey =
        idempotencyKey === null
          ? null
          : IdempotencyStore.keyFor(route.identity.userId, 'entities.command', idempotencyKey);

      /**
       * Sends the command, and writes it down when it is one worth auditing.
       *
       * @returns The acknowledgement.
       */
      const command = async (): Promise<EntityCommandResponse> => {
        const ack = await sendCommand({
          client: bus,
          entityId: parseEntityId(route.params.entityId),
          capability,
          command: route.body.command,
          identity: route.identity,
          traceId: route.request.traceId,
          // An update in the way is waited for rather than failed: see COMMAND_UPDATE_WAIT_MS.
          timeoutMs: context.config.API_BUS_TIMEOUT_MS + COMMAND_UPDATE_WAIT_MS,
        });

        if (isAuditedCapability(capability)) {
          await context.audit.record({
            action: 'entity.command',
            resourceType: 'entity',
            resourceId: route.params.entityId,
            result: 'success',
            identity: route.identity,
            ipAddress: route.request.ip,
            userAgent: route.request.headers['user-agent'] ?? null,
            traceId: route.request.traceId,
            // Its name alone: the rest can be a lock's code.
            details: { capability, command: commandNameOf(route.body.command) },
          });
        }

        return entityCommandResponseSchema.parse({
          entityId: ack.entityId,
          capability: ack.capability,
          acceptedAt: ack.acceptedAt,
          idempotencyKey,
        });
      };

      // A retry or a second click while the first still waits for the device joins it.
      const answer =
        storeKey === null
          ? { status: COMMAND_ACCEPTED_STATUS, body: await command() }
          : await context.idempotency.once(storeKey, digest, COMMAND_ACCEPTED_STATUS, command);

      void route.reply.status(answer.status);

      return answer.body as EntityCommandResponse;
    },
  );
}
