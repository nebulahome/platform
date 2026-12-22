/**
 * The automation engine and the scene engine in a running `core`, against a real broker and a
 * real database: a change wakes an automation, its command reaches the adapter, the change that
 * command produces is credited to the run, and every run leaves a row with its trace.
 *
 * Requires the development stack:
 *
 * ```
 * pnpm infra:up
 * pnpm db:migrate
 * ```
 */
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { Writable } from 'node:stream';

import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BusClient, connectBus, ulid, type BusConnection } from '@nebulahome/bus';
import {
  applySceneReplySchema,
  automationTestReplySchema,
  busSubjects,
  CORE_APPLY_SCENE_METHOD,
  CORE_SERVICE,
  CORE_SYNC_AUTOMATION_METHOD,
  CORE_TEST_AUTOMATION_BLOCK_METHOD,
  CORE_TRIGGER_AUTOMATION_METHOD,
  CORE_WEBHOOK_CALL_METHOD,
  parseEntityId,
  SUN_ELEVATION_ENTITY_ID,
  syncAutomationReplySchema,
  triggerAutomationReplySchema,
  webhookCallReplySchema,
  type AutomationDefinition,
  type AutomationTestTarget,
} from '@nebulahome/contracts';
import {
  createDatabase,
  schema,
  sealSecret,
  secretsKeyFrom,
  type DatabaseHandle,
} from '@nebulahome/db';
import { createLogger, type PlatformLogger } from '@nebulahome/logging';

import type { CoreConfig } from '@/config.js';
import { CoreService } from '@/service.js';

import { FakeAdapter } from './support/fake-adapter.js';
import { insertFixture, removeFixture, type Fixture } from './support/fixtures.js';

const NATS_URL = 'nats://localhost:4222';
const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

const suffix = ulid().toLowerCase().slice(0, 10);
const motion = parseEntityId(`binary_sensor.motion_${suffix}`);
const lamp = parseEntityId(`light.lamp_${suffix}`);
const relay = parseEntityId(`switch.relay_${suffix}`);

/** The webhook the HTTP request automation wakes on. */
const hookId = randomBytes(16).toString('hex');

/** The installation's key in these tests. */
const SECRETS_KEY = 'ab'.repeat(32);

/**
 * A logger that writes nowhere.
 *
 * @returns A logger bound to a discarding stream.
 */
function silentLogger(): PlatformLogger {
  return createLogger(
    { service: 'core-automations', version: '0.0.0', level: 'fatal' },
    new Writable({
      /**
       * Discards a chunk.
       *
       * @param chunk - Ignored.
       * @param encoding - Ignored.
       * @param callback - Called to accept the write.
       */
      write(chunk, encoding, callback): void {
        callback();
      },
    }),
  );
}

/**
 * Polls until a query returns rows that satisfy a predicate.
 *
 * @param query - The query.
 * @param predicate - What the rows must satisfy.
 * @param timeoutMs - How long to wait.
 * @returns The rows.
 */
async function until<TRow>(
  query: () => Promise<TRow[]>,
  predicate: (rows: TRow[]) => boolean,
  timeoutMs = 10_000,
): Promise<TRow[]> {
  const deadline = Date.now() + timeoutMs;
  let rows: TRow[] = [];

  while (Date.now() < deadline) {
    rows = await query();

    if (predicate(rows)) {
      return rows;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  return rows;
}

describe('automations in a running core', () => {
  let database: DatabaseHandle;

  /** What `core` works with, as the role it has in a house; `database`, the superuser, does the rest. */
  let asService: DatabaseHandle;
  let bus: BusConnection;
  let service: CoreService;
  let adapter: FakeAdapter;
  let caller: BusClient;
  let fixture: Fixture;
  let echo: Server;
  const echoed: { url: string; headers: IncomingHttpHeaders; body: string }[] = [];

  const packageId = `pkg-auto-${suffix}`;
  const ids: Record<string, string> = {};
  let sceneId = '';
  let halfSceneId = '';

  /**
   * Writes an automation row, as the API does.
   *
   * @param key - Its key.
   * @param definition - What it says.
   * @param mode - How it runs when woken while running; parallel lets it wake itself.
   * @returns Its id.
   */
  const insertAutomation = async (
    key: string,
    definition: AutomationDefinition,
    mode: 'single' | 'parallel' = 'single',
  ): Promise<string> => {
    const [row] = await database.db
      .insert(schema.registry.automations)
      .values({ key: `${key}_${suffix}`, name: key, definition, mode })
      .returning({ id: schema.registry.automations.id });

    if (row === undefined) {
      throw new Error(`Could not insert ${key}`);
    }

    ids[key] = row.id;

    return row.id;
  };

  /**
   * Reads one automation's runs.
   *
   * @param key - Which automation.
   * @returns Its run rows.
   */
  const runsOf = (key: string) =>
    database.db
      .select()
      .from(schema.history.automationRuns)
      .where(eq(schema.history.automationRuns.automationId, ids[key] ?? ''));

  beforeAll(async () => {
    database = createDatabase({
      connectionString: DATABASE_URL,
      applicationName: 'core-automations',
    });
    asService = createDatabase({
      connectionString: DATABASE_URL,
      applicationName: 'core-automations',
      role: 'nebula_core',
    });

    // Where the HTTP request action sends: answers 204 and remembers what it got.
    echo = createServer((request, response) => {
      let body = '';

      request.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8');
      });
      request.on('end', () => {
        echoed.push({ url: request.url ?? '', headers: request.headers, body });
        response.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) => {
      echo.listen(0, '127.0.0.1', resolve);
    });

    const address = echo.address();
    const echoPort = typeof address === 'object' && address !== null ? address.port : 0;

    fixture = await insertFixture(database.db, packageId, [
      { entityId: motion, name: 'Motion', capabilities: { sensor_binary: {} } },
      { entityId: lamp, name: 'Lamp', capabilities: { on_off: {} } },
      { entityId: relay, name: 'Relay', capabilities: { on_off: {} } },
    ]);

    await insertAutomation('lamp_on_motion', {
      triggers: [
        {
          type: 'entity',
          target: { kind: 'entity', entityId: motion },
          change: { kind: 'state', to: 'on' },
        },
      ],
      then: [
        {
          type: 'command',
          target: { kind: 'entity', entityId: lamp },
          onFailure: 'partial',
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
      ],
    });
    await insertAutomation('never_true', {
      triggers: [{ type: 'manual' }],
      if: [
        {
          type: 'entity',
          target: { kind: 'entity', entityId: lamp },
          members: 'all',
          match: { kind: 'state', states: ['unavailable'] },
        },
      ],
      then: [
        {
          type: 'command',
          target: { kind: 'entity', entityId: lamp },
          onFailure: 'partial',
          commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
        },
      ],
    });
    await insertAutomation(
      'toggles_itself',
      {
        triggers: [
          { type: 'manual' },
          {
            type: 'entity',
            target: { kind: 'entity', entityId: relay },
            change: { kind: 'state' },
          },
        ],
        then: [
          {
            type: 'command',
            target: { kind: 'entity', entityId: relay },
            onFailure: 'partial',
            commands: [{ capability: 'on_off', params: { command: 'toggle' } }],
          },
        ],
      },
      'parallel',
    );

    const [scene] = await database.db
      .insert(schema.registry.scenes)
      .values({
        key: `lamp_off_${suffix}`,
        name: 'Lamp off',
        members: [
          {
            target: { kind: 'entity', entityId: lamp },
            commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
          },
        ],
      })
      .returning({ id: schema.registry.scenes.id });

    sceneId = scene?.id ?? '';

    await insertAutomation('applies_scene', {
      triggers: [{ type: 'manual' }],
      then: [{ type: 'scene', sceneKey: `lamp_off_${suffix}` }],
    });
    const [halfScene] = await database.db
      .insert(schema.registry.scenes)
      .values({
        key: `half_${suffix}`,
        name: 'Half',
        members: [
          {
            target: { kind: 'entity', entityId: 'light.gone' },
            commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
          },
        ],
      })
      .returning({ id: schema.registry.scenes.id });

    halfSceneId = halfScene?.id ?? '';

    await insertAutomation('applies_half_scene', {
      triggers: [{ type: 'manual' }],
      then: [{ type: 'scene', sceneKey: `half_${suffix}` }],
    });
    await insertAutomation('names_missing', {
      triggers: [{ type: 'manual' }],
      then: [
        {
          type: 'command',
          target: { kind: 'entity', entityId: parseEntityId(`light.gone_${suffix}`) },
          onFailure: 'partial',
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
      ],
    });
    await insertAutomation('posts_on_webhook', {
      triggers: [{ type: 'webhook', hookId, method: 'POST', reach: 'local' }],
      then: [
        {
          type: 'http_request',
          method: 'POST',
          url: `http://127.0.0.1:${String(echoPort)}/house?motion={{ motion }}`,
          variables: { motion },
          headers: [
            {
              name: 'Authorization',
              value: sealSecret('Bearer kept', secretsKeyFrom(SECRETS_KEY)),
            },
          ],
          body: { kind: 'json', text: '{ "motion": {{ motion }} }' },
          timeoutMs: 5_000,
        },
      ],
    });
    await insertAutomation('skips_what_is_off', {
      triggers: [{ type: 'manual' }],
      then: [
        {
          type: 'command',
          target: { kind: 'entity', entityId: relay },
          onFailure: 'partial',
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
          isEnabled: false,
        },
        { type: 'wait_duration', durationMs: 1 },
      ],
    });

    bus = await connectBus({
      url: NATS_URL,
      name: 'core-automations',
      logger: silentLogger(),
      signal: AbortSignal.timeout(20_000),
    });

    adapter = new FakeAdapter({
      transport: bus.transport,
      packageId,
      logger: silentLogger(),
      entities: [
        { entityId: motion, state: { sensor_binary: { isOn: false } } },
        { entityId: lamp, state: { on_off: { isOn: false } } },
        { entityId: relay, state: { on_off: { isOn: false } } },
      ],
    });
    adapter.start();

    caller = new BusClient({
      transport: bus.transport,
      source: 'core-automations',
      logger: silentLogger(),
      requestTimeoutMs: 5000,
    });

    const config: CoreConfig = {
      NODE_ENV: 'test',
      LOG_LEVEL: 'fatal',
      NEBULA_VERSION: '0.0.0-dev',
      DATABASE_URL,
      NEBULA_DB_ROLES: 'per-service',
      NATS_URL,
      CORE_COMMAND_TIMEOUT_MS: 2000,
      CORE_UPDATE_WAIT_MS: 120_000,
      CORE_HISTORY_FLUSH_INTERVAL_MS: 100,
      CORE_HISTORY_BATCH_SIZE: 1,
      CORE_TELEMETRY_BATCH_SIZE: 100,
      CORE_SYSTEM_SAMPLE_INTERVAL_MS: 1000,
      CORE_SYSTEM_PUBLISH_INTERVAL_MS: 1000,
      CORE_NET_DEV_PATH: '/proc/net/dev',
      CORE_AUTOMATION_STARTUP_GRACE_MS: 0,
      NEBULA_SECRETS_KEY: SECRETS_KEY,
    };

    service = new CoreService({ config, db: asService.db, bus, logger: silentLogger() });
    await service.start();

    // Let the startup resynchronisation report every entity before anything changes.
    await until(
      () => Promise.resolve([service.registry.get(relay)]),
      (rows) => rows[0] !== undefined,
    );
  });

  afterAll(async () => {
    adapter.stop();
    await service.stop();
    await bus.close();

    const automationIds = Object.values(ids);

    await database.db
      .delete(schema.history.automationRuns)
      .where(inArray(schema.history.automationRuns.automationId, automationIds));
    await database.db
      .delete(schema.history.webhookCalls)
      .where(eq(schema.history.webhookCalls.hookId, hookId));
    echo.close();
    await database.db
      .delete(schema.registry.automations)
      .where(inArray(schema.registry.automations.id, automationIds));
    await database.db
      .delete(schema.registry.scenes)
      .where(inArray(schema.registry.scenes.id, [sceneId, halfSceneId]));
    await removeFixture(database.db, fixture);
    await asService.close();
    await database.close();
  });

  it('turns the lamp on when motion is seen, and credits the change to the run', async () => {
    adapter.report(motion, { sensor_binary: { isOn: true } });

    const runs = await until(
      () => runsOf('lamp_on_motion'),
      (rows) => rows.length > 0,
    );

    expect(adapter.received.some((command) => command.entityId === lamp)).toBe(true);
    expect(runs[0]).toMatchObject({ result: 'success', trigger: { kind: 'entity', to: 'on' } });
    expect((runs[0]?.trace as { type: string }[]).map((step) => step.type)).toEqual([
      'entity',
      'command',
    ]);

    const history = await until(
      () =>
        database.db
          .select()
          .from(schema.history.stateHistory)
          .where(eq(schema.history.stateHistory.entityId, fixture.rowIds.get(lamp) ?? '')),
      (rows) => rows.some((row) => row.contextType === 'automation'),
    );

    expect(history.find((row) => row.contextType === 'automation')?.contextId).toBe(runs[0]?.id);
  });

  it('runs on request, and records a run whose checks said no as skipped', async () => {
    const reply = await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_TRIGGER_AUTOMATION_METHOD),
      { automationId: ids['never_true'] },
      triggerAutomationReplySchema,
    );

    expect(reply.outcome).toBe('started');

    const runs = await until(
      () => runsOf('never_true'),
      (rows) => rows.length > 0,
    );

    expect(runs[0]).toMatchObject({ id: reply.runId, result: 'condition_not_met' });
  });

  it('stops an automation that keeps waking itself', async () => {
    await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_TRIGGER_AUTOMATION_METHOD),
      { automationId: ids['toggles_itself'] },
      triggerAutomationReplySchema,
    );

    const runs = await until(
      () => runsOf('toggles_itself'),
      (rows) => rows.some((row) => row.result === 'failed'),
    );
    const refused = runs.find((row) => row.result === 'failed');

    expect(refused?.error).toMatch(/waking itself/);
    expect(adapter.received.filter((command) => command.entityId === relay).length).toBeLessThan(6);
  });

  it('applies a scene from an automation, through the scene engine', async () => {
    await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_TRIGGER_AUTOMATION_METHOD),
      { automationId: ids['applies_scene'] },
      triggerAutomationReplySchema,
    );

    const runs = await until(
      () => runsOf('applies_scene'),
      (rows) => rows.length > 0,
    );

    expect(runs[0]).toMatchObject({ result: 'success' });
    expect(adapter.received.at(-1)).toMatchObject({
      entityId: lamp,
      command: { command: 'turn_off' },
    });

    const kept = await database.db
      .select()
      .from(schema.history.sceneRuns)
      .where(eq(schema.history.sceneRuns.sceneId, sceneId));

    expect(kept).toMatchObject([
      {
        result: 'applied',
        startedBy: { kind: 'automation', automationId: ids['applies_scene'] },
        entities: [{ entityId: lamp, member: lamp, result: 'ok' }],
      },
    ]);
  });

  it('applies a scene for the API, sending nothing to what may not be controlled', async () => {
    const before = adapter.received.length;
    const reply = await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_APPLY_SCENE_METHOD),
      {
        scene: { id: sceneId },
        mayControl: [],
        startedBy: { kind: 'manual' },
        context: { type: 'scene', id: sceneId },
        deadlineMs: 10_000,
      },
      applySceneReplySchema,
    );

    expect(reply.runId).not.toBeNull();
    expect(reply).toMatchObject({
      outcome: {
        result: 'failed',
        entities: [{ entityId: lamp, error: 'You may not control this entity' }],
      },
      sent: [],
    });
    expect(adapter.received).toHaveLength(before);
  });

  it('tries a member being edited, and keeps no record of it', async () => {
    const reply = await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_APPLY_SCENE_METHOD),
      {
        scene: {
          members: [
            {
              target: { kind: 'entity', entityId: lamp },
              commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
            },
            {
              target: { kind: 'entity', entityId: 'light.gone' },
              commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
            },
          ],
          only: [lamp],
        },
        mayControl: [lamp],
        startedBy: { kind: 'manual' },
        context: { type: 'user' },
        deadlineMs: 10_000,
      },
      applySceneReplySchema,
    );

    expect(reply).toMatchObject({
      runId: null,
      outcome: { result: 'applied' },
      sent: [{ entityId: lamp, capability: 'on_off', command: { command: 'turn_on' } }],
    });
  });

  it('refuses a run naming an entity the house does not have, and records why', async () => {
    const reply = await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_TRIGGER_AUTOMATION_METHOD),
      { automationId: ids['names_missing'] },
      triggerAutomationReplySchema,
    );

    expect(reply).toMatchObject({ runId: null, outcome: 'ignored' });
    expect(reply.reason).toContain(`light.gone_${suffix}`);

    const runs = await until(
      () => runsOf('names_missing'),
      (rows) => rows.length > 0,
    );

    expect(runs[0]).toMatchObject({ result: 'failed' });
    expect(runs[0]?.error).toMatch(/do not exist/);
  });

  it('does not apply a scene that names an entity the house does not have', async () => {
    await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_TRIGGER_AUTOMATION_METHOD),
      { automationId: ids['applies_half_scene'] },
      triggerAutomationReplySchema,
    );

    const runs = await until(
      () => runsOf('applies_half_scene'),
      (rows) => rows.length > 0,
    );

    expect(runs[0]).toMatchObject({ result: 'failed' });
    expect(runs[0]?.error).toMatch(/light\.gone/);
  });

  it('skips a block turned off, and records it so', async () => {
    const before = adapter.received.length;

    await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_TRIGGER_AUTOMATION_METHOD),
      { automationId: ids['skips_what_is_off'] },
      triggerAutomationReplySchema,
    );

    const runs = await until(
      () => runsOf('skips_what_is_off'),
      (rows) => rows.length > 0,
    );

    expect(runs[0]).toMatchObject({ result: 'success' });
    expect((runs[0]?.trace as { path: string; result: string }[])[1]).toMatchObject({
      path: 'then.0',
      result: 'skipped',
    });
    expect(adapter.received.slice(before).some((command) => command.entityId === relay)).toBe(
      false,
    );
  });

  /**
   * Tests one block, as the API asks on behalf of somebody.
   *
   * @param target - The block.
   * @returns What core found.
   */
  const test = (target: AutomationTestTarget) =>
    caller.request(
      busSubjects.service(CORE_SERVICE, CORE_TEST_AUTOMATION_BLOCK_METHOD),
      { testId: crypto.randomUUID(), userId: crypto.randomUUID(), target },
      automationTestReplySchema,
    );

  it('tests an action by running it now, on behalf of who asked', async () => {
    const reply = await test({
      kind: 'action',
      action: {
        type: 'command',
        target: { kind: 'entity', entityId: lamp },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        isEnabled: false,
      },
    });

    // Turned off in the editor, and tested all the same: that is often why it is tested.
    expect(reply).toMatchObject({ kind: 'action', result: 'ok', steps: [{ path: '0' }] });
    expect(adapter.received.at(-1)).toMatchObject({
      entityId: lamp,
      command: { command: 'turn_on' },
    });
  });

  it('tests a condition and a trigger without running anything', async () => {
    const condition = await test({
      kind: 'condition',
      condition: {
        type: 'entity',
        target: { kind: 'entity', entityId: lamp },
        members: 'all',
        match: { kind: 'state', states: ['on'] },
      },
    });
    const seven = await test({
      kind: 'trigger',
      trigger: { type: 'time', at: { kind: 'clock', time: '07:00' } },
    });
    const manual = await test({ kind: 'trigger', trigger: { type: 'manual' } });

    expect(condition).toMatchObject({ kind: 'condition', value: true });
    expect(seven).toMatchObject({ kind: 'trigger', matches: null });
    expect(seven.kind === 'trigger' && seven.nextAt).toBeInstanceOf(Date);
    expect(manual).toMatchObject({
      kind: 'trigger',
      problem: 'A manual trigger has nothing to test',
    });
  });

  it('has the sun entities exactly when the house has a position', async () => {
    const [house] = await database.db
      .select({ latitude: schema.registry.areas.latitude })
      .from(schema.registry.areas)
      .where(eq(schema.registry.areas.kind, 'house'));
    const sun = service.registry.get(parseEntityId(SUN_ELEVATION_ENTITY_ID));

    if (house?.latitude === null || house?.latitude === undefined) {
      expect(sun).toBeUndefined();
    } else {
      expect(sun?.state.sensor_numeric?.value).toBeTypeOf('number');
      expect(sun?.attributes).toHaveProperty('phase');
    }
  });

  it('answers a webhook call, sends the HTTP request it starts, and records the call', async () => {
    const call = {
      hookId,
      method: 'POST',
      path: `/api/hooks/${hookId}`,
      ip: '192.168.1.5',
      isLocal: true,
      userAgent: 'curl/8.5.0',
      headers: { authorization: '[hidden]' },
    };
    const reply = await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_WEBHOOK_CALL_METHOD),
      call,
      webhookCallReplySchema,
    );
    const wrongMethod = await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_WEBHOOK_CALL_METHOD),
      { ...call, method: 'GET' },
      webhookCallReplySchema,
    );
    const outside = await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_WEBHOOK_CALL_METHOD),
      { ...call, ip: '93.41.12.208', isLocal: false },
      webhookCallReplySchema,
    );

    expect(reply).toMatchObject({ status: 200, outcome: 'started' });
    expect(wrongMethod).toMatchObject({ status: 405, outcome: 'wrong_method', runId: null });
    expect(outside).toMatchObject({ status: 404, outcome: 'local_only', runId: null });

    const runs = await until(
      () => runsOf('posts_on_webhook'),
      (rows) => rows.length > 0,
    );

    expect(runs[0]).toMatchObject({ id: reply.runId, result: 'success' });
    expect(echoed[0]?.headers.authorization).toBe('Bearer kept');
    expect(echoed[0]?.url).toMatch(/^\/house\?motion=(true|false)$/u);
    expect(typeof (JSON.parse(echoed[0]?.body ?? '{}') as { motion?: unknown }).motion).toBe(
      'boolean',
    );

    const calls = await until(
      () =>
        database.db
          .select()
          .from(schema.history.webhookCalls)
          .where(eq(schema.history.webhookCalls.hookId, hookId)),
      (rows) => rows.length === 3,
    );

    expect(calls.map((row) => row.status).sort()).toEqual([200, 404, 405]);
    expect(calls.find((row) => row.status === 200)).toMatchObject({
      automationId: ids['posts_on_webhook'],
      runId: reply.runId,
      remoteIp: '192.168.1.5',
    });
  });

  it('takes in an edited automation, and lets a disabled one go', async () => {
    await database.db
      .update(schema.registry.automations)
      .set({ isEnabled: false })
      .where(eq(schema.registry.automations.id, ids['lamp_on_motion'] ?? ''));

    const reply = await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_AUTOMATION_METHOD),
      { automationId: ids['lamp_on_motion'] },
      syncAutomationReplySchema,
    );

    expect(reply).toEqual({ isLoaded: false, problems: [] });
  });
});
