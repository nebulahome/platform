/**
 * Moving a device already added to the address it was found answering at.
 *
 * A device whose lease changed answers at an address its row does not name, and discovery
 * proposes it as moved rather than following it: a device on the network claiming another's id
 * is not proof that it is that device. The owner who recognises it moves it here, which is a
 * change of the device's connection: the hub checks the same hardware answers at the new address,
 * the rest of its settings - secrets included - are kept, and it reconnects there.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { DiscoveredDevice } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { beginConnectionEdit, cancelPairing, fetchDevice, LIBRARY_QUERY_KEYS } from '@/library/api';

/** What a page gets to move devices with. */
export type MoveDevice = {
  /**
   * Moves the device a found one says it is to the found one's address.
   *
   * @param found - The found device, whose `movedFrom` names the device to move.
   */
  readonly move: (found: DiscoveredDevice) => void;

  /** The found device being moved now; null when none is. */
  readonly movingId: string | null;
};

/**
 * Builds the move.
 *
 * @returns The move, and how it is going.
 */
export function useMoveDevice(): MoveDevice {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    /**
     * Changes the device's connection to the found address.
     *
     * @param found - The found device.
     * @returns The device as it now stands.
     */
    mutationFn: async (found: DiscoveredDevice) => {
      if (found.movedFrom === null) {
        throw new Error('This device is not one already added');
      }

      const step = await beginConnectionEdit(found.movedFrom.deviceId, found.transportConfig);

      if (step.kind === 'connected') {
        return fetchDevice(found.movedFrom.deviceId);
      }

      // shortcut: a device that asks something more at its new address is not moved here; the
      // edit-connection steps of the add wizard (F6) answer it.
      if (step.kind === 'ask' || step.kind === 'link') {
        await cancelPairing(step.flowId);
      }

      throw new Error(step.message);
    },

    /**
     * Says so, and reads the lists again: the device moved, and it is no longer found elsewhere.
     *
     * @param device - The device as it now stands.
     */
    onSuccess: (device) => {
      toast.success({
        title: translate('library.moveDevice.moved', '{{name}} moved here', { name: device.name }),
      });
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices });
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.discovered });
    },

    /**
     * Says why it did not move.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: translate('library.moveDevice.failed', 'Couldn’t move the device'),
        message: toMessage(error),
      });
    },
  });

  return {
    /**
     * Moves a device to where it was found.
     *
     * @param found - Where it was found.
     */
    move: (found) => {
      mutation.mutate(found);
    },
    movingId: mutation.isPending ? mutation.variables.id : null,
  };
}
