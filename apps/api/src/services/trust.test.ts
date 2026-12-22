/**
 * Trusting a publisher: each case of the rule (ROOT PLAN_INTEGRATIONS_V2.md §5.12), for an
 * integration against the hub's catalogue and for a package against the packet-manager's list,
 * with the packet-manager's facts of the release standing in.
 */
import { describe, expect, it } from 'vitest';

import {
  busSubjects,
  ConflictError,
  PACKET_MANAGER_METHODS,
  PACKET_MANAGER_SERVICE,
  type IntegrationVendor,
  type PackageReleaseFactsReply,
  type ReleaseFacts,
} from '@nebulahome/contracts';

import type { IntegrationsContext } from './integrations.js';
import { assertIntegrationTrusted, assertPackageTrusted, trustReasons } from './trust.js';

/** A release of a publisher that is not official, with code and no card. */
const CODE: ReleaseFacts = { version: '2.0.0', isOfficial: false, hasCode: true, cards: [] };

/**
 * A request's collaborators: the packet-manager answers the release's facts and its package list,
 * and the hub's catalogue is the vendors given.
 *
 * @param facts - What the release holds.
 * @param installed - What runs now: a vendor of the catalogue, or a package of the list.
 * @param others - What goes in with a package.
 * @returns The context, and what the packet-manager was asked.
 */
function contextOf(
  facts: ReleaseFacts,
  installed: { hasCode: boolean; cards: string[] } | null,
  others: PackageReleaseFactsReply['others'] = [],
): { context: IntegrationsContext; asked: unknown[] } {
  const asked: unknown[] = [];
  const subject = (method: string): string => busSubjects.service(PACKET_MANAGER_SERVICE, method);
  const vendors =
    installed === null
      ? []
      : [
          {
            id: 'acme',
            name: 'Acme',
            hasCode: installed.hasCode,
            cards: installed.cards.map((id) => ({ id })),
          } as unknown as IntegrationVendor,
        ];
  const context = {
    traceId: 'trace',
    catalogue: async () => Promise.resolve(vendors),
    bus: {
      request: async (
        to: string,
        body: unknown,
        schema: { parse: (value: unknown) => unknown },
      ) => {
        asked.push(body);

        // The list as far as trust reads it: a whole installed package is not the point here.
        if (to === subject(PACKET_MANAGER_METHODS.packageList)) {
          return Promise.resolve({
            items:
              installed === null
                ? []
                : [
                    {
                      id: 'acme',
                      name: 'Acme',
                      runtime: installed.hasCode ? 'node' : 'none',
                      ui:
                        installed.cards.length === 0
                          ? null
                          : { cards: installed.cards.map((id) => ({ id })) },
                    },
                  ],
          });
        }

        return Promise.resolve(schema.parse({ ...facts, others }));
      },
    },
  } as unknown as IntegrationsContext;

  return { context, asked };
}

/**
 * The reasons an install was refused for, or none when it went ahead.
 *
 * @param check - The check.
 * @returns Its `trust-required` reasons; null when it passed.
 */
async function refusal(check: Promise<void>): Promise<unknown> {
  try {
    await check;

    return null;
  } catch (error: unknown) {
    if (error instanceof ConflictError && error.details['reason'] === 'trust-required') {
      return error.details['reasons'];
    }

    throw error;
  }
}

describe('trustReasons', () => {
  it('asks nothing of an official release, nor of one without code', () => {
    expect(trustReasons({ ...CODE, isOfficial: true, cards: ['duo'] }, null)).toEqual([]);
    expect(trustReasons({ ...CODE, hasCode: false }, null)).toEqual([]);
  });

  it('asks for code where there was none, and for each card not drawn before', () => {
    expect(trustReasons({ ...CODE, cards: ['duo'] }, null)).toEqual(['code', 'cards']);
    expect(trustReasons(CODE, { hasCode: false, cards: [] })).toEqual(['code']);
    expect(trustReasons({ ...CODE, cards: ['duo'] }, { hasCode: true, cards: [] })).toEqual([
      'cards',
    ]);
    expect(trustReasons({ ...CODE, cards: ['duo'] }, { hasCode: true, cards: ['duo'] })).toEqual(
      [],
    );
  });
});

describe('assertIntegrationTrusted', () => {
  it('installs an official release without asking', async () => {
    const { context, asked } = contextOf({ ...CODE, isOfficial: true }, null);

    expect(await refusal(assertIntegrationTrusted(context, 'acme', '2.0.0', false))).toBeNull();
    expect(asked).toEqual([{ vendorId: 'acme', version: '2.0.0' }]);
  });

  it('refuses a new install of code that is not official', async () => {
    const { context } = contextOf(CODE, null);

    expect(await refusal(assertIntegrationTrusted(context, 'acme', undefined, false))).toEqual([
      'code',
    ]);
  });

  it('refuses an update that brings code to a declarative integration', async () => {
    const { context } = contextOf(CODE, { hasCode: false, cards: [] });

    expect(await refusal(assertIntegrationTrusted(context, 'acme', undefined, false))).toEqual([
      'code',
    ]);
  });

  it('refuses an update that adds a card, and not one that keeps the cards there were', async () => {
    const adding = contextOf(
      { ...CODE, cards: ['duo', 'trio'] },
      { hasCode: true, cards: ['duo'] },
    );
    const keeping = contextOf({ ...CODE, cards: ['duo'] }, { hasCode: true, cards: ['duo'] });

    expect(
      await refusal(assertIntegrationTrusted(adding.context, 'acme', undefined, false)),
    ).toEqual(['cards']);
    expect(
      await refusal(assertIntegrationTrusted(keeping.context, 'acme', undefined, false)),
    ).toBeNull();
  });

  it('installs what needs trust once the owner gives it', async () => {
    const { context } = contextOf({ ...CODE, cards: ['duo'] }, null);

    expect(await refusal(assertIntegrationTrusted(context, 'acme', undefined, true))).toBeNull();
  });
});

describe('assertPackageTrusted', () => {
  it('refuses a new package with code, and installs it trusted', async () => {
    const { context, asked } = contextOf(CODE, null);

    expect(
      await refusal(assertPackageTrusted(context, 'acme', { isUpdate: false }, false)),
    ).toEqual(['code']);
    expect(asked).toContainEqual({ packageId: 'acme', isUpdate: false });
    expect(
      await refusal(assertPackageTrusted(context, 'acme', { isUpdate: false }, true)),
    ).toBeNull();
  });

  it('refuses an update that adds a card, and lets one through that adds none', async () => {
    const adding = contextOf({ ...CODE, cards: ['now'] }, { hasCode: true, cards: [] });
    const same = contextOf(CODE, { hasCode: true, cards: [] });

    expect(
      await refusal(assertPackageTrusted(adding.context, 'acme', { isUpdate: true }, false)),
    ).toEqual(['cards']);
    expect(
      await refusal(assertPackageTrusted(same.context, 'acme', { isUpdate: true }, false)),
    ).toBeNull();
  });

  it('asks once for what goes in with it, and names whose code it is', async () => {
    const maps = { ...CODE, id: 'maps', name: 'Maps' };
    const official = { ...CODE, isOfficial: true, id: 'charts', name: 'Charts' };
    const own = contextOf(CODE, null, [maps, official]);
    const only = contextOf({ ...CODE, isOfficial: true }, null, [maps]);

    await expect(
      assertPackageTrusted(own.context, 'acme', { isUpdate: false }, false),
    ).rejects.toMatchObject({
      details: {
        reasons: ['code'],
        packages: [
          { id: 'acme', name: 'acme' },
          { id: 'maps', name: 'Maps' },
        ],
      },
    });
    // Official itself, it still brings in code nobody reviewed.
    await expect(
      assertPackageTrusted(only.context, 'acme', { isUpdate: false }, false),
    ).rejects.toMatchObject({ details: { packages: [{ id: 'maps', name: 'Maps' }] } });
    expect(
      await refusal(assertPackageTrusted(only.context, 'acme', { isUpdate: false }, true)),
    ).toBeNull();
  });

  it('installs an official package without asking', async () => {
    const { context } = contextOf({ ...CODE, isOfficial: true, cards: ['now'] }, null);

    expect(
      await refusal(assertPackageTrusted(context, 'acme', { isUpdate: false }, false)),
    ).toBeNull();
  });
});
