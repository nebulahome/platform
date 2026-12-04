/**
 * A package's dashboard card: drawn by the package while it runs, inside its own scoped element,
 * with its hooks speaking for it; and, when it cannot be drawn, a card that says whose it is and
 * why.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiPackage, DashboardExtensionCard } from '@nebulahome/contracts';
import { usePackage, type CardProps } from '@nebulahome/package-sdk/ui';

import { useSession } from '@/auth/session-store';
import type * as PackagesApi from '@/packages/api';
import { fetchPackages } from '@/packages/api';
import { importModule } from '@/packages/import-module';
import { aPackage } from '@/testing/package-fixtures';

import { PackageCard, packageCardOptionsOf, packageCardSizeOf } from './package-card';

vi.mock('@/packages/import-module', () => ({ importModule: vi.fn() }));
vi.mock('@/packages/api', async (original) => ({
  ...(await original<typeof PackagesApi>()),
  fetchPackages: vi.fn(),
}));

/** The broker's card, as a layout keeps it. */
const CARD: DashboardExtensionCard = {
  id: 'card-1',
  type: 'extension',
  x: 0,
  y: 0,
  w: 2,
  h: 2,
  source: { kind: 'package', id: 'mqtt' },
  cardId: 'broker',
  title: null,
  options: { topic: 'zigbee2mqtt/#' },
};

/**
 * The broker's card, as the package draws it: whose hooks it reaches, and what it was given.
 *
 * @param props - What the interface draws it with.
 * @returns The card's inside.
 */
function BrokerCard(props: CardProps) {
  const found = usePackage();
  const topic = props.options['topic'];

  return (
    <p>
      {found.name} {props.name} {props.size} {typeof topic === 'string' ? topic : ''}
      {props.isEditing ? ' editing' : ''}
    </p>
  );
}

/**
 * A card that throws.
 *
 * @throws {Error} Always.
 */
function BrokenCard(): never {
  throw new Error('the broker is on fire');
}

/**
 * Signs somebody in who may do what is given.
 *
 * @param permissions - Their permissions.
 */
function signIn(permissions: readonly string[]): void {
  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia Carli',
      role: 'member',
      permissions: permissions.map((key) => ({ key, scope: '*', effect: 'allow' as const })),
      avatarUrl: null,
      locale: 'it',
      houseLocale: 'en',
      timezone: 'Europe/Rome',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
    },
  });
}

/**
 * Draws the card over the packages given.
 *
 * @param packages - What is installed.
 * @param card - The card.
 * @param isEditing - Whether the dashboard is being edited.
 */
function renderCard(
  packages: ApiPackage[],
  card: DashboardExtensionCard = CARD,
  isEditing = false,
): void {
  vi.mocked(fetchPackages).mockResolvedValue(packages);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PackageCard card={card} isEditing={isEditing} />
    </QueryClientProvider>,
  );
}

/**
 * A package's entry, as the SDK's build generates it, with the cards given.
 *
 * @param cards - The cards' components, by id.
 * @returns What its module exports.
 */
function entryWith(cards: Record<string, unknown>): Record<string, unknown> {
  return {
    default: {
      kind: 'nebula.ui',
      contract: '2.0',
      page: undefined,
      cards: Object.fromEntries(
        Object.entries(cards).map(([id, component]) => [
          id,
          async () => Promise.resolve({ default: component }),
        ]),
      ),
      entityViews: {},
      locales: {},
    },
  };
}

// A package's card loads what the interface lends - the whole UI library - lazily on first use.
// Paid here, with room, rather than inside the first test while the monorepo tests in parallel.
beforeAll(async () => {
  await import('@/packages/shared-modules');
}, 60_000);

beforeEach(() => {
  vi.mocked(importModule).mockReset();
  vi.mocked(fetchPackages).mockReset();
  signIn(['package:read']);
});

describe('PackageCard', () => {
  it("is drawn by its package, whose hooks speak for it, with the card's name, options and size", async () => {
    vi.mocked(importModule).mockResolvedValue(entryWith({ broker: BrokerCard }));
    renderCard([aPackage({ version: '1.0.1', build: '1.0.1' })]);

    const drawn = await screen.findByText('MQTT MQTT broker medium zigbee2mqtt/#');

    expect(drawn.closest('[data-nebula-extension="package:mqtt"]')).not.toBeNull();
    expect(importModule).toHaveBeenCalledWith('/api/v1/packages/mqtt/ui/1.0.1/index.js');
  });

  it('tells the card the dashboard is being edited', async () => {
    vi.mocked(importModule).mockResolvedValue(entryWith({ broker: BrokerCard }));
    renderCard([aPackage({ version: '1.0.3', build: '1.0.3' })], CARD, true);

    expect(await screen.findByText(/MQTT broker medium zigbee2mqtt\/# editing/u)).toBeTruthy();
  });

  it('keeps what a package that throws draws inside the card', async () => {
    vi.mocked(importModule).mockResolvedValue(entryWith({ broker: BrokenCard }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderCard([aPackage({ version: '1.0.2', build: '1.0.2' })]);

    expect(
      await screen.findByText('MQTT could not draw this card: the broker is on fire'),
    ).toBeTruthy();
  });

  it('says whose it is and why, when it cannot be drawn', async () => {
    renderCard([aPackage({ state: 'stopped' })]);

    expect(await screen.findByText('MQTT is stopped.')).toBeTruthy();
    expect(importModule).not.toHaveBeenCalled();
  });

  it('stays on the dashboard when its package is gone', async () => {
    renderCard([]);

    expect(
      await screen.findByText('A card of the mqtt package, which is not installed.'),
    ).toBeTruthy();
  });

  it("keeps an integration's card on the dashboard, undrawn", async () => {
    renderCard([aPackage()], { ...CARD, source: { kind: 'integration', id: 'mqtt' } });

    expect(
      await screen.findByText('A card of the mqtt package, which is not installed.'),
    ).toBeTruthy();
    expect(importModule).not.toHaveBeenCalled();
  });

  it('asks nothing of somebody whose role does not show packages', () => {
    signIn([]);
    renderCard([aPackage()]);

    expect(screen.getByText("A package's card, which your role does not show.")).toBeTruthy();
    expect(fetchPackages).not.toHaveBeenCalled();
  });
});

describe('packageCardOptionsOf', () => {
  it('gives an option the inspector left unset its declared default', () => {
    const declared = aPackage().ui?.cards[0];

    expect(declared).toBeDefined();
    expect(
      packageCardOptionsOf(
        {
          id: 'broker',
          name: 'MQTT broker',
          icon: 'router',
          sizes: ['small'],
          padding: 'default',
          options: [
            {
              key: 'topic',
              type: 'text',
              label: 'Topic',
              isRequired: false,
              maxLength: 512,
              default: '#',
            },
            {
              key: 'qos',
              type: 'number',
              label: 'QoS',
              isRequired: false,
              isInteger: true,
              default: 0,
            },
          ],
        },
        { topic: 'zigbee2mqtt/#' },
      ),
    ).toEqual({ topic: 'zigbee2mqtt/#', qos: 0 });
  });
});

describe('packageCardSizeOf', () => {
  it("names the cells a card covers as its manifest's sizes", () => {
    expect(packageCardSizeOf({ w: 1, h: 1 })).toBe('small');
    expect(packageCardSizeOf({ w: 2, h: 1 })).toBe('wide');
    expect(packageCardSizeOf({ w: 2, h: 2 })).toBe('medium');
    expect(packageCardSizeOf({ w: 2, h: 3 })).toBe('large');
  });
});
