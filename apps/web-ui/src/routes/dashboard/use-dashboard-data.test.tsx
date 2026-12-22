/**
 * What the dashboard's cards read about an entity's device: its name, for the card's title, and
 * its tags, for what this person may do. An entity names its device by uuid; the device's view
 * lists its entities, which is how the two are matched.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import type { EntityDirectory } from '@/routes/library/entity-picker/use-entity-directory';
import { aDevice, anEntity, aTag } from '@/testing/fixtures';

import { useDashboardData } from './use-dashboard-data';

const GARAGE = aTag('garage');
const ENTITY = anEntity({ entityId: 'switch.garage_relay_output', name: 'Output' });
const DEVICE = aDevice({
  id: 'shelly-garage',
  name: 'Garage relay',
  entityIds: [ENTITY.entityId],
  tagIds: [GARAGE.id],
});

vi.mock('@/routes/library/entity-picker/use-entity-directory', () => ({
  /**
   * The directory: one entity, and its device.
   *
   * @returns The directory.
   */
  useEntityDirectory: (): EntityDirectory => ({
    entities: [ENTITY],
    devices: [DEVICE],
    areas: [],
    icons: new Map(),
    readings: {},
    isPending: false,
    isWaiting: false,
    error: null,
  }),
}));
vi.mock('@/routes/library/use-tags', () => ({
  /**
   * The house's tags.
   *
   * @returns The garage tag.
   */
  useTags: () => ({ tags: [GARAGE] }),
}));

/**
 * The providers the hook reads through.
 *
 * @param props - What is wrapped.
 * @param props.children - The hook's host.
 * @returns The wrapped tree.
 */
function Providers(props: { readonly children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{props.children}</QueryClientProvider>;
}

describe('useDashboardData', () => {
  it("resolves an entity's device for its title and its tags", () => {
    useSession.setState({
      status: 'signed-in',
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        username: 'mattia',
        displayName: 'Mattia Carli',
        role: 'member',
        permissions: [{ key: 'history:read', scope: 'tag.garage', effect: 'allow' }],
        avatarUrl: null,
        locale: 'en',
        houseLocale: 'en',
        timezone: 'Europe/Rome',
        isTwoFactorEnabled: false,
        mustChangePassword: false,
      },
    });

    const { result } = renderHook(() => useDashboardData(undefined), { wrapper: Providers });

    expect(result.current.entityTitleOf(ENTITY)).toBe('Garage relay · Output');
    expect(result.current.canReadHistory(ENTITY)).toBe(true);
    expect(result.current.house.entities.get(ENTITY.entityId)?.tagKeys).toEqual(['garage']);
  });
});
