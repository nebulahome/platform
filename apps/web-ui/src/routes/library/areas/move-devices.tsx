/**
 * Putting devices in a room from the Areas page's dialogs: a button that drops the room picker
 * ("Put <b>Lamp</b> in"), and the move itself - one PATCH per device, all at once - with the
 * room's tile ringing and a toast whose Undo puts each device back where it was.
 */
import type { QueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';

import type { AreaView, DeviceView } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { LIBRARY_QUERY_KEYS, updateDevice } from '@/library/api';
import { RoomPickerPanel } from '@/routes/library/room-picker';

/**
 * Sends each device to a room, or to none.
 *
 * @param queryClient - To read the lists again.
 * @param moves - Each device and the room it goes to.
 */
async function send(
  queryClient: QueryClient,
  moves: readonly { readonly id: string; readonly areaId: string | null }[],
): Promise<void> {
  await Promise.all(moves.map(async (move) => updateDevice(move.id, { areaId: move.areaId })));
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices }),
    queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.areas }),
    queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.entities }),
  ]);
}

/**
 * Puts devices in a room, or in none, and says so with an Undo.
 *
 * @param queryClient - To read the lists again.
 * @param devices - The devices.
 * @param room - The room, or null for none.
 * @param pulse - Rings the room's tile.
 * @returns Whether it went through.
 */
export async function moveDevices(
  queryClient: QueryClient,
  devices: readonly DeviceView[],
  room: AreaView | null,
  pulse: (roomId: string) => void,
): Promise<boolean> {
  const [first] = devices;
  const who =
    devices.length === 1 && first !== undefined
      ? first.name
      : translate('library.areas.devices', {
          count: devices.length,
          defaultValue_one: '{{count}} device',
          defaultValue_other: '{{count}} devices',
        });

  try {
    await send(
      queryClient,
      devices.map((device) => ({ id: device.id, areaId: room?.id ?? null })),
    );
  } catch (error) {
    toast.error({
      title: translate('library.areas.couldNotMove', 'Could not move {{who}}', { who }),
      message: toMessage(error),
    });

    return false;
  }

  if (room !== null) {
    pulse(room.id);
  }

  toast.success({
    title:
      room === null
        ? translate('library.areas.nowWithoutRoom', '{{who}} now without a room', { who })
        : translate('library.areas.putIn', '{{who}} put in {{room}}', { who, room: room.name }),
    action: {
      label: translate('common.undo', 'Undo'),

      /** Puts each device back where it was. */
      onSelect: () => {
        void send(
          queryClient,
          devices.map((device) => ({ id: device.id, areaId: device.areaId })),
        );
      },
    },
  });

  return true;
}

/** What the button needs. */
export type MoveButtonProps = {
  /** "Put <b>Lamp</b> in". */
  readonly heading: ReactNode;

  /** The room the devices are in, when they share one; null for none. */
  readonly value: string | null;

  /** Whether "No room" is offered. */
  readonly hasNone: boolean;

  /** Told the room picked: an area id, or null for none. */
  readonly onPick: (areaId: string | null) => void;

  /** The button, given the ref and what pressing it does. */
  readonly children: (props: {
    readonly ref: React.RefObject<HTMLButtonElement | null>;
    readonly isOpen: boolean;
    readonly onPress: () => void;
  }) => ReactNode;
};

/**
 * A button that drops the room picker.
 *
 * @param props - See {@link MoveButtonProps}.
 * @returns The button, and the picker while open.
 */
export function MoveButton(props: MoveButtonProps) {
  const { heading, value, hasNone, onPick, children } = props;
  const anchor = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      {children({
        ref: anchor,
        isOpen,

        /** Opens or shuts the picker. */
        onPress: () => {
          setOpen(!isOpen);
        },
      })}
      <RoomPickerPanel
        anchor={anchor}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        heading={heading}
        value={value}
        onChange={onPick}
        {...(hasNone ? {} : { none: null })}
        width={300}
      />
    </>
  );
}
