/**
 * One floor of the Areas page: its name and what is on it, a pencil that edits it, and its rooms
 * as tiles in the order the owner set - each tile its room's icon in its colour, its reading, its
 * name, what is in it (or, found by a search through one of its devices, which) and the icons of
 * its devices - then the Add room tile. Tiles drag to another place or floor (`useRoomDrag`), and
 * Alt+Up / Alt+Down moves one from the keyboard.
 *
 * Also here: the onboarding a house with no floors shows, which makes the floors in one press.
 */
import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { AreaView } from '@nebulahome/contracts';
import {
  AddTile,
  AppIcon,
  Card,
  ChoiceCard,
  ChoiceCards,
  GROUP_TILE_GRID_DENSE,
  GroupTile,
  IconButton,
  markMatch,
  queryWords,
} from '@nebulahome/ui';

import { numberFormat } from '@/i18n/formatters';
import { ROOM_COLORS, ROOM_ICON_FALLBACK, roomColorOf } from '@/lib/room-icons';
import { FloorGlyph } from '@/routes/library/areas/floor-glyph';
import type { RoomDevice, RoomSummary } from '@/routes/library/areas/use-room-summaries';
import { DeviceIcon, type DeviceIcons } from '@/routes/library/device-icon';

/** How a search's words are marked in a name. */
export const AREA_MARK = 'rounded-[3px] bg-primary/30 px-px text-foreground';

/** The Add room tile's sample glyphs, dropped into its slots under the pointer. */
export const ADD_ROOM_SLOTS = ['lightbulb', 'thermometer', 'plug', 'blinds', 'speaker'] as const;

/** A room on the page: its summary and the devices a search found in it. */
export type ShownRoom = {
  readonly summary: RoomSummary;
  readonly hits: readonly RoomDevice[];
};

/** What a floor needs. */
export type FloorBlockProps = {
  readonly floor: AreaView;
  readonly rooms: readonly ShownRoom[];

  /** How many devices are on the floor, all its rooms counted. */
  readonly deviceCount: number;
  readonly query: string;

  /** The rooms' icons, and the devices'. */
  readonly roomIcons: DeviceIcons;
  readonly icons: DeviceIcons;
  readonly canWrite: boolean;

  /** The room whose tile rings, after a change. */
  readonly pulsedId: string | null;

  /** The room being dragged. */
  readonly draggedId: string | null;

  /** What a tile takes to be dragged. */
  readonly tileProps: (roomId: string) => {
    readonly draggable: boolean;
    readonly onDragStart: (event: DragEvent<HTMLElement>) => void;
    readonly onDragEnd: () => void;
  };

  /** What the grid takes to be dropped on. */
  readonly gridProps: {
    readonly onDragOver: (event: DragEvent<HTMLElement>) => void;
    readonly onDrop: (event: DragEvent<HTMLElement>) => void;
  };
  readonly onEditFloor: (origin: HTMLElement) => void;
  readonly onOpenRoom: (room: AreaView, origin: HTMLElement) => void;
  readonly onEditRoom: (room: AreaView, origin: HTMLElement) => void;
  readonly onAddRoom: (origin: HTMLElement) => void;

  /** Alt+Up / Alt+Down on a tile. */
  readonly onStep: (room: AreaView, direction: -1 | 1) => void;
};

/**
 * Renders a floor.
 *
 * @param props - See {@link FloorBlockProps}.
 * @returns The floor.
 */
export function FloorBlock(props: FloorBlockProps) {
  const { t } = useTranslation();

  const {
    floor,
    rooms,
    deviceCount,
    query,
    roomIcons,
    icons,
    canWrite,
    pulsedId,
    draggedId,
    tileProps,
    gridProps,
    onEditFloor,
    onOpenRoom,
    onEditRoom,
    onAddRoom,
    onStep,
  } = props;
  const words = queryWords(query);
  const isSearching = words.length > 0;
  const devicesWord = t('library.areas.devices', {
    count: deviceCount,
    defaultValue_one: '{{count}} device',
    defaultValue_other: '{{count}} devices',
  });
  const line =
    rooms.length === 0 && !isSearching
      ? deviceCount === 0
        ? t('library.areas.noRoomsYet', 'No rooms yet')
        : t('library.areas.noRoomsAnd', 'No rooms yet · {{devices}}', { devices: devicesWord })
      : deviceCount === 0
        ? t('library.areas.roomCount', {
            count: rooms.length,
            defaultValue_one: '{{count}} room',
            defaultValue_other: '{{count}} rooms',
          })
        : t('library.areas.roomsAndDevices', '{{rooms}} · {{devices}}', {
            rooms: t('library.areas.roomCount', {
              count: rooms.length,
              defaultValue_one: '{{count}} room',
              defaultValue_other: '{{count}} rooms',
            }),
            devices: devicesWord,
          });

  /**
   * The line under a room's name: what is in it, or the device a search found.
   *
   * @param shown - The room.
   * @returns The line.
   */
  const subtitleOf = (shown: ShownRoom): ReactNode => {
    const { summary, hits } = shown;
    const [first] = hits;

    if (first !== undefined) {
      return (
        <span className="flex items-center gap-1 text-foreground">
          <AppIcon id="search" size={13} className="shrink-0" />
          <span className="truncate">{markMatch(first.device.name, words, AREA_MARK)}</span>
          {hits.length > 1 ? <span>+{hits.length - 1}</span> : null}
        </span>
      );
    }

    if (summary.devices.length === 0) {
      return t('library.areas.noDevices', 'No devices');
    }

    const count = t('library.areas.devices', {
      count: summary.devices.length,
      defaultValue_one: '{{count}} device',
      defaultValue_other: '{{count}} devices',
    });

    return summary.onCount === 0
      ? count
      : t('library.areas.devicesOn', '{{devices}} · {{on}} on', {
          devices: count,
          on: summary.onCount,
        });
  };

  /**
   * The reading at a tile's top right.
   *
   * @param summary - The room.
   * @returns The temperature and humidity, or nothing without a thermometer.
   */
  const asideOf = (summary: RoomSummary): ReactNode =>
    summary.temperature === undefined ? undefined : (
      <span className="flex flex-col items-end leading-[1.1]">
        <span className="text-headline-sm font-semibold tracking-[-0.01em] text-foreground tabular">
          {t('library.areas.degrees', '{{degrees}}°', {
            degrees: numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
              summary.temperature,
            ),
          })}
        </span>
        {summary.humidity === undefined ? null : (
          <span className="mt-1 flex items-center gap-1 text-ui-sm text-foreground-muted">
            <AppIcon id="droplets" size={13} />
            {numberFormat({ style: 'percent', maximumFractionDigits: 0 }).format(
              summary.humidity / 100,
            )}
          </span>
        )}
      </span>
    );

  /**
   * Moves a tile's room with Alt+Up / Alt+Down.
   *
   * @param room - The room.
   * @param event - The key.
   */
  const onTileKey = (room: AreaView, event: KeyboardEvent<HTMLElement>): void => {
    if (!event.altKey || isSearching || !canWrite) {
      return;
    }

    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      onStep(room, event.key === 'ArrowUp' ? -1 : 1);
    }
  };

  return (
    <section data-flip={`floor:${floor.id}`} aria-label={floor.name} className="grid gap-3">
      <div className="flex items-center gap-3 px-0.5">
        <div className="flex min-w-0 grow flex-col">
          <h3 className="truncate text-title font-semibold text-foreground">
            {markMatch(floor.name, words, AREA_MARK)}
          </h3>
          <p className="text-ui-sm text-foreground-muted">{line}</p>
        </div>
        {canWrite ? (
          <IconButton
            label={t('library.areas.editName', 'Edit {{name}}', { name: floor.name })}
            title={t('library.areas.editFloor', 'Edit floor')}
            onClick={(event) => {
              onEditFloor(event.currentTarget);
            }}
          >
            <AppIcon id="pencil" size={15} />
          </IconButton>
        ) : null}
      </div>

      <div className={GROUP_TILE_GRID_DENSE} {...gridProps}>
        {rooms.map((shown) => {
          const { room } = shown.summary;

          return (
            <GroupTile
              key={room.id}
              data-flip={`room:${room.id}`}
              data-room={room.id}
              {...tileProps(room.id)}
              onKeyDown={(event) => {
                onTileKey(room, event);
              }}
              icon={
                <DeviceIcon
                  icon={room.icon === null ? undefined : roomIcons.get(room.icon)}
                  fallback={ROOM_ICON_FALLBACK}
                  size={20}
                />
              }
              color={roomColorOf(room)}
              title={markMatch(room.name, words, AREA_MARK)}
              subtitle={subtitleOf(shown)}
              aside={asideOf(shown.summary)}
              members={shown.summary.devices.map((each) => ({
                key: each.device.id,
                icon: (
                  <DeviceIcon
                    icon={each.device.icon === null ? undefined : icons.get(each.device.icon)}
                    device={each.device}
                    size={15}
                  />
                ),
                isOn: each.isOn,
              }))}
              openLabel={t('library.areas.openName', 'Open {{name}}', { name: room.name })}
              onOpen={(tile) => {
                onOpenRoom(room, tile);
              }}
              {...(canWrite
                ? {
                    editLabel: t('library.areas.editName', 'Edit {{name}}', { name: room.name }),

                    /**
                     * Edits the room out of its tile.
                     *
                     * @param tile - The tile.
                     */
                    onEdit: (tile: HTMLElement) => {
                      onEditRoom(room, tile);
                    },
                    editAt: 'bottom' as const,
                  }
                : {})}
              isHighlighted={pulsedId === room.id}
              isGhost={draggedId === room.id}
            />
          );
        })}
        {!isSearching && canWrite ? (
          <div data-flip={`add:${floor.id}`} className="grid">
            <AddTile
              label={t('library.areas.addRoom', 'Add room')}
              ariaLabel={t('library.areas.addRoomTo', 'Add a room to {{floor}}', {
                floor: floor.name,
              })}
              colors={ROOM_COLORS}
              slots={ADD_ROOM_SLOTS.map((icon) => (
                <AppIcon key={icon} id={icon} size={14} />
              ))}
              aside={
                <span className="flex flex-col items-end leading-[1.1]">
                  <span className="text-headline-sm font-semibold">—°</span>
                  <span className="mt-1 flex items-center gap-1 text-ui-sm">
                    <AppIcon id="droplets" size={13} />
                    —%
                  </span>
                </span>
              }
              onPress={onAddRoom}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The shapes a house is offered, as the levels of its floors. */
const PRESETS = [
  { id: 'one', levels: [0] },
  { id: 'two', levels: [0, 1] },
  { id: 'base', levels: [-1, 0, 1] },
  { id: 'three', levels: [0, 1, 2] },
] as const;

/** What the onboarding needs. */
export type FloorOnboardingProps = {
  readonly house: AreaView;

  /** Whether the floors are being made. */
  readonly isBusy: boolean;

  /** Makes the floors of a shape. */
  readonly onChoose: (levels: readonly number[]) => void;
};

/**
 * Names a storey by its level.
 *
 * @param t - The translator.
 * @param level - The level.
 * @returns "Ground floor", "First floor", "Basement"...
 */
export function presetFloorName(t: ReturnType<typeof useTranslation>['t'], level: number): string {
  switch (level) {
    case -1: {
      return t('library.areas.basement', 'Basement');
    }
    case 0: {
      return t('library.areas.groundFloor', 'Ground floor');
    }
    case 1: {
      return t('library.areas.firstFloor', 'First floor');
    }
    default: {
      return t('library.areas.secondFloor', 'Second floor');
    }
  }
}

/**
 * Renders the onboarding of a house with no floors.
 *
 * @param props - See {@link FloorOnboardingProps}.
 * @returns The card.
 */
export function FloorOnboarding(props: FloorOnboardingProps) {
  const { t } = useTranslation();
  const { house, isBusy, onChoose } = props;
  const titles: Record<(typeof PRESETS)[number]['id'], string> = {
    one: t('library.areas.presetOne', 'One floor'),
    two: t('library.areas.presetTwo', 'Two floors'),
    base: t('library.areas.presetBasement', 'With a basement'),
    three: t('library.areas.presetThree', 'Three floors'),
  };

  return (
    <Card radius="panel" className="flex flex-col gap-4 p-6">
      <div className="flex flex-col gap-1">
        <h3 className="text-title font-semibold text-foreground">
          {t('library.areas.whichFloors', 'Which floors does {{house}} have?', {
            house: house.name,
          })}
        </h3>
        <p className="text-ui-sm text-foreground-muted">
          {t(
            'library.areas.pickShape',
            'Pick the closest shape. Names and levels can change later, and floors can be added or removed at any time.',
          )}
        </p>
      </div>
      <ChoiceCards
        label={t('library.areas.shapes', 'Shapes of house')}
        className="grid grid-cols-[repeat(auto-fill,minmax(11.875rem,1fr))] gap-3"
      >
        {PRESETS.map((preset) => (
          <ChoiceCard
            key={preset.id}
            isChosen={false}
            isDisabled={isBusy}
            isLifted
            className="flex-col items-stretch"
            onSelect={() => {
              onChoose(preset.levels);
            }}
          >
            <span className="flex w-full flex-col gap-2">
              <FloorGlyph levels={preset.levels} />
              <span className="font-semibold text-foreground">{titles[preset.id]}</span>
              <span className="text-caption text-foreground-muted">
                {[...preset.levels]
                  .reverse()
                  .map((level) => presetFloorName(t, level))
                  .join(' · ')}
              </span>
            </span>
          </ChoiceCard>
        ))}
      </ChoiceCards>
    </Card>
  );
}
