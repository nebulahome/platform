/**
 * A package's strings: its catalogues loaded into a namespace of its own when its interface is,
 * and `useTranslation` - lent to it - saying them in the viewer's language, its English where the
 * catalogue is silent.
 */
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { importModule } from '@/extensions/import-module';
import { extensionNamespace, loadExtensionUi } from '@/extensions/loader';
import { ExtensionScope, UI_HOOKS_HOST } from '@/extensions/sdk-ui';
import { i18n } from '@/i18n/instance';
import { applyLanguage } from '@/i18n/language';
import { aPackageExtension } from '@/testing/package-fixtures';

vi.mock('@/extensions/import-module', () => ({ importModule: vi.fn() }));

// The first load imports what the interface lends - the whole UI library - lazily. Paid here,
// with room, rather than inside the first test's 5 s while the monorepo tests in parallel.
beforeAll(async () => {
  await import('@/extensions/shared-modules');
}, 60_000);

afterEach(async () => {
  await applyLanguage('en');
});

/**
 * Draws inside a package's scope.
 *
 * @param props - What is drawn.
 * @param props.children - It.
 * @returns It, as the weather package's.
 */
function Weather(props: { readonly children: ReactNode }) {
  return (
    <ExtensionScope
      value={{ kind: 'package', id: 'weather', version: '1.1.0', name: 'Weather' }}
      portal={null}
    >
      {props.children}
    </ExtensionScope>
  );
}

describe("a package's catalogues", () => {
  it("are loaded with its interface, the reader's language first", async () => {
    await applyLanguage('it');
    vi.mocked(importModule).mockResolvedValue({
      default: {
        kind: 'nebula.ui',
        contract: '2.0',
        page: undefined,
        cards: {},
        entityViews: {},
        locales: { it: async () => Promise.resolve({ default: { title: 'Titolo' } }) },
      },
    });

    await loadExtensionUi(aPackageExtension({ id: 'broker-strings' }));

    expect(
      i18n.t('title', { ns: extensionNamespace({ kind: 'package', id: 'broker-strings' }) }),
    ).toBe('Titolo');
  });

  it('are none for a build without any', async () => {
    vi.mocked(importModule).mockResolvedValue({
      default: { kind: 'nebula.ui', contract: '2.0', cards: {}, locales: {} },
    });

    await expect(loadExtensionUi(aPackageExtension({ id: 'broker-old' }))).resolves.toMatchObject({
      locales: {},
    });
  });
});

describe('useTranslation, as the interface lends it', () => {
  it("says the package's strings in the reader's language, and its English where they lack", async () => {
    i18n.addResourceBundle('it', extensionNamespace({ kind: 'package', id: 'weather' }), {
      title: 'Il meteo di {{city}}',
      days_one: '{{count}} giorno',
      days_other: '{{count}} giorni',
    });
    await applyLanguage('it');

    const { result } = renderHook(() => UI_HOOKS_HOST.useTranslation(), { wrapper: Weather });
    const { t, locale } = result.current;
    const days = { one: '{{count}} day', other: '{{count}} days' };

    expect(locale).toBe('it');
    expect(t('title', 'The weather of {{city}}', { city: 'Torino' })).toBe('Il meteo di Torino');
    expect(t('days', days, { count: 1 })).toBe('1 giorno');
    expect(t('days', days, { count: 4 })).toBe('4 giorni');
    expect(t('empty', 'Nothing yet')).toBe('Nothing yet');
  });

  it('says the English to a reader of English', () => {
    const { result } = renderHook(() => UI_HOOKS_HOST.useTranslation(), { wrapper: Weather });
    const { t } = result.current;

    expect(t('title', 'The weather of {{city}}', { city: 'Turin' })).toBe('The weather of Turin');
    expect(t('days', { one: '{{count}} day', other: '{{count}} days' }, { count: 2 })).toBe(
      '2 days',
    );
  });
});
