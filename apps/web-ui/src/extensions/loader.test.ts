/**
 * Loading a package's interface: its entry once per release, its stylesheet in place of the last
 * one's, what the interface lends there before its module runs, and each component from its own
 * loader.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { importModule } from '@/extensions/import-module';
import {
  extensionNamespace,
  integrationExtensionOf,
  loadExtensionComponent,
  loadExtensionUi,
} from '@/extensions/loader';
import { aPackageExtension } from '@/testing/package-fixtures';

vi.mock('@/extensions/import-module', () => ({ importModule: vi.fn() }));

/**
 * A card, for the loaders.
 *
 * @returns Nothing drawn.
 */
function BrokerCard(): null {
  return null;
}

/**
 * An entry as the SDK's build generates it.
 *
 * @param fields - What differs.
 * @returns The entry.
 */
function entry(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'nebula.ui',
    contract: '2.0',
    page: undefined,
    cards: { broker: async () => Promise.resolve({ default: BrokerCard }) },
    entityViews: {},
    locales: {},
    ...fields,
  };
}

// The first load imports what the interface lends - the whole UI library - lazily. Paid here,
// with room, rather than inside the first test's 5 s while the monorepo tests in parallel.
beforeAll(async () => {
  await import('@/extensions/shared-modules');
}, 60_000);

beforeEach(() => {
  vi.mocked(importModule).mockReset();
  document.head.innerHTML = '';
});

describe('loadExtensionUi', () => {
  it('imports a release once, from the folder of its entry, after what the interface lends', async () => {
    vi.mocked(importModule).mockImplementation(() => {
      // The module reads the interface's copies as it is evaluated.
      const nebula = (
        globalThis as { __nebula?: { contract: string; modules: Record<string, unknown> } }
      ).__nebula;

      expect(nebula?.modules['react']).toBeDefined();
      expect(nebula?.modules['@nebulahome/ui/hooks@2']).toBeDefined();
      expect(nebula?.modules['@nebulahome/ui/components@2']).toBeDefined();
      expect(nebula?.modules['@nebulahome/package-sdk/ui@2']).toBeDefined();
      expect(nebula?.contract).toBe('2.2');

      return Promise.resolve({ default: entry() });
    });

    const found = aPackageExtension({ id: 'broker-a' });

    await expect(loadExtensionUi(found)).resolves.toMatchObject({ contract: '2.0' });
    await loadExtensionUi(found);
    expect(importModule).toHaveBeenCalledTimes(1);
    expect(importModule).toHaveBeenCalledWith(
      '/api/v1/packages/broker-a/ui/1.0.0%2B3f2a9c1d/index.js',
    );
  });

  it("puts a new build's stylesheet in place of the old one", async () => {
    vi.mocked(importModule).mockResolvedValue({ default: entry() });

    await loadExtensionUi(
      aPackageExtension({ id: 'broker-b', version: '1.0.0', build: '1.0.0+3f2a9c1d' }),
    );
    // The same version, built again: another address, imported afresh.
    await loadExtensionUi(
      aPackageExtension({ id: 'broker-b', version: '1.0.0', build: '1.0.0+77e01b2c' }),
    );

    const links = document.head.querySelectorAll('link[data-extension="package:broker-b"]');

    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe(
      '/api/v1/packages/broker-b/ui/1.0.0%2B77e01b2c/index.css',
    );
    expect(importModule).toHaveBeenCalledTimes(2);
  });

  it('refuses a module the SDK did not build, and tries again next time', async () => {
    vi.mocked(importModule).mockResolvedValueOnce({ default: { cards: {} } });
    vi.mocked(importModule).mockResolvedValueOnce({ default: entry() });

    const found = aPackageExtension({ id: 'broker-c' });

    await expect(loadExtensionUi(found)).rejects.toThrow(/NebulaHome SDK/u);
    await expect(loadExtensionUi(found)).resolves.toMatchObject({ contract: '2.0' });
  });

  it('refuses a package built against another contract major, older or newer', async () => {
    vi.mocked(importModule).mockResolvedValueOnce({ default: entry({ contract: '3.0' }) });
    vi.mocked(importModule).mockResolvedValueOnce({ default: entry({ contract: '1.18' }) });

    await expect(loadExtensionUi(aPackageExtension({ id: 'broker-e' }))).rejects.toThrow(
      /built for interface contract 3\.0; this interface implements 2\.2/u,
    );
    await expect(loadExtensionUi(aPackageExtension({ id: 'broker-i' }))).rejects.toThrow(
      /built for interface contract 1\.18/u,
    );
  });

  it('refuses a package that adds nothing to the interface', async () => {
    await expect(loadExtensionUi(aPackageExtension({ id: 'broker-d', ui: null }))).rejects.toThrow(
      /adds nothing/u,
    );
    expect(importModule).not.toHaveBeenCalled();
  });
});

describe('an integration’s cards', () => {
  it('load from its vendor’s files, keyed and named apart from a package of the same id', async () => {
    vi.mocked(importModule).mockResolvedValue({
      default: entry({
        page: undefined,
        entityViews: undefined,
        locales: { it: async () => Promise.resolve({ default: { title: 'Titolo' } }) },
      }),
    });

    const vendor = integrationExtensionOf({ id: 'acme', ui: { build: '1.2.0+aa11' } });

    await loadExtensionUi(aPackageExtension({ id: 'acme' }));
    await expect(loadExtensionComponent(vendor, { kind: 'card', cardId: 'broker' })).resolves.toBe(
      BrokerCard,
    );

    expect(importModule).toHaveBeenCalledTimes(2);
    expect(importModule).toHaveBeenLastCalledWith(
      '/api/v1/integrations/vendors/acme/ui/1.2.0%2Baa11/index.js',
    );
    expect(
      document.head.querySelector('link[data-extension="integration:acme"]')?.getAttribute('href'),
    ).toBe('/api/v1/integrations/vendors/acme/ui/1.2.0%2Baa11/index.css');
    expect(extensionNamespace({ kind: 'integration', id: 'acme' })).toBe('integration/acme');
    expect(extensionNamespace({ kind: 'package', id: 'acme' })).toBe('package/acme');
  });

  it('are nothing for an integration without cards', async () => {
    await expect(loadExtensionUi(integrationExtensionOf({ id: 'bare', ui: null }))).rejects.toThrow(
      /adds nothing/u,
    );
  });
});

describe('loadExtensionComponent', () => {
  it('loads the component a target names from its loader, and nothing for one not drawn', async () => {
    vi.mocked(importModule).mockResolvedValue({ default: entry() });

    const found = aPackageExtension({ id: 'broker-f' });

    await expect(loadExtensionComponent(found, { kind: 'card', cardId: 'broker' })).resolves.toBe(
      BrokerCard,
    );
    await expect(loadExtensionComponent(found, { kind: 'page' })).resolves.toBeNull();
    await expect(loadExtensionComponent(found, { kind: 'background' })).resolves.toBeNull();
    await expect(
      loadExtensionComponent(found, { kind: 'entityView', type: 'recording' }),
    ).resolves.toBeNull();
  });

  it('loads a background, and takes an entry without entity views', async () => {
    vi.mocked(importModule).mockResolvedValue({
      default: entry({
        entityViews: undefined,
        background: async () => Promise.resolve({ default: BrokerCard }),
      }),
    });

    await expect(
      loadExtensionComponent(aPackageExtension({ id: 'broker-h' }), { kind: 'background' }),
    ).resolves.toBe(BrokerCard);
  });

  it('refuses a loader whose module holds no component', async () => {
    vi.mocked(importModule).mockResolvedValue({
      default: entry({ cards: { broker: async () => Promise.resolve({ default: 'nope' }) } }),
    });

    await expect(
      loadExtensionComponent(aPackageExtension({ id: 'broker-g' }), {
        kind: 'card',
        cardId: 'broker',
      }),
    ).rejects.toThrow(/not a component/u);
  });
});
