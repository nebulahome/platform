/**
 * What the library's pages say before they know: their name and the mark, and nothing that would
 * turn out untrue (RULES.md 15.8). Each holds back, or refuses, the one answer it used to do
 * without.
 */
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { MODBUS_QUERY_KEYS } from '@/library/modbus-api';
import { DashboardsManagePage } from '@/routes/dashboard/dashboards-manage-page';
import { DeleteAliasDialog } from '@/routes/library/aliases/alias-dialogs';
import { AreasPage } from '@/routes/library/areas-page';
import { TreeEditorPage } from '@/routes/library/automation-tree/tree-editor-page';
import { ModbusTemplatePage } from '@/routes/library/broker-modbus/template-editor/template-page';
import { DevicePage } from '@/routes/library/device/device-page';
import { DevicesPage } from '@/routes/library/devices-page';
import { EntityDialog } from '@/routes/library/entity/entity-dialog';
import { SceneEditorPage } from '@/routes/library/scene-editor/scene-editor-page';
import { TagsPage } from '@/routes/library/tags-page';
import { VendorPage } from '@/routes/library/vendor-page';
import { aVendor } from '@/testing/fixtures';
import { HELD_DEVICE_ID, renderHeld } from '@/testing/held-house';

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Waits until something has been read.
 *
 * @param cache - The page's cache.
 * @param key - What.
 */
async function read(
  cache: ReturnType<typeof renderHeld>['cache'],
  key: readonly unknown[],
): Promise<void> {
  await waitFor(() => {
    expect(cache.getQueryData(key)).toBeDefined();
  });
}

describe('before its answers are here', () => {
  it('the devices count no entities', async () => {
    const { cache } = renderHeld(<DevicesPage />, { holds: ['/entities'] });

    await read(cache, LIBRARY_QUERY_KEYS.devices);
    expect(screen.getByText('1 device')).toBeTruthy();
    expect(screen.queryByText(/0 entities/u)).toBeNull();
    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('devices that may not be read are not counted as none', async () => {
    renderHeld(<DevicesPage />, { refuses: ['/devices'] });

    expect(await screen.findByText('You are not allowed to do that')).toBeTruthy();
    expect(screen.queryByText(/0 devices/u)).toBeNull();
  });

  it('a device goes by its name, and does not say it has no entities', async () => {
    renderHeld(<DevicePage />, {
      holds: ['/entities'],
      at: `/devices/${HELD_DEVICE_ID}`,
      route: '/devices/:deviceId',
    });

    expect(await screen.findByRole('heading', { name: 'Garage relay' })).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText(/No entities yet/u)).toBeNull();
  });

  it('a tag does not say that nothing carries it', async () => {
    const { cache } = renderHeld(<TagsPage />, { holds: ['/devices'] });

    await read(cache, LIBRARY_QUERY_KEYS.tags);
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('outdoor')).toBeNull();
  });

  it('the rooms do not say they have no devices', async () => {
    const { cache } = renderHeld(<AreasPage />, { holds: ['/devices'] });

    await read(cache, LIBRARY_QUERY_KEYS.areas);
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('No devices')).toBeNull();
  });

  it('an integration goes by the name the list has, and counts no devices', async () => {
    const vendor = aVendor();

    const { cache } = renderHeld(<VendorPage />, {
      holds: [`/integrations/vendors/${vendor.id}`],
      at: `/integrations/${vendor.id}`,
      route: '/integrations/:vendorId',
    });

    cache.setQueryData(LIBRARY_QUERY_KEYS.vendors, [vendor]);
    await read(cache, LIBRARY_QUERY_KEYS.devices);
    expect(await screen.findByRole('heading', { name: vendor.name })).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('a dashboard is not shown to nobody', async () => {
    const { cache } = renderHeld(<DashboardsManagePage />, {
      holds: ['/dashboards/assignees'],
    });

    await waitFor(() => {
      expect(cache.isFetching()).toBe(1);
    });
    // The New dashboard dialog, shut, waits for the same people.
    expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0);
    expect(screen.queryByText('Nobody')).toBeNull();
  });
});

describe('when it could not be read', () => {
  it('the tags say why, and do not offer to begin', async () => {
    renderHeld(<TagsPage />, { refuses: ['/tags'] });

    expect(await screen.findByText('You are not allowed to do that')).toBeTruthy();
    expect(screen.queryByText('Group things with tags')).toBeNull();
  });

  it('a template says why, and does not wait for ever', async () => {
    renderHeld(<ModbusTemplatePage />, {
      refuses: ['/brokers/modbus/templates'],
      at: '/brokers/modbus/templates/12',
      route: '/brokers/modbus/templates/:templateId',
    });

    expect(await screen.findByText('You are not allowed to do that')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('a device without its entities says why, not that it has none', async () => {
    renderHeld(<DevicePage />, {
      refuses: ['/entities'],
      at: `/devices/${HELD_DEVICE_ID}`,
      route: '/devices/:deviceId',
    });

    expect(await screen.findByText('You are not allowed to do that')).toBeTruthy();
    expect(screen.queryByText(/No entities yet/u)).toBeNull();
  });

  it('a role that may not read the devices still sees the rooms', async () => {
    renderHeld(<AreasPage />, { refuses: ['/devices'] });

    expect(await screen.findByText('Kitchen')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });
});

describe('an editor over a copy the cache still has', () => {
  const id = '00000000-0000-4000-8000-0000000000c1';
  const old = { id, name: 'Old copy' };

  it.each([
    ['automation', LIBRARY_QUERY_KEYS.automations, '/automations', <TreeEditorPage key="page" />],
    ['scene', LIBRARY_QUERY_KEYS.scenes, '/scenes', <SceneEditorPage key="page" />],
  ] as const)(
    'an %s does not open on it when the fresh one fails',
    async (kind, key, path, page) => {
      const { cache } = renderHeld(page, {
        refuses: [`${path}/${id}`],
        at: `${path}/${id}`,
        route: `${path}/:${kind}Id`,
      });

      cache.setQueryData([...key, id], old);

      expect(await screen.findByText('You are not allowed to do that')).toBeTruthy();
      expect(screen.queryByDisplayValue('Old copy')).toBeNull();
      expect(screen.queryByText('Old copy')).toBeNull();
    },
  );
});

describe('the template editor over a copy the cache still has', () => {
  it('waits for the fresh one, which a save may have changed', async () => {
    const { cache } = renderHeld(<ModbusTemplatePage />, {
      holds: ['/brokers/modbus/templates'],
      at: '/brokers/modbus/templates/12',
      route: '/brokers/modbus/templates/:templateId',
    });

    act(() => {
      cache.setQueryData(MODBUS_QUERY_KEYS.templates, [{ id: '12', name: 'Old copy' }]);
    });

    expect(await screen.findByRole('heading', { name: 'Template' })).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
  });
});

describe('deleting an alias', () => {
  const alias = { id: '00000000-0000-4000-8000-0000000000e1', name: 'Kitchen lights' };

  it('waits to know what uses it', async () => {
    renderHeld(<DeleteAliasDialog alias={alias} onClose={() => undefined} />, {
      holds: [`/aliases/${alias.id}`],
    });

    expect(await screen.findByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('Nothing uses it.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveProperty('disabled', true);
  });

  it('says it could not be known, not that nothing uses it', async () => {
    renderHeld(<DeleteAliasDialog alias={alias} onClose={() => undefined} />, {
      refuses: [`/aliases/${alias.id}`],
    });

    expect(await screen.findByText('You are not allowed to do that')).toBeTruthy();
    expect(screen.queryByText('Nothing uses it.')).toBeNull();
  });
});

describe('opening an entity', () => {
  it('waits over the page until it is read', async () => {
    renderHeld(<EntityDialog entityId="light.lamp" onClose={() => undefined} />, {
      holds: ['/entities/light.lamp'],
    });

    expect(await screen.findByText('Loading…')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
