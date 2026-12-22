/**
 * The forwarders against a stand-in for what the interface lends: a member there is called, one
 * missing is named with the contract version it needs, and outside the interface it says so.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { cn, DeviceField } from './components/index.js';
import { useDevice, useEntity, useTranslation } from './hooks/index.js';
import {
  hostContractVersion,
  UI_COMPONENTS_MODULE,
  UI_CONTRACT_BASE,
  UI_CONTRACT_VERSION,
  UI_HOOKS_MODULE,
} from './host.js';

/**
 * Lends a stand-in implementation, as the interface does before it imports an extension.
 *
 * @param contract - The contract version it says it implements.
 * @param modules - What it lends, by module.
 */
function lend(contract: string, modules: Record<string, Record<string, unknown>>): void {
  Reflect.set(globalThis, '__nebula', { contract, modules });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, '__nebula');
});

describe('the forwarders', () => {
  it('call what the interface lends', () => {
    const device = { id: 'duo', name: 'Duo' };

    lend('2.0', {
      [UI_HOOKS_MODULE]: { useDevice: (id: string) => (id === 'duo' ? device : undefined) },
      [UI_COMPONENTS_MODULE]: { cn: (...classes: unknown[]) => classes.filter(Boolean).join(' ') },
    });

    expect(hostContractVersion()).toBe('2.0');
    expect(useDevice('duo')).toBe(device);
    expect(useDevice('gone')).toBeUndefined();
    expect(cn('a', false, 'b')).toBe('a b');
  });

  it('name what the interface lacks, the contract it needs and the one it implements', () => {
    lend('2.0', { [UI_HOOKS_MODULE]: {}, [UI_COMPONENTS_MODULE]: {} });

    expect(() => useEntity('sensor.hall_temperature')).toThrow(
      'useEntity needs a newer NebulaHome interface (contract 2.0; this one implements 2.0)',
    );
    expect(() => DeviceField({ label: 'Plug', value: '', onChange: () => undefined })).toThrow(
      'DeviceField needs a newer NebulaHome interface',
    );
  });

  it('say that a member lent from the start needs the first contract of the major', () => {
    lend(UI_CONTRACT_VERSION, { [UI_HOOKS_MODULE]: {}, [UI_COMPONENTS_MODULE]: {} });

    expect(UI_CONTRACT_VERSION).toBe('2.2');
    expect(UI_CONTRACT_BASE).toBe('2.0');
    expect(() => useEntity('sensor.hall_temperature')).toThrow(
      'useEntity needs a newer NebulaHome interface (contract 2.0; this one implements 2.2)',
    );
  });

  it('say so outside the interface', () => {
    expect(hostContractVersion()).toBeUndefined();
    expect(() => useDevice('duo')).toThrow(
      'useDevice is lent by the NebulaHome interface, and there is none here',
    );
  });
});

describe('useTranslation', () => {
  it('says the English, filled in, where no interface lends it', () => {
    const { t, locale } = useTranslation();

    expect(locale).toBe('en');
    expect(t('greeting', 'Hello, {{name}}', { name: 'Ada' })).toBe('Hello, Ada');
    expect(
      t('clients', { one: '{{count}} client', other: '{{count}} clients' }, { count: 1 }),
    ).toBe('1 client');
    expect(
      t('clients', { one: '{{count}} client', other: '{{count}} clients' }, { count: 3 }),
    ).toBe('3 clients');
    expect(t('missing', 'Left {{as}} it is')).toBe('Left {{as}} it is');
  });

  it('says it through the interface when it lends it', () => {
    lend('2.0', {
      [UI_HOOKS_MODULE]: {
        useTranslation: () => ({ t: (key: string) => `it:${key}`, locale: 'it' }),
      },
    });

    const { t, locale } = useTranslation();

    expect(locale).toBe('it');
    expect(t('greeting', 'Hello')).toBe('it:greeting');
  });
});
