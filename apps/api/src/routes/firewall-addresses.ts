/**
 * The firewall's addresses (HANDOFF_FIREWALL.md §9.2): the list, an address's dialog and its requests, each also as
 * CSV for a spreadsheet. Who reads them sees where the people of the house connect from: `firewall:read`.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  firewallAddressDetailSchema,
  firewallAddressesQuerySchema,
  firewallAddressesSchema,
  firewallRequestsQuerySchema,
  firewallRequestsSchema,
  ValidationError,
  type FirewallAddressDetail,
  type FirewallAddresses,
  type FirewallRequests,
} from '@nebulahome/contracts';
import { normalizeIp } from '@nebulahome/geoip';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { requireIdentity } from '../http/guard.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import {
  readAddressDetail,
  readAddresses,
  readAllAddresses,
  readRequests,
  toCsv,
  type AddressSources,
} from '../services/firewall-addresses.js';
import { AddressJudge } from '../services/firewall-judge.js';

/** An address in a path, written canonically. */
const addressParamsSchema = z.object({ ip: z.string().min(2).max(64) });

/**
 * The address of a path, written canonically.
 *
 * @param text - What the path says.
 * @returns The address.
 * @throws {ValidationError} When it is not one.
 */
function addressOf(text: string): string {
  const ip = normalizeIp(decodeURIComponent(text));
  if (ip === null) throw new ValidationError('That is not an address', { details: { ip: text } });
  return ip;
}

/**
 * What the readers need, with the rules and settings read now.
 *
 * @param context - The service context.
 * @returns The sources.
 */
export async function addressSources(context: ApiContext): Promise<AddressSources> {
  const now = context.now();
  const judge = await AddressJudge.read({
    db: context.db,
    geo: context.geo,
    home: context.firewallGate.judge?.homeRanges ?? [],
    hasGeoip: context.geo.version !== null,
    now,
  });
  return { db: context.db, geo: context.geo, live: context.firewall, judge, now };
}

/**
 * Registers the routes.
 *
 * @param environment - The server and its registry.
 * @param context - The service context.
 */
export function registerFirewallAddressRoutes(
  environment: RouteEnvironment,
  context: ApiContext,
): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/addresses',
      summary: 'List the addresses the firewall saw in a period',
      tag: 'Firewall',
      permission: 'firewall:read',
      query: firewallAddressesQuerySchema,
      response: firewallAddressesSchema,
    },

    /**
     * Lists the addresses.
     *
     * @param route - The period, the filters and who is asking.
     * @returns One page of them.
     */
    async (route): Promise<FirewallAddresses> => {
      requirePermission(route.identity, 'firewall:read');
      return readAddresses(await addressSources(context), route.query);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/addresses/:ip',
      summary: 'Read what the firewall knows of an address',
      tag: 'Firewall',
      permission: 'firewall:read',
      params: addressParamsSchema,
      response: firewallAddressDetailSchema,
    },

    /**
     * Reads an address's dialog.
     *
     * @param route - The address and who is asking.
     * @returns What the firewall does with it, its facts, its last two hours and its latest requests.
     */
    async (route): Promise<FirewallAddressDetail> => {
      requirePermission(route.identity, 'firewall:read');
      return readAddressDetail(
        await addressSources(context),
        addressOf(route.params.ip),
        normalizeIp(route.request.ip),
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/addresses/:ip/requests',
      summary: 'List the requests of an address',
      tag: 'Firewall',
      permission: 'firewall:read',
      params: addressParamsSchema,
      query: firewallRequestsQuerySchema,
      response: firewallRequestsSchema,
    },

    /**
     * Lists an address's requests, newest first.
     *
     * @param route - The address, the search and who is asking.
     * @returns One page, and the totals of each chip.
     */
    async (route): Promise<FirewallRequests> => {
      requirePermission(route.identity, 'firewall:read');
      return readRequests(context.db, addressOf(route.params.ip), route.query);
    },
  );

  const { server, basePath } = environment;

  server.get(
    `${basePath}/firewall/addresses.csv`,

    /**
     * The addresses of a period as CSV.
     *
     * @param request - The period, and who is asking.
     * @param reply - Where the file goes.
     * @returns The file.
     */
    async (request: FastifyRequest, reply: FastifyReply): Promise<string> => {
      requirePermission(requireIdentity(request), 'firewall:read');
      const query = firewallAddressesQuerySchema.parse(request.query);
      const rows = await readAllAddresses(await addressSources(context), query.period);
      void reply
        .type('text/csv; charset=utf-8')
        .header(
          'content-disposition',
          `attachment; filename="firewall-addresses-${query.period}.csv"`,
        );
      return toCsv(
        [
          'address',
          'country',
          'asn',
          'network',
          'person',
          'state',
          'services',
          'connections',
          'bytes',
          'first_seen',
          'last_seen',
        ],
        rows.map((row) => [
          row.remote,
          row.country,
          row.asn,
          row.org,
          row.person,
          row.state,
          row.services.join(' '),
          row.connections,
          row.bytes,
          row.firstAt,
          row.lastAt,
        ]),
      );
    },
  );

  server.get(
    `${basePath}/firewall/addresses/:ip/requests.csv`,

    /**
     * An address's requests as CSV: the last 7 days, every run of repeats.
     *
     * @param request - The address, and who is asking.
     * @param reply - Where the file goes.
     * @returns The file.
     */
    async (request: FastifyRequest, reply: FastifyReply): Promise<string> => {
      requirePermission(requireIdentity(request), 'firewall:read');
      const remote = addressOf(addressParamsSchema.parse(request.params).ip);
      const page = await readRequests(context.db, remote, { result: 'all', limit: 500 });
      void reply
        .type('text/csv; charset=utf-8')
        .header(
          'content-disposition',
          `attachment; filename="firewall-requests-${remote.replaceAll(':', '-')}.csv"`,
        );
      return toCsv(
        [
          'time',
          'last',
          'kind',
          'method',
          'path',
          'status',
          'repeats',
          'bytes',
          'duration_ms',
          'username',
          'user_agent',
          'service',
          'port',
          'outcome',
          'connections',
          'event',
        ],
        page.items.map((item) =>
          item.kind === 'request'
            ? [
                item.time,
                item.lastAt,
                'request',
                item.method,
                item.path,
                item.status,
                item.repeats,
                item.bytes,
                item.durationMs,
                item.username,
                item.userAgent,
              ]
            : item.kind === 'connection'
              ? [
                  item.time,
                  item.lastAt,
                  'connection',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  item.service,
                  item.port,
                  item.outcome,
                  item.connections,
                ]
              : [
                  item.time,
                  '',
                  'event',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  '',
                  item.event,
                ],
        ),
      );
    },
  );
}
