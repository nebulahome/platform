/**
 * Puts tags on devices and entities, or takes them off: the Tags page's dialogs change what a tag
 * is on through the things themselves, since a tag has no list of its own.
 *
 * The lists the page reads change first, so a row taken off leaves at once rather than coming back
 * until the server answers; then every change is sent, and the lists and the tags' counts are read
 * again whatever the answer.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { DeviceView, EntityView } from '@nebulahome/contracts';

import { LIBRARY_QUERY_KEYS, updateDevice, updateEntity } from '@/library/api';

/** One thing's new tags. */
export type Retag = {
  readonly kind: 'device' | 'entity';

  /** The device's id, or the entity's address. */
  readonly id: string;
  readonly tagIds: readonly string[];
};

/**
 * Sends new tags for each thing.
 *
 * @param queryClient - The cache the page reads.
 * @param changes - What each changed thing now carries.
 * @returns Once the server has every change; rejects with the first failure.
 */
export async function retag(queryClient: QueryClient, changes: readonly Retag[]): Promise<void> {
  const devices = new Map(
    changes.flatMap((each) => (each.kind === 'device' ? [[each.id, each]] : [])),
  );
  const entities = new Map(
    changes.flatMap((each) => (each.kind === 'entity' ? [[each.id, each]] : [])),
  );

  queryClient.setQueryData<DeviceView[]>(LIBRARY_QUERY_KEYS.devices, (list) =>
    list?.map((device) => {
      const change = devices.get(device.id);

      return change === undefined ? device : { ...device, tagIds: [...change.tagIds] };
    }),
  );
  queryClient.setQueryData<EntityView[]>(LIBRARY_QUERY_KEYS.entities, (list) =>
    list?.map((entity) => {
      const change = entities.get(entity.entityId);

      return change === undefined ? entity : { ...entity, tagIds: [...change.tagIds] };
    }),
  );

  try {
    await Promise.all(
      changes.map(async (change) =>
        change.kind === 'device'
          ? updateDevice(change.id, { tagIds: [...change.tagIds] })
          : updateEntity(change.id, { tagIds: [...change.tagIds] }),
      ),
    );
  } finally {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices }),
      queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.entities }),
      queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.tags }),
    ]);
  }
}
