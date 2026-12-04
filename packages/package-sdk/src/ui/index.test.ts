/**
 * `/ui` against a stand-in for what the interface lends: the package's own members are read from
 * the package SDK's module, the shared ones from the contract's, and one missing is named with
 * the contract version it needs.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { UI_HOOKS_MODULE } from '@nebulahome/ui-contract';

import { PACKAGE_UI_MODULE } from '../host.js';

import {
  Floating,
  PageActions,
  useDevice,
  usePackage,
  usePackageRpc,
  usePageId,
  usePlatformNavigate,
  useTranslation,
} from './index.js';

/**
 * Lends a stand-in implementation, as the interface does before it imports a package.
 *
 * @param modules - What it lends, by module.
 */
function lend(modules: Record<string, Record<string, unknown>>): void {
  Reflect.set(globalThis, '__nebula', { contract: '2.0', modules });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, '__nebula');
});

describe('the forwarders', () => {
  it('read the package’s members from its own module, the shared ones from the contract’s', () => {
    const navigate = (): void => undefined;

    lend({
      [PACKAGE_UI_MODULE]: {
        usePackage: () => ({ id: 'weather', version: '1.0.0', name: 'Weather' }),
        usePackageRpc: (method: string, input: unknown) => ({
          data: { method, input },
          error: null,
          isLoading: false,
          refetch: () => undefined,
        }),
        usePlatformNavigate: () => navigate,
      },
      [UI_HOOKS_MODULE]: { useDevice: (id: string) => ({ id }) },
    });

    expect(usePackage()).toEqual({ id: 'weather', version: '1.0.0', name: 'Weather' });
    expect(usePackageRpc('forecast', { days: 3 }).data).toEqual({
      method: 'forecast',
      input: { days: 3 },
    });
    expect(usePlatformNavigate()).toBe(navigate);
    expect(useDevice('duo')).toEqual({ id: 'duo' });
  });

  it('name what the interface lacks, and the contract it implements', () => {
    lend({ [PACKAGE_UI_MODULE]: {} });

    expect(() => usePackage()).toThrow(
      'usePackage needs a newer NebulaHome interface (contract 2.0; this one implements 2.0)',
    );
    expect(() => PageActions({})).toThrow('PageActions needs a newer NebulaHome interface');
    expect(() => Floating({ open: true, label: 'Now playing' })).toThrow(
      'Floating needs a newer NebulaHome interface',
    );
  });

  it('say so outside the interface', () => {
    expect(() => usePackage()).toThrow(
      'usePackage is lent by the NebulaHome interface, and there is none here',
    );
  });
});

describe('what needs no interface', () => {
  it('names no page, and says the English', () => {
    expect(usePageId()).toBe('');
    expect(useTranslation().t('greeting', 'Hello, {{name}}', { name: 'Ada' })).toBe('Hello, Ada');
  });

  it('is the interface’s when it lends it', () => {
    lend({ [PACKAGE_UI_MODULE]: { usePageId: () => 'ab12' } });

    expect(usePageId()).toBe('ab12');
  });
});
