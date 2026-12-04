/**
 * The interface against the contract and the SDK: every hook, link and component an extension can
 * import - the contract's shared ones, the package SDK's own - is one the interface lends, under
 * the key the forwarders read it by.
 */
import { afterEach, describe, expect, it } from 'vitest';

import * as SdkComponents from '@nebulahome/package-sdk/components';
import * as SdkUi from '@nebulahome/package-sdk/ui';
import * as SharedComponents from '@nebulahome/ui-contract/components';
import * as SharedHooks from '@nebulahome/ui-contract/hooks';

import { COMPONENTS_HOST } from '@/extensions/sdk-components';
import { PACKAGE_UI_HOST, UI_HOOKS_HOST } from '@/extensions/sdk-ui';
import { installPackageHost } from '@/extensions/shared-modules';

afterEach(() => {
  Reflect.deleteProperty(globalThis, '__nebula');
});

describe('what the interface lends an extension', () => {
  it('holds every shared hook and link', () => {
    expect(Object.keys(UI_HOOKS_HOST).sort()).toEqual(Object.keys(SharedHooks).sort());
  });

  it('holds every shared component, which the package SDK forwards as they are', () => {
    expect(Object.keys(COMPONENTS_HOST).sort()).toEqual(Object.keys(SharedComponents).sort());
    expect(Object.keys(SdkComponents).sort()).toEqual(Object.keys(SharedComponents).sort());
  });

  it('holds every member of the package SDK’s /ui, shared or its own', () => {
    expect(
      Object.keys(SdkUi).filter((name) => !(name in PACKAGE_UI_HOST) && !(name in UI_HOOKS_HOST)),
    ).toEqual([]);
    expect(Object.keys(PACKAGE_UI_HOST).filter((name) => !(name in SdkUi))).toEqual([]);
  });

  it('lends them under the keys the forwarders read', () => {
    installPackageHost();

    expect(SdkUi.PageActions({}).type).toBe(PACKAGE_UI_HOST.PageActions);
    expect(SdkUi.PlatformLink({ to: { kind: 'package', packageId: 'music' } }).type).toBe(
      PACKAGE_UI_HOST.PlatformLink,
    );
    expect(SharedHooks.PlatformLink({ to: { kind: 'dashboard' } }).type).toBe(
      UI_HOOKS_HOST.PlatformLink,
    );
    expect(
      SdkComponents.DeviceField({ label: 'Plug', value: '', onChange: () => undefined }).type,
    ).toBe(COMPONENTS_HOST.DeviceField);
  });
});
