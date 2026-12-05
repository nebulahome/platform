/**
 * Moving a device already added to the address it was found answering at.
 *
 * A device whose lease changed answers at an address its row does not name, and discovery
 * proposes it as moved rather than following it: a device on the network claiming another's id
 * is not proof that it is that device. The owner who recognises it moves it here, which is a
 * change of the device's connection: the hub checks the same hardware answers at the new address,
 * the rest of its settings - secrets included - are kept, and it reconnects there. When the device
 * asks something more at its new address (a password set since), the move goes on in the Change
 * connection dialog, which answers it.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { DeviceView, DiscoveredDevice, PairingStep } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { beginConnectionEdit, fetchDevice, LIBRARY_QUERY_KEYS } from '@/library/api';

/** A move the hub has a question about: the dialog that answers it takes over. */
export type MoveGoingOn = {
  /** The device being moved. */
  readonly device: DeviceView;

  /** Where it was found. */
  readonly found: DiscoveredDevice;

  /** What the hub asked, or waits for. */
  readonly step: PairingStep;
};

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
 * @param onGoingOn - Called when the hub asks something more: the caller shows the dialog that
 * answers it.
 * @returns The move, and how it is going.
 */
export function useMoveDevice(onGoingOn: (move: MoveGoingOn) => void): MoveDevice {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    /**
     * Changes the device's connection to the found address.
     *
     * @param found - The found device.
     * @returns The device as it now stands, and the hub's question when it has one.
     */
    mutationFn: async (
      found: DiscoveredDevice,
    ): Promise<{ readonly device: DeviceView; readonly step: PairingStep | null }> => {
      if (found.movedFrom === null) {
        throw new Error('This device is not one already added');
      }

      const step = await beginConnectionEdit(found.movedFrom.deviceId, found.transportConfig);

      if (step.kind === 'failed') {
        throw new Error(step.message);
      }

      const device = await fetchDevice(found.movedFrom.deviceId);

      return { device, step: step.kind === 'connected' ? null : step };
    },

    /**
     * Says so, and reads the lists again: the device moved, and it is no longer found elsewhere.
     *
     * @param outcome - The device as it now stands, and the hub's question when it has one.
     * @param outcome.device - The device.
     * @param outcome.step - The question, or null once moved.
     * @param found - Where it was found.
     */
    onSuccess: ({ device, step }, found) => {
      if (step !== null) {
        onGoingOn({ device, found, step });

        return;
      }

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
