/**
 * Every dialog of the Areas page, as one: a room, its form, a floor, the house, the devices in no
 * room. One `Modal`, so going from a room to its form and back keeps the card where it is and only
 * moves its width and height while the new content fades in; it opens out of the tile, the pill or
 * the button that asked for it, and on a phone it is a sheet.
 *
 * Each view keeps what it holds - a draft, a search, the ticks - in the view itself, so Cancel goes
 * back to the one it came from as it was left. Escape steps back one (an open picker first, then
 * the delete question, then the view before); the close button and the backdrop shut them all.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { AreaView } from '@nebulahome/contracts';
import { Modal } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import type { HouseTree } from '@/lib/area-tree';
import { floorFrame, type FloorView } from '@/routes/library/areas/floor-view';
import { looseFrame, type LooseView } from '@/routes/library/areas/loose-dialog';
import { roomFormFrame, type RoomFormView } from '@/routes/library/areas/room-form-view';
import { roomFrame, type RoomView } from '@/routes/library/areas/room-view';
import type { RoomDevice, RoomSummary } from '@/routes/library/areas/use-room-summaries';
import type { DeviceIcons } from '@/routes/library/device-icon';
import { houseFrame, type HouseView } from '@/routes/library/house-dialog';

/** A view of the dialog, with what it holds. */
export type AreasView = RoomView | RoomFormView | FloorView | HouseView | LooseView;

/** What opens the dialog: the view it starts in, and the element it grows out of. */
export type AreasOpening = { readonly view: AreasView; readonly origin: HTMLElement | null };

/** What a view puts in the dialog. */
export type AreasFrame = {
  /** Which content this is: a change of it moves the card. */
  readonly key: string;
  readonly title: string;
  readonly description?: ReactNode;
  readonly lead?: ReactNode;
  readonly trail?: ReactNode;
  readonly body: ReactNode;
  readonly footer?: ReactNode;
};

/** What a view reads and does. */
export type AreasDialogContext = {
  readonly t: ReturnType<typeof useTranslation>['t'];
  readonly tree: HouseTree | null;

  /** Each room by id. */
  readonly rooms: ReadonlyMap<string, RoomSummary>;

  /** The devices in no room. */
  readonly loose: readonly RoomDevice[];

  /** The devices' icons, and the rooms'. */
  readonly icons: DeviceIcons;
  readonly roomIcons: DeviceIcons;
  readonly queryClient: QueryClient;

  /** Whether the viewer may change areas. */
  readonly canWrite: boolean;

  /**
   * An area by id.
   *
   * @param areaId - Its id.
   * @returns The area, or undefined once it is gone.
   */
  readonly areaOf: (areaId: string) => AreaView | undefined;

  /**
   * Changes what the view holds, while it is still the one shown.
   *
   * @param kind - Which view.
   * @param change - From the view as it is to the view as it becomes.
   */
  readonly update: <TKind extends AreasView['kind']>(
    kind: TKind,
    change: (view: Extract<AreasView, { readonly kind: TKind }>) => AreasView,
  ) => void;

  /**
   * Moves to another view.
   *
   * @param view - The view.
   */
  readonly go: (view: AreasView) => void;

  /** Goes back to the view this one came from, or shuts the dialog. */
  readonly cancel: () => void;

  /** Shuts every view. */
  readonly closeAll: () => void;

  /**
   * Rings a room's tile once.
   *
   * @param roomId - The room.
   */
  readonly pulse: (roomId: string) => void;

  /**
   * The house was saved.
   *
   * @param house - The house as it now stands.
   * @param isMoved - Whether it moved or its ring changed: its map is fetched again.
   */
  readonly onHouseSaved: (house: AreaView, isMoved: boolean) => void;

  /**
   * A floor was added: the page brings it into view.
   *
   * @param floorId - The floor.
   */
  readonly onFloorAdded: (floorId: string) => void;
};

/** What the dialog needs. */
export type AreasDialogsProps = {
  readonly opening: AreasOpening;
  readonly tree: HouseTree | null;
  readonly rooms: ReadonlyMap<string, RoomSummary>;
  readonly loose: readonly RoomDevice[];
  readonly icons: DeviceIcons;
  readonly roomIcons: DeviceIcons;
  readonly areas: readonly AreaView[];
  readonly onClose: () => void;
  readonly onPulse: (roomId: string) => void;
  readonly onHouseSaved: (house: AreaView, isMoved: boolean) => void;
  readonly onFloorAdded: (floorId: string) => void;
};

/**
 * The area a view is about, when it is about one.
 *
 * @param view - The view.
 * @returns Its area's id, or null.
 */
function areaIdOf(view: AreasView): string | null {
  switch (view.kind) {
    case 'room': {
      return view.roomId;
    }
    case 'roomForm': {
      return view.roomId;
    }
    case 'floor': {
      return view.floorId;
    }
    default: {
      return null;
    }
  }
}

/**
 * Renders the dialog.
 *
 * @param props - See {@link AreasDialogsProps}.
 * @returns The dialog.
 */
export function AreasDialogs(props: AreasDialogsProps) {
  const { t } = useTranslation();

  const { opening, tree, rooms, loose, icons, roomIcons, areas, onClose } = props;
  const queryClient = useQueryClient();
  const canWrite = useSession((state) => state.can)('area:write');
  const byId = new Map(areas.map((area) => [area.id, area]));
  const [view, setView] = useState<AreasView>(opening.view);

  /** Goes back one view, or shuts the dialog when there is none. */
  const cancel = (): void => {
    if (view.back === undefined) {
      onClose();
    } else {
      setView(view.back);
    }
  };

  const context: AreasDialogContext = {
    t,
    tree,
    rooms,
    loose,
    icons,
    roomIcons,
    queryClient,
    canWrite,

    /**
     * An area by id.
     *
     * @param areaId - Its id.
     * @returns The area, or undefined once it is gone.
     */
    areaOf: (areaId) => byId.get(areaId),
    pulse: props.onPulse,
    onHouseSaved: props.onHouseSaved,
    onFloorAdded: props.onFloorAdded,
    closeAll: onClose,
    go: setView,
    cancel,

    /**
     * Changes what the view holds, while it is still the one shown.
     *
     * @param kind - Which view.
     * @param change - From the view as it is to the view as it becomes.
     */
    update: (kind, change) => {
      setView((current) =>
        current.kind === kind
          ? change(current as Extract<AreasView, { kind: typeof kind }>)
          : current,
      );
    },
  };

  // The area went while it was open - deleted, here or elsewhere: nothing is left to show.
  const areaId = areaIdOf(view);
  const isGone = areaId !== null && !byId.has(areaId);

  useEffect(() => {
    if (isGone) {
      onClose();
    }
  }, [isGone, onClose]);

  if (isGone) {
    return null;
  }

  const frame =
    view.kind === 'room'
      ? roomFrame(view, context)
      : view.kind === 'roomForm'
        ? roomFormFrame(view, context)
        : view.kind === 'floor'
          ? floorFrame(view, context)
          : view.kind === 'house'
            ? houseFrame(view, context)
            : looseFrame(view, context);

  /** Escape: the delete question first, then the view before, then the dialog. */
  const onEscape = (): void => {
    if ((view.kind === 'roomForm' || view.kind === 'floor') && view.isConfirming) {
      context.update(view.kind, (current) => ({ ...current, isConfirming: false }));
    } else {
      cancel();
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      onEscape={onEscape}
      layout="card"
      isSheetOnPhone
      origin={opening.origin}
      view={frame.key}
      size="brief"
      title={frame.title}
      description={frame.description}
      lead={frame.lead}
      trail={frame.trail}
      footer={frame.footer}
    >
      {frame.body}
    </Modal>
  );
}
