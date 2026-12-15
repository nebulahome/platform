/**
 * Signing in to the accounts a vendor's devices are reached through (ARCHITECTURE.md 8.2).
 *
 * The vendor's bundle says what signing in asks (`account.json`) and ships the module that does
 * it. Signing in is a pairing flow (ROOT PLAN_INTEGRATIONS_V2.md §5.7): the pairing engine
 * (`pairing.ts`) keeps the flow and times its steps, and this service is what runs them - the
 * module's steps, through {@link AccountService.runner} - and keeps what comes of it.
 *
 * **An account signed in is kept** - the values typed, sealed by `api`, and the session the
 * cloud gave, sealed here - so a restart signs in with the session and does not ask the cloud,
 * and the owner, again. Its transport is handed it as an {@link AccountHandle}: a renewed session
 * is kept with `update`, and one the cloud refuses for good becomes `needs-sign-in` with
 * `needsSignIn`, which the account's card shows.
 *
 * Whatever changes an account - signed in, out, asked to sign in again - is announced
 * (`event.integration.changed`), and one signed in or out restarts the vendor's instances and
 * asks its listener to look now, so the devices on an account appear the moment it is connected.
 */
import type { BusClient, BusSubscription } from '@nebulahome/bus';
import {
  accountSignOutRequestSchema,
  accountsReplySchema,
  accountsRequestSchema,
  busSubjects,
  HUB_ACCOUNT_SIGN_OUT_METHOD,
  HUB_ACCOUNTS_METHOD,
  HUB_SERVICE,
  NotFoundError,
  ValidationError,
  type IntegrationAccountView,
  type IntegrationEvent,
  type JsonObject,
  type PairingStep,
} from '@nebulahome/contracts';
import { openSecrets } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';
import type {
  AccountFillRequest,
  AccountHandle,
  AccountModuleStep,
} from '@nebulahome/package-runtime';

import { accountViewOf, type AccountStore, type StoredAccount } from '../persistence/accounts.js';

import type { LoadedAccount, LoadedVendor } from './bundles.js';
import { STEP_TIMEOUT_MS, type OwnerStep, type PairingRunner } from './pairing.js';

/** What the service needs. */
export type AccountServiceOptions = {
  readonly client: BusClient;

  /** Where the accounts are kept. */
  readonly store: AccountStore;
  readonly logger: PlatformLogger;

  /** Opens what `api` sealed of what the owner typed. */
  readonly secretsKey: Buffer;

  /**
   * The vendors loaded, read when asked.
   *
   * @returns Every loaded vendor.
   */
  readonly vendors: () => readonly LoadedVendor[];

  /**
   * Called when an account signed in or out: the vendor's instances start again, its listener
   * looks now.
   *
   * @param vendorId - The vendor.
   * @returns Once it is done.
   */
  readonly onSignedInOrOut: (vendorId: string) => Promise<void>;
};

/** Runs sign-ins and keeps the accounts. */
export class AccountService {
  readonly #options: AccountServiceOptions;

  /**
   * Prepares the service without serving anything.
   *
   * @param options - Its collaborators.
   */
  public constructor(options: AccountServiceOptions) {
    this.#options = options;
  }

  /**
   * Serves the account subjects.
   *
   * @returns The subscriptions, to end on shutdown.
   */
  public serve(): BusSubscription[] {
    const { client } = this.#options;
    /**
     * The subject of one of the hub's account methods.
     *
     * @param method - The method.
     * @returns Its subject.
     */
    const subject = (method: string): string => busSubjects.service(HUB_SERVICE, method);

    return [
      client.serve(
        subject(HUB_ACCOUNT_SIGN_OUT_METHOD),
        accountSignOutRequestSchema,
        /**
         * Forgets an account.
         *
         * @param request - Which account of which vendor.
         * @returns Whether it was there.
         */
        async (request): Promise<{ wasSignedIn: boolean }> => ({
          wasSignedIn: await this.signOut(request.vendorId, request.accountId),
        }),
      ),
      client.serve(
        subject(HUB_ACCOUNTS_METHOD),
        accountsRequestSchema,
        /**
         * Lists a vendor's accounts.
         *
         * @param request - Which vendor.
         * @returns Its accounts.
         */
        async (request) => accountsReplySchema.parse({ items: await this.list(request.vendorId) }),
      ),
    ];
  }

  /**
   * A vendor's accounts, as the interface lists them.
   *
   * @param vendorId - The vendor.
   * @returns Its accounts.
   */
  public async list(vendorId: string): Promise<IntegrationAccountView[]> {
    return (await this.#load(vendorId)).map(accountViewOf);
  }

  /**
   * Every account of a vendor signed in to, as its listener is handed them.
   *
   * @param vendorId - The vendor.
   * @returns The accounts; those that need signing in again are left out.
   */
  public async handlesOf(vendorId: string): Promise<AccountHandle[]> {
    return (await this.#load(vendorId))
      .filter((account) => account.status === 'connected')
      .map((account) => this.#handleOf(account));
  }

  /**
   * One account, as a transport is handed it.
   *
   * @param vendorId - The vendor.
   * @param accountId - The account.
   * @returns It, or undefined when there is no such account.
   */
  public async handleFor(vendorId: string, accountId: string): Promise<AccountHandle | undefined> {
    const account = (await this.#load(vendorId)).find((each) => each.id === accountId);

    return account === undefined ? undefined : this.#handleOf(account);
  }

  /**
   * Forgets an account, telling its cloud when the module can.
   *
   * @param vendorId - The vendor.
   * @param accountId - The account.
   * @returns Whether it was there.
   */
  public async signOut(vendorId: string, accountId: string): Promise<boolean> {
    const stored = (await this.#load(vendorId)).find((each) => each.id === accountId);

    if (stored === undefined) {
      return false;
    }

    const signOut = this.#vendorOf(vendorId)?.account?.module.signOut;

    if (signOut !== undefined) {
      try {
        await signOut(stored.session, { signal: AbortSignal.timeout(STEP_TIMEOUT_MS) });
      } catch (error: unknown) {
        // Forgotten here all the same: the cloud's token lapses on its own.
        this.#options.logger.warn(
          { err: error, vendor: vendorId },
          'Signing out at the cloud failed',
        );
      }
    }

    const wasThere = await this.#options.store.delete(vendorId, accountId);

    this.#announce(vendorId);
    await this.#options.onSignedInOrOut(vendorId);

    return wasThere;
  }

  /**
   * What runs a sign-in to one of a vendor's accounts, for the pairing engine: the module's
   * `signIn`, `answer` and `poll`. Once it connects, the account is kept - what the owner typed in
   * the form, sealed, and the session the cloud gave - announced, and the vendor started again so
   * its listener looks for the account's devices now. A sign-in that failed adds nothing anyway.
   *
   * @param vendorId - The vendor.
   * @returns The runner.
   * @throws {NotFoundError} When the vendor is not loaded or has no account.
   */
  public runner(vendorId: string): PairingRunner {
    const { module, declaration } = this.#accountOf(vendorId);
    const { poll } = module;
    // The form's own fields: a code the cloud emailed was good once and is not kept.
    const typed = new Set(declaration.fields.fields.map((field) => field.key));

    /**
     * Turns what the module answered into the engine's step.
     *
     * @param step - What the module answered.
     * @returns The step.
     */
    const ownerStep = (step: AccountModuleStep): OwnerStep => {
      switch (step.kind) {
        case 'connected': {
          return {
            kind: 'connected',

            /**
             * Keeps the account, with what was typed in the form.
             *
             * @param values - What was typed and answered, sealed.
             * @returns The last step: the account.
             */
            finish: async (values: JsonObject): Promise<PairingStep> =>
              this.#signedIn(
                vendorId,
                Object.fromEntries(Object.entries(values).filter(([key]) => typed.has(key))),
                step,
              ),
          };
        }

        case 'failed': {
          return { ...step, canAddAnyway: false };
        }

        default: {
          return step;
        }
      }
    };

    return {
      vendorId,
      canAddAnywayOnError: false,

      /**
       * Signs in with what the owner typed.
       *
       * @param values - The form, opened.
       * @param signal - Ends the step.
       * @returns Where it stands.
       */
      begin: async (values, signal) => ownerStep(await module.signIn(values, { signal })),

      /**
       * Carries the sign-in on after a question.
       *
       * @param pending - What the module kept.
       * @param answers - The answers, opened.
       * @param signal - Ends the step.
       * @param action - The action pressed instead of answering.
       * @returns Where it stands.
       */
      answer: async (pending, answers, signal, action) =>
        ownerStep(
          await module.answer(pending, answers, {
            signal,
            ...(action === undefined ? {} : { action }),
          }),
        ),
      ...(poll === undefined
        ? {}
        : {
            /**
             * Asks whether the owner approved on the cloud's page.
             *
             * @param pending - What the module kept.
             * @param signal - Ends the step.
             * @returns Where it stands.
             */
            poll: async (pending: JsonObject, signal: AbortSignal) =>
              ownerStep(await poll(pending, { signal })),
          }),
    };
  }

  /**
   * What fills a connection's field from one of a vendor's accounts (`fromAccount`, §5.6): the
   * account module's `fill`, handed the account's session - a device's local key the cloud knows.
   *
   * @param vendorId - The vendor.
   * @param accountId - The account the owner chose.
   * @returns The filler: the value, or null when the account has none for the field.
   * @throws {NotFoundError} When the vendor has no account, or not that one.
   * @throws {ValidationError} When the vendor's account fills no field.
   */
  public async filler(
    vendorId: string,
    accountId: string,
  ): Promise<(request: AccountFillRequest, signal: AbortSignal) => Promise<string | null>> {
    const { fill } = this.#accountOf(vendorId).module;

    if (fill === undefined) {
      throw new ValidationError("This integration's account fills no field", {
        details: { vendorId },
      });
    }

    const account = (await this.#load(vendorId)).find((each) => each.id === accountId);

    if (account === undefined) {
      throw new NotFoundError('No such account of this integration', {
        details: { vendorId, accountId },
      });
    }

    return async (request, signal) => fill(request, account.session, { signal });
  }

  /**
   * Keeps an account the module signed in to, and says so.
   *
   * @param vendorId - The vendor.
   * @param credentials - What the owner typed in the form, sealed.
   * @param step - What the module connected with.
   * @returns The last step: the account.
   */
  async #signedIn(
    vendorId: string,
    credentials: JsonObject,
    step: Extract<AccountModuleStep, { kind: 'connected' }>,
  ): Promise<PairingStep> {
    const stored = await this.#options.store.saveSignedIn({
      vendorId,
      id: step.identity.id,
      label: step.identity.label,
      credentials,
      session: step.session,
    });

    this.#announce(vendorId);
    await this.#options.onSignedInOrOut(vendorId);

    return { kind: 'connected', result: { type: 'account', account: accountViewOf(stored) } };
  }

  /**
   * A loaded vendor.
   *
   * @param vendorId - Which.
   * @returns It, or undefined.
   */
  #vendorOf(vendorId: string): LoadedVendor | undefined {
    return this.#options.vendors().find((vendor) => vendor.manifest.id === vendorId);
  }

  /**
   * A loaded vendor's account.
   *
   * @param vendorId - Which vendor.
   * @returns Its account.
   * @throws {NotFoundError} When the vendor is not loaded, or has no account.
   */
  #accountOf(vendorId: string): LoadedAccount {
    const account = this.#vendorOf(vendorId)?.account;

    if (account === undefined) {
      throw new NotFoundError('No loaded integration has that account', {
        details: { vendorId },
      });
    }

    return account;
  }

  /**
   * Reads a vendor's accounts.
   *
   * @param vendorId - The vendor.
   * @returns Them, secrets opened.
   */
  async #load(vendorId: string): Promise<StoredAccount[]> {
    return this.#options.store.load(vendorId);
  }

  /**
   * One account, as its transport and listener are handed it.
   *
   * @param account - The account.
   * @returns The handle.
   */
  #handleOf(account: StoredAccount): AccountHandle {
    const { store, logger } = this.#options;

    return {
      id: account.id,
      label: account.label,
      status: account.status,
      credentials: openSecrets(account.credentials, this.#options.secretsKey),
      session: account.session,

      /**
       * Keeps a renewed session.
       *
       * @param session - The new session.
       * @returns Once it is stored.
       */
      update: async (session: JsonObject): Promise<void> => {
        await store.saveSession(account.vendorId, account.id, session);

        if (account.status !== 'connected') {
          await store.saveStatus(account.vendorId, account.id, 'connected', null);
          this.#announce(account.vendorId);
        }
      },

      /**
       * Says the owner must sign in again, and why.
       *
       * @param message - Why, for the account's card.
       * @returns Once it is recorded.
       */
      needsSignIn: async (message: string): Promise<void> => {
        logger.warn({ vendor: account.vendorId }, message);

        if (await store.saveStatus(account.vendorId, account.id, 'needs-sign-in', message)) {
          this.#announce(account.vendorId);
        }
      },
    };
  }

  /**
   * Says a vendor's accounts changed, for its page.
   *
   * @param vendorId - The vendor.
   */
  #announce(vendorId: string): void {
    const payload: IntegrationEvent = { vendorId };

    this.#options.client.publish(busSubjects.integrationEvent(), payload);
  }
}
