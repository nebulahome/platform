/**
 * The accounts an integration signs in with, as `api` serves them (API.md, "Integrations").
 *
 * The hub runs the sign-in, a pairing flow of owner `account`, and keeps the accounts; this file
 * checks what the owner typed against what the vendor's `account.json` asks and seals its secrets
 * before they cross the bus. Its later steps are any flow's (`pairing.ts`). What is listed of an account is read here, from the registry, without what it
 * signed in with - `credentials` and `session` never leave the row.
 */
import { eq } from 'drizzle-orm';

import {
  accountSignOutReplySchema,
  busSubjects,
  ConflictError,
  HUB_ACCOUNT_SIGN_OUT_METHOD,
  HUB_SERVICE,
  NotFoundError,
  secretKeysOf,
  setupValueSchema,
  ValidationError,
  type AccountStatus,
  type ConnectionView,
  type IntegrationAccountView,
  type IntegrationVendor,
  type PairingStep,
} from '@nebulahome/contracts';
import { schema, sealSecrets, type Database } from '@nebulahome/db';

import { busOf, listCatalogue, type IntegrationsContext } from './integrations.js';
import { beginPairing } from './pairing.js';

/** How long signing out may take across the bus: the hub tells the cloud, a minute at most. */
const SIGN_OUT_TIMEOUT_MS = 65_000;

/**
 * Every account of every vendor, or of one, as the vendor's page lists them.
 *
 * @param db - The database.
 * @param vendorId - Only this vendor's, when given.
 * @returns The accounts, in the order they were made.
 */
export async function listAccountViews(
  db: Database,
  vendorId?: string,
): Promise<IntegrationAccountView[]> {
  const accounts = schema.registry.integrationAccounts;
  const query = db
    .select({
      vendorId: accounts.vendorId,
      id: accounts.id,
      label: accounts.label,
      status: accounts.status,
      lastError: accounts.lastError,
      connectedAt: accounts.connectedAt,
      updatedAt: accounts.updatedAt,
    })
    .from(accounts);
  const rows = await (vendorId === undefined
    ? query.orderBy(accounts.createdAt)
    : query.where(eq(accounts.vendorId, vendorId)).orderBy(accounts.createdAt));

  return rows.map((row) => ({ ...row, status: row.status as AccountStatus }));
}

/**
 * Refuses to add a device through a connection that requires an account nobody signed in to
 * (D29): an `optional` account only fills fields, and is never waited for.
 *
 * @param context - The request's collaborators.
 * @param vendor - The vendor.
 * @param connection - The connection the device is added through.
 * @returns Once it is known the connection needs no account, or the vendor has one signed in.
 * @throws {ConflictError} `needs-account`, when it requires one and none is signed in.
 */
export async function requireConnectionAccount(
  context: IntegrationsContext,
  vendor: IntegrationVendor,
  connection: ConnectionView,
): Promise<void> {
  if (connection.account !== 'required') {
    return;
  }

  const accounts = await listAccountViews(context.db, vendor.id);

  if (!accounts.some((account) => account.status === 'connected')) {
    throw new ConflictError(
      `Sign in to a ${vendor.account?.name ?? `${vendor.name} account`} first`,
      {
        details: { vendorId: vendor.id, reason: 'needs-account' },
      },
    );
  }
}

/**
 * The vendor, when it has an account.
 *
 * @param context - The request's collaborators.
 * @param vendorId - Which vendor.
 * @returns It, and what its account asks.
 * @throws {NotFoundError} When the hub has no such vendor, or it has no account.
 */
async function vendorWithAccount(
  context: IntegrationsContext,
  vendorId: string,
): Promise<IntegrationVendor & { readonly account: NonNullable<IntegrationVendor['account']> }> {
  const vendor = (await listCatalogue(context)).find((each) => each.id === vendorId);

  if (vendor?.account === null || vendor?.account === undefined) {
    throw new NotFoundError('No integration by that id has an account', {
      details: { vendorId },
    });
  }

  return { ...vendor, account: vendor.account };
}

/**
 * Starts signing in: checks what was typed, seals its secrets, and begins the hub's flow.
 *
 * @param context - The request's collaborators.
 * @param vendorId - Which vendor.
 * @param values - What the owner typed.
 * @returns The first step.
 * @throws {ValidationError} With one issue per field, when the values are not what is asked.
 */
export async function beginSignIn(
  context: IntegrationsContext,
  vendorId: string,
  values: Record<string, unknown>,
): Promise<PairingStep> {
  const vendor = await vendorWithAccount(context, vendorId);
  const group = vendor.account.fields;
  const checked = setupValueSchema(group, 'complete').safeParse(values);

  if (!checked.success) {
    throw new ValidationError('The sign-in is not what the account asks for', {
      details: {
        issues: checked.error.issues.map((issue) => ({
          path: ['values', ...issue.path.map(String)].join('.'),
          message: issue.message,
        })),
      },
    });
  }

  const sealed = sealSecrets(
    { ...group.constants, ...checked.data },
    secretKeysOf(group),
    context.secretsKey,
  );

  return beginPairing(context, {
    target: { owner: 'account', vendorId },
    values: sealed,
    fromAccount: {},
  });
}

/**
 * Forgets an account. Its devices stay, unreachable, until they are removed or the account is
 * signed in to again: removing them is the interface's to ask, one by one, as any removal is.
 *
 * @param context - The request's collaborators.
 * @param vendorId - Which vendor.
 * @param accountId - Which account.
 * @returns Whether it was there.
 */
export async function signOutAccount(
  context: IntegrationsContext,
  vendorId: string,
  accountId: string,
): Promise<boolean> {
  const reply = await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_ACCOUNT_SIGN_OUT_METHOD),
    { vendorId, accountId },
    accountSignOutReplySchema,
    { traceId: context.traceId, timeoutMs: SIGN_OUT_TIMEOUT_MS },
  );

  return reply.wasSignedIn;
}
