import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import {
  busSubjects,
  HUB_PAIRING_BEGIN_METHOD,
  HUB_SERVICE,
  pairingStepSchema,
  type AccountStatus,
  type PairingStep,
} from '@nebulahome/contracts';
import { sealSecrets, secretsKeyFrom } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';
import {
  accountDeclarationSchema,
  type AccountModule,
  type AccountModuleStep,
} from '@nebulahome/package-runtime';

import type { AccountStore, StoredAccount } from '../persistence/accounts.js';

import { AccountService } from './accounts.js';
import type { LoadedVendor } from './bundles.js';
import { PairingService } from './pairing.js';

/** The installation's key, as the tests seal with it. */
const KEY = secretsKeyFrom('0'.repeat(64));

/** What the owner types, as `api` sends it: the password sealed. */
const TYPED = sealSecrets(
  { email: 'owner@example.com', password: 'hunter2', country: 'IT' },
  ['password'],
  KEY,
);

/**
 * A cloud that emails a code the first time, and takes `123456`.
 *
 * @param seen - Where each call is written down.
 * @returns The module.
 */
function emailingCloud(seen: string[]): AccountModule {
  return {
    signIn: async (values): Promise<AccountModuleStep> => {
      seen.push(`signIn ${JSON.stringify(values['password'])}`);

      return Promise.resolve({
        kind: 'ask',
        message: 'The cloud emailed a code to o…@example.com',
        fields: [{ key: 'code', type: 'text', label: 'Code', isRequired: true, maxLength: 16 }],
        pending: { email: values['email'] ?? null },
      });
    },
    answer: async (pending, answers): Promise<AccountModuleStep> => {
      seen.push(`answer ${JSON.stringify(answers['code'])}`);

      return Promise.resolve(
        answers['code'] === '123456'
          ? {
              kind: 'connected',
              identity: {
                id: 'uid-42',
                label: typeof pending['email'] === 'string' ? pending['email'] : '?',
              },
              session: { token: 'secret-token' },
            }
          : { kind: 'failed', message: 'The code was not taken', field: 'code' },
      );
    },
    signOut: async (session): Promise<void> => {
      seen.push(`signOut ${JSON.stringify(session['token'])}`);

      return Promise.resolve();
    },
    fill: async (request, session) =>
      Promise.resolve(
        request.field.key === 'accessCode' && session['token'] === 'secret-token'
          ? 'K3Y-0F-7H3-PR1N73R'
          : null,
      ),
  };
}

/**
 * A store in memory.
 *
 * @returns The store, and what it holds.
 */
function memoryStore(): { store: AccountStore; rows: Map<string, StoredAccount> } {
  const rows = new Map<string, StoredAccount>();
  const keyOf = (vendorId: string, id: string): string => `${vendorId}/${id}`;

  return {
    rows,
    store: {
      load: async (vendorId) =>
        Promise.resolve([...rows.values()].filter((row) => row.vendorId === vendorId)),
      saveSignedIn: async (account) => {
        const row: StoredAccount = {
          ...account,
          status: 'connected',
          lastError: null,
          connectedAt: new Date(),
          updatedAt: new Date(),
        };

        rows.set(keyOf(account.vendorId, account.id), row);

        return Promise.resolve(row);
      },
      saveSession: async (vendorId, id, session) => {
        const row = rows.get(keyOf(vendorId, id));

        if (row !== undefined) {
          rows.set(keyOf(vendorId, id), { ...row, session });
        }

        return Promise.resolve();
      },
      saveStatus: async (vendorId, id, status: AccountStatus, lastError) => {
        const row = rows.get(keyOf(vendorId, id));

        if (row !== undefined) {
          rows.set(keyOf(vendorId, id), { ...row, status, lastError });
        }

        return Promise.resolve(row !== undefined);
      },
      delete: async (vendorId, id) => Promise.resolve(rows.delete(keyOf(vendorId, id))),
    },
  };
}

/**
 * A service over a fake bus, one vendor with an account, its sign-ins run by the pairing engine.
 *
 * @param module - How the vendor signs in.
 * @returns The service, the engine and what to look at.
 */
function harness(module: AccountModule) {
  const transport = new FakeTransport();
  const logger = createLogger({ service: 'hub', version: '0.0.0', level: 'fatal' });
  const client = new BusClient({ transport, source: 'hub', logger, requestTimeoutMs: 500 });
  const caller = new BusClient({ transport, source: 'api', logger, requestTimeoutMs: 500 });
  const { store, rows } = memoryStore();
  const changed: string[] = [];
  const vendor = {
    manifest: { id: 'acme' },
    account: {
      declaration: accountDeclarationSchema.parse({
        name: 'Acme account',
        fields: {
          fields: [
            { key: 'email', type: 'text', label: 'Email', isRequired: true },
            { key: 'password', type: 'secret', label: 'Password', isRequired: true },
            { key: 'country', type: 'text', label: 'Country' },
          ],
        },
        identity: 'email',
        module: './cloud/sign-in.js',
      }),
      module,
    },
  } as unknown as LoadedVendor;
  const service = new AccountService({
    client,
    store,
    logger,
    secretsKey: KEY,
    vendors: () => [vendor],
    onSignedInOrOut: async (vendorId) => {
      changed.push(vendorId);

      return Promise.resolve();
    },
  });
  const pairing = new PairingService({
    client,
    logger,
    secretsKey: KEY,
    resolve: async (target) =>
      Promise.resolve(service.runner('vendorId' in target ? target.vendorId : '')),
  });

  /**
   * Signs in to acme's account with what the owner typed.
   *
   * @returns The first step.
   */
  const begin = async (): Promise<PairingStep> =>
    pairing.begin({
      target: { owner: 'account', vendorId: 'acme' },
      values: TYPED,
      fromAccount: {},
    });

  return { service, pairing, begin, caller, transport, rows, changed };
}

/**
 * Signs in to acme's account with the emailed code.
 *
 * @param signIn - The harness.
 * @returns Once the account is kept.
 */
async function signedIn(signIn: ReturnType<typeof harness>): Promise<void> {
  const first = await signIn.begin();

  if (first.kind !== 'ask') {
    throw new Error('not asked');
  }

  await signIn.pairing.answer(first.flowId, { code: '123456' });
}

describe('AccountService', () => {
  it('asks for the emailed code, then keeps the account it signed in to', async () => {
    const seen: string[] = [];
    const { begin, pairing, rows, changed, transport } = harness(emailingCloud(seen));

    const first = await begin();

    // The module is handed the password opened, never the sealed marker.
    expect(seen).toEqual(['signIn "hunter2"']);
    expect(first).toMatchObject({ kind: 'ask', fields: [{ key: 'code' }] });

    if (first.kind !== 'ask') {
      throw new Error('not asked');
    }

    const done = await pairing.answer(first.flowId, { code: '123456' });

    expect(done).toMatchObject({
      kind: 'connected',
      result: {
        type: 'account',
        account: {
          vendorId: 'acme',
          id: 'uid-42',
          label: 'owner@example.com',
          status: 'connected',
        },
      },
    });
    // What was typed in the form is kept as `api` sealed it - the emailed code is not - and the
    // session beside it.
    expect(rows.get('acme/uid-42')?.credentials).toEqual(TYPED);
    expect(rows.get('acme/uid-42')?.session).toEqual({ token: 'secret-token' });
    expect(changed).toEqual(['acme']);
    expect(transport.published.map((each) => each.subject)).toContain(
      busSubjects.integrationEvent(),
    );
  });

  it('says a wrong code failed, naming the field, and adds nothing anyway', async () => {
    const { begin, pairing } = harness(emailingCloud([]));
    const first = await begin();

    if (first.kind !== 'ask') {
      throw new Error('not asked');
    }

    expect(await pairing.answer(first.flowId, { code: 'wrong' })).toEqual({
      kind: 'failed',
      message: 'The code was not taken',
      field: 'code',
      canAddAnyway: false,
    });
  });

  it('turns a module that throws into a failed step, in its words', async () => {
    const { begin } = harness({
      signIn: async () => Promise.reject(new Error('The cloud is away')),
      answer: async () => Promise.reject(new Error('unused')),
    });

    expect(await begin()).toEqual({
      kind: 'failed',
      message: 'The cloud is away',
      canAddAnyway: false,
    });
  });

  it('refuses a vendor without an account', () => {
    const { service } = harness(emailingCloud([]));

    expect(() => service.runner('nobody')).toThrow('No loaded integration has that account');
  });

  it('hands a transport the account, renews its session and marks it for signing in again', async () => {
    const signIn = harness(emailingCloud([]));
    const { service, rows } = signIn;

    await signedIn(signIn);

    const handle = await service.handleFor('acme', 'uid-42');

    expect(handle?.credentials['password']).toBe('hunter2');
    expect(handle?.session).toEqual({ token: 'secret-token' });

    await handle?.update({ token: 'renewed' });
    expect(rows.get('acme/uid-42')?.session).toEqual({ token: 'renewed' });

    await handle?.needsSignIn('The cloud wants a new code');
    expect(rows.get('acme/uid-42')).toMatchObject({
      status: 'needs-sign-in',
      lastError: 'The cloud wants a new code',
    });
    // One that needs signing in again is not handed to the listener.
    expect(await service.handlesOf('acme')).toEqual([]);
  });

  it('fills a connection field from an account with its session', async () => {
    const signIn = harness(emailingCloud([]));
    const field = {
      key: 'accessCode',
      type: 'secret',
      label: 'Access code',
      isRequired: true,
      maxLength: 64,
    } as const;

    await signedIn(signIn);

    const fill = await signIn.service.filler('acme', 'uid-42');
    const signal = AbortSignal.timeout(1000);

    expect(await fill({ connectionId: 'lan', field }, signal)).toBe('K3Y-0F-7H3-PR1N73R');
    expect(await fill({ connectionId: 'lan', field: { ...field, key: 'other' } }, signal)).toBe(
      null,
    );
    await expect(signIn.service.filler('acme', 'nobody')).rejects.toThrow('No such account');
  });

  it('signs out at the cloud, forgets the account, and starts the vendor again', async () => {
    const seen: string[] = [];
    const signIn = harness(emailingCloud(seen));
    const { service, rows, changed } = signIn;

    await signedIn(signIn);

    expect(await service.signOut('acme', 'uid-42')).toBe(true);
    expect(seen).toContain('signOut "secret-token"');
    expect(rows.size).toBe(0);
    expect(changed).toEqual(['acme', 'acme']);
    expect(await service.signOut('acme', 'uid-42')).toBe(false);
  });

  it('signs in over the bus, as a pairing flow', async () => {
    const { service, pairing, caller } = harness(emailingCloud([]));
    const subscriptions = [...service.serve(), ...pairing.serve()];

    const step = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_PAIRING_BEGIN_METHOD),
      { target: { owner: 'account', vendorId: 'acme' }, values: TYPED },
      pairingStepSchema,
    );

    expect(step.kind).toBe('ask');

    await expect(
      caller.request(
        busSubjects.service(HUB_SERVICE, HUB_PAIRING_BEGIN_METHOD),
        { target: { owner: 'account', vendorId: 'nobody' }, values: {} },
        z.unknown(),
      ),
    ).rejects.toThrow();

    for (const subscription of subscriptions) {
      subscription.unsubscribe();
    }
  });
});
