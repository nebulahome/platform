/**
 * The Add / Edit room view of the Areas page's dialog: the room form (`RoomFormFields`), and for a
 * room that exists a way to delete it, asked in the footer with what it leaves in no room.
 *
 * Saving sends only what changed; a room moved to another floor goes last on it. After a save the
 * room's tile rings and the dialog goes back to the room (when it came from there) or shuts.
 */
import { useEffect, useRef } from 'react';
import { Trans } from 'react-i18next';

import type { AreaUpdate, AreaView } from '@nebulahome/contracts';
import { AppIcon, Button, FormMessage, ModalActions, toast } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { createArea, deleteArea, LIBRARY_QUERY_KEYS, updateArea } from '@/library/api';
import type {
  AreasDialogContext,
  AreasFrame,
  AreasView,
} from '@/routes/library/areas/areas-dialogs';
import { ConfirmRemoval } from '@/routes/library/confirm-removal';
import {
  isRoomDraftChanged,
  newRoomDraft,
  roomDraftOf,
  RoomFormFields,
  type RoomDraft,
} from '@/routes/library/room-form';

/** The form, as it stands. */
export type RoomFormView = {
  readonly kind: 'roomForm';

  /** The room being edited; null for a new one. */
  readonly roomId: string | null;
  readonly draft: RoomDraft;

  /** Whether the footer asks whether to delete it. */
  readonly isConfirming: boolean;
  readonly isBusy: boolean;

  /** Why the last try failed. */
  readonly problem: string | null;

  /** The view Cancel goes back to. */
  readonly back?: AreasView;
};

/** Below this width the dialog is a sheet, and the keyboard is not raised for it. */
const PHONE_QUERY = '(max-width: 639.98px)';

/**
 * The form of a new room.
 *
 * @param floorId - The floor it goes on.
 * @returns The view.
 */
export function newRoomForm(floorId: string): RoomFormView {
  return {
    kind: 'roomForm',
    roomId: null,
    draft: newRoomDraft(floorId),
    isConfirming: false,
    isBusy: false,
    problem: null,
  };
}

/**
 * The form of a room that exists.
 *
 * @param room - The room.
 * @param back - The view Cancel goes back to.
 * @returns The view.
 */
export function editRoomForm(room: AreaView, back?: AreasView): RoomFormView {
  return {
    kind: 'roomForm',
    roomId: room.id,
    draft: roomDraftOf(room),
    isConfirming: false,
    isBusy: false,
    problem: null,
    ...(back === undefined ? {} : { back }),
  };
}

/**
 * The fields, with the name focused once a new room's dialog has opened - on a desktop.
 *
 * @param props - The view and the dialog's context.
 * @param props.view - The form.
 * @param props.context - The dialog's context.
 * @param props.onSubmit - Enter in the name.
 * @returns The body.
 */
function RoomFormBody(props: {
  readonly view: RoomFormView;
  readonly context: AreasDialogContext;
  readonly onSubmit: () => void;
}) {
  const { view, context, onSubmit } = props;
  const name = useRef<HTMLInputElement>(null);
  const isNew = view.roomId === null;

  useEffect(() => {
    if (!isNew || globalThis.matchMedia(PHONE_QUERY).matches) {
      return undefined;
    }

    // After the dialog has opened, which moves the focus to its first control.
    const timer = globalThis.setTimeout(() => {
      name.current?.focus();
    });

    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [isNew]);

  return (
    <>
      <RoomFormFields
        draft={view.draft}
        onChange={(draft) => {
          context.update('roomForm', (current) => ({ ...current, draft, problem: null }));
        }}
        floors={context.tree?.floors ?? []}
        isNew={isNew}
        nameRef={name}
        onSubmit={onSubmit}
      />
      {view.problem === null ? null : <FormMessage>{view.problem}</FormMessage>}
    </>
  );
}

/**
 * Reads the areas, devices and entities again.
 *
 * @param context - The dialog's context.
 */
export async function refreshAreas(context: AreasDialogContext): Promise<void> {
  await Promise.all([
    context.queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.areas }),
    context.queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices }),
    context.queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.entities }),
  ]);
}

/**
 * The place at the end of a floor: past its last room.
 *
 * @param context - The dialog's context.
 * @param floorId - The floor.
 * @returns The sort order.
 */
function lastPlaceOn(context: AreasDialogContext, floorId: string): number {
  const rooms = context.tree?.floors.find((node) => node.floor.id === floorId)?.rooms ?? [];

  return Math.max(0, ...rooms.map((room) => room.sortOrder)) + 10;
}

/**
 * Lays the form out in the dialog.
 *
 * @param view - The form.
 * @param context - The dialog's context.
 * @returns The frame.
 */
export function roomFormFrame(view: RoomFormView, context: AreasDialogContext): AreasFrame {
  const { t } = context;
  const room = view.roomId === null ? undefined : context.areaOf(view.roomId);
  const name = view.draft.name.trim();
  const canSave = name !== '' && (room === undefined || isRoomDraftChanged(view.draft, room));

  /**
   * Marks the form busy, or shows why it failed.
   *
   * @param patch - What changes.
   */
  const patch = (patch: Partial<RoomFormView>): void => {
    context.update('roomForm', (current) => ({ ...current, ...patch }));
  };

  /** Makes the room, then shuts the dialog with its tile ringing. */
  const create = async (): Promise<void> => {
    patch({ isBusy: true, problem: null });

    try {
      const made = await createArea({
        kind: 'room',
        name,
        parentId: view.draft.floorId,
        icon: view.draft.icon,
        ...(view.draft.color === null ? {} : { color: view.draft.color }),
      });

      await refreshAreas(context);
      context.pulse(made.id);
      context.cancel();
    } catch (error) {
      patch({ isBusy: false, problem: toMessage(error) });
    }
  };

  /** Sends what changed, then goes back. */
  const save = async (): Promise<void> => {
    if (room === undefined) {
      return;
    }

    const isMoved = view.draft.floorId !== room.parentId;
    const change: AreaUpdate = {
      ...(name === room.name ? {} : { name }),
      ...(view.draft.icon === room.icon ? {} : { icon: view.draft.icon }),
      ...(view.draft.color === room.color ? {} : { color: view.draft.color }),
      ...(isMoved
        ? { parentId: view.draft.floorId, sortOrder: lastPlaceOn(context, view.draft.floorId) }
        : {}),
    };

    patch({ isBusy: true, problem: null });

    try {
      await updateArea(room.id, change);
      await refreshAreas(context);
      context.pulse(room.id);
      context.cancel();
    } catch (error) {
      patch({ isBusy: false, problem: toMessage(error) });
    }
  };

  /** Deletes the room, and shuts every view. */
  const remove = async (): Promise<void> => {
    if (room === undefined) {
      return;
    }

    patch({ isBusy: true, problem: null });

    try {
      await deleteArea(room.id);
      await refreshAreas(context);
      context.closeAll();
      toast.success({
        title: t('library.areas.deleted', '{{name}} deleted', { name: room.name }),
      });
    } catch (error) {
      patch({ isBusy: false, isConfirming: false, problem: toMessage(error) });
    }
  };

  /** Adds or saves, when the draft can be. */
  const submit = (): void => {
    if (canSave && !view.isBusy) {
      void (room === undefined ? create() : save());
    }
  };

  const footer =
    room === undefined ? (
      <ModalActions layout="even">
        <Button variant="ghost" disabled={view.isBusy} onClick={context.cancel}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button disabled={!canSave} isBusy={view.isBusy} onClick={submit}>
          {t('library.areas.addRoom', 'Add room')}
        </Button>
      </ModalActions>
    ) : view.isConfirming ? (
      <ConfirmRemoval
        question={
          room.deviceCount === 0 ? (
            <Trans
              i18nKey="library.areas.deleteRoomQuestion"
              defaults="Delete <0>{{name}}</0>?"
              values={{ name: room.name }}
              components={[<b key="name" className="font-medium text-foreground" />]}
            />
          ) : (
            <Trans
              i18nKey="library.areas.deleteRoomQuestionDevices"
              defaults="Delete <0>{{name}}</0>? Its {{devices}} will have no room."
              values={{
                name: room.name,
                devices: t('library.areas.devices', {
                  count: room.deviceCount,
                  defaultValue_one: '{{count}} device',
                  defaultValue_other: '{{count}} devices',
                }),
              }}
              components={[<b key="name" className="font-medium text-foreground" />]}
            />
          )
        }
        label={t('common.delete', 'Delete')}
        isBusy={view.isBusy}
        onCancel={() => {
          patch({ isConfirming: false });
        }}
        onConfirm={() => {
          void remove();
        }}
      />
    ) : (
      <ModalActions
        start={
          <Button
            variant="danger"
            disabled={view.isBusy}
            onClick={() => {
              patch({ isConfirming: true, problem: null });
            }}
          >
            <AppIcon id="trash-2" size={15} />
            {t('library.areas.deleteRoom', 'Delete room')}
          </Button>
        }
      >
        <Button variant="ghost" disabled={view.isBusy} onClick={context.cancel}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button disabled={!canSave} isBusy={view.isBusy} onClick={submit}>
          {t('common.save', 'Save')}
        </Button>
      </ModalActions>
    );

  return {
    key: `roomForm:${view.roomId ?? 'new'}`,
    title:
      room === undefined
        ? t('library.areas.addRoom', 'Add room')
        : t('library.areas.editRoom', 'Edit room'),
    body: <RoomFormBody view={view} context={context} onSubmit={submit} />,
    footer,
  };
}
