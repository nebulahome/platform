/**
 * Security tests for the camera live WebSocket: forced password-change enforcement (`mcp`) and
 * `WsRegistry` registration/teardown on revocation.
 */
import { Socket } from 'node:net';

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import { WS_CLOSE_TOKEN_EXPIRED, WS_CLOSE_UNAUTHENTICATED } from '@nebulahome/contracts';
import { secretsKeyFrom } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { Authenticator } from '../auth/authenticator.js';
import { ChallengeStore } from '../auth/challenges.js';
import { ReauthStore } from '../auth/reauth.js';
import { signAccessToken } from '../auth/tokens.js';
import { apiEnvSchema } from '../config.js';
import type { ApiContext } from '../context.js';
import { IdempotencyStore } from '../http/idempotency.js';
import { buildServer } from '../server.js';
import { AuditLog } from '../services/audit.js';
import type * as EntitiesModule from '../services/entities.js';
import { EventFanout } from '../services/events.js';
import { LogPolicyKeeper } from '../services/log-policy.js';
import { MaintenanceMonitor } from '../services/maintenance.js';
import { createSsoContext } from '../services/sso/runtime.js';
import { WsRegistry } from '../services/ws-registry.js';
import { testGeoip } from '../testing/geoip.js';
import { databaseAnswering, ENVIRONMENT } from '../testing/hub-harness.js';
import { testIcons } from '../testing/icons.js';
import { testMapTiles } from '../testing/map-tiles.js';

vi.mock('../services/entities.js', async (importOriginal) => {
  const actual = await importOriginal<typeof EntitiesModule>();

  return {
    ...actual,
    findEntity: vi.fn().mockResolvedValue({
      rowId: '00000000-0000-4000-8000-000000000901',
      scopes: ['entity:camera.front_door'],
      view: { entityId: 'camera.front_door' },
    }),
  };
});

const USER_ID = '00000000-0000-4000-8000-000000000501';
const SESSION_ID = '00000000-0000-4000-8000-000000000502';

let activeServer: FastifyInstance | undefined;

/**
 * Builds a Fastify server with a real `WsRegistry` and scripted database handle.
 *
 * @param db - Database stub.
 * @param withBus - Whether to attach a fake bus client so stream open can stay pending.
 * @returns Server and context handles.
 */
async function createCameraTestApp(
  db: ApiContext['db'],
  withBus = false,
): Promise<{ readonly server: FastifyInstance; readonly context: ApiContext }> {
  const config = apiEnvSchema.parse(ENVIRONMENT);
  const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });
  const jwtSecret = new TextEncoder().encode(config.API_JWT_SECRET);
  const secretsKey = secretsKeyFrom(config.NEBULA_SECRETS_KEY);
  const authenticator = new Authenticator({ db, secret: jwtSecret });
  const reauth = new ReauthStore();
  const wsRegistry = new WsRegistry();
  const audit = new AuditLog(db, logger);
  const now = (): Date => new Date('2026-12-20T12:00:00Z');
  const sso = createSsoContext({
    db,
    bus: undefined,
    config,
    logger,
    authenticator,
    reauth,
    wsRegistry,
    audit,
    secretsKey,
    now,
  });
  const context: ApiContext = {
    logPolicy: new LogPolicyKeeper({ db, bus: undefined, logger }),
    config,
    db,
    bus: withBus
      ? new BusClient({ transport: new FakeTransport(), source: 'api', logger })
      : undefined,
    logger,
    authenticator,
    maintenance: new MaintenanceMonitor({ authenticator, logger }),
    challenges: new ChallengeStore(),
    reauth,
    idempotency: new IdempotencyStore(),
    audit,
    events: new EventFanout(logger),
    wsRegistry,
    icons: await testIcons(),
    mapTiles: testMapTiles(),
    ...testGeoip(db, logger),
    jwtSecret,
    totpKey: Buffer.from(config.API_TOTP_ENCRYPTION_KEY, 'hex'),
    secretsKey,
    sso,
    now,
  };
  const server = await buildServer(context);
  await server.ready();
  activeServer = server;

  return { server, context };
}

afterEach(async () => {
  await activeServer?.close();
  activeServer = undefined;
});

describe('camera live WebSocket security checks', () => {
  it('closes with WS_CLOSE_UNAUTHENTICATED when the mcp token belongs to a user with mustChangePassword', async () => {
    const { server, context } = await createCameraTestApp(
      databaseAnswering([{ id: USER_ID, mustChangePassword: true }]),
    );
    const token = await signAccessToken(
      {
        userId: USER_ID,
        sessionId: SESSION_ID,
        username: 'alice',
        role: 'member',
        permissions: [{ key: 'entity:read', scope: '*', effect: 'allow' }],
        mustChangePassword: true,
      },
      context.jwtSecret,
    );
    const socket = await server.injectWS('/api/v1/cameras/camera.front_door/live', {
      socket: new Socket(),
    });
    const closed = new Promise<number>((resolve) => {
      socket.once('close', (code: number) => {
        resolve(code);
      });
    });

    socket.send(JSON.stringify({ type: 'auth', token }));

    expect(await closed).toBe(WS_CLOSE_UNAUTHENTICATED);
    expect(context.wsRegistry.size).toBe(0);
  });

  it('registers authenticated sockets in wsRegistry, closes on closeUser, and unregisters on close', async () => {
    const { server, context } = await createCameraTestApp(databaseAnswering([]), true);
    let releaseOpen = (): void => undefined;

    if (context.bus !== undefined) {
      const gate = new Promise<void>((resolve) => {
        releaseOpen = resolve;
      });
      vi.spyOn(context.bus, 'request').mockImplementation(async () => {
        await gate;
        throw new Error('test cleanup');
      });
    }

    const token = await signAccessToken(
      {
        userId: USER_ID,
        sessionId: SESSION_ID,
        username: 'alice',
        role: 'member',
        permissions: [{ key: 'entity:read', scope: '*', effect: 'allow' }],
        mustChangePassword: false,
      },
      context.jwtSecret,
    );
    const socket = await server.injectWS('/api/v1/cameras/camera.front_door/live', {
      socket: new Socket(),
    });
    const closed = new Promise<number>((resolve) => {
      socket.once('close', (code: number) => {
        resolve(code);
      });
    });

    socket.send(JSON.stringify({ type: 'auth', token }));

    await vi.waitFor(() => {
      expect(context.wsRegistry.size).toBe(1);
    });

    context.wsRegistry.closeUser(USER_ID);
    expect(await closed).toBe(WS_CLOSE_TOKEN_EXPIRED);
    await vi.waitFor(() => {
      expect(context.wsRegistry.size).toBe(0);
    });
    releaseOpen();
  });
});
