/**
 * The areas: the house, the floors in it, the rooms on each floor.
 *
 * There is one house, so the page is the house's page: its card at the top - where it stands on a
 * map, the ring of the map kept on the hub, what it holds, the devices still in no room - then a
 * block per floor, lowest first, with its rooms as tiles in the order the owner dragged them into.
 * A tile opens its room in a dialog that grows out of it; every dialog of the page is one
 * (`AreasDialogs`), which moves between its views. Until the house exists the page asks for it;
 * until it has floors, it offers the usual shapes of a house.
 *
 * Placing the house is what fetches the map around it: a house that moved (or whose ring changed)
 * gets its map fetched onto the hub at once, in the background, and the card says so until it is
 * done; a map found half-fetched is finished without being asked.
 *
 * The search finds rooms by name, a floor by name (all its rooms then), and rooms by the devices in
 * them ("Lampada" finds Sala, and says so); devices in no room that match are offered too.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import type { AreaView } from '@nebulahome/contracts';
import { AppIcon, Button, matchesQuery, NoMatches, SearchField, toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { toMessage } from '@/lib/error-message';
import { useListState, type ListCodec } from '@/lib/use-list-state';
import {
  createArea,
  fetchTileStatus,
  LIBRARY_QUERY_KEYS,
  prefetchTiles,
  updateArea,
} from '@/library/api';
import { AreasDialogs, type AreasOpening } from '@/routes/library/areas/areas-dialogs';
import {
  FloorBlock,
  FloorOnboarding,
  presetFloorName,
  type ShownRoom,
} from '@/routes/library/areas/floor-block';
import { editFloorForm, newFloorForm } from '@/routes/library/areas/floor-view';
import { HouseCard } from '@/routes/library/areas/house-card';
import { looseView } from '@/routes/library/areas/loose-dialog';
import { editRoomForm, newRoomForm } from '@/routes/library/areas/room-form-view';
import { roomView } from '@/routes/library/areas/room-view';
import { useFlip } from '@/routes/library/areas/use-flip';
import {
  moveRoom,
  placesOf,
  stepRoom,
  useRoomDrag,
  type RoomOrder,
} from '@/routes/library/areas/use-room-drag';
import { useRoomSummaries, type RoomDevice } from '@/routes/library/areas/use-room-summaries';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { houseView } from '@/routes/library/house-dialog';
import { LibraryPage } from '@/routes/library/library-page';

/** How often the map's state is read again while it is being fetched. */
const TILE_POLL_MS = 3000;

/** How long a tile's ring plays after a change, and a little more. */
const PULSE_MS = 950;

/** How long a move takes, and a sibling making room for a dragged tile. */
const MOVE_MS = 360;
const DRAG_MOVE_MS = 220;

/** How the page's search lives in the address. */
const AREA_SEARCH_CODEC: ListCodec<{ readonly q: string }> = {
  keys: ['q'],

  /**
   * Reads the search.
   *
   * @param params - The query.
   * @returns What was typed.
   */
  read: (params) => ({ q: params.get('q') ?? '' }),

  /**
   * Writes the search, when there is one.
   *
   * @param filter - What was typed.
   * @returns The query entries.
   */
  write: (filter) => (filter.q === '' ? {} : { q: filter.q }),
};

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function AreasPage() {
  const { t } = useTranslation();

  const can = useSession((state) => state.can);
  const canWrite = can('area:write');
  const queryClient = useQueryClient();
  const { tree, areas, rooms, loose, icons, isPending, isError } = useRoomSummaries();
  const roomIcons = useCatalogueIcons(areas.map((area) => area.icon));
  const [{ q }, setFilter] = useListState(AREA_SEARCH_CODEC);
  const [opening, setOpening] = useState<AreasOpening | null>(null);
  const [pulsed, setPulsed] = useState<string | null>(null);
  const [isPresetBusy, setPresetBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<string | null>(null);
  const scrollTo = useRef<string | null>(null);
  const house = tree?.house;
  const isPlaced = typeof house?.latitude === 'number' && typeof house.longitude === 'number';
  const isSearching = q.trim() !== '';

  // The rooms of each floor in the order the owner set.
  const order: RoomOrder = new Map(
    (tree?.floors ?? []).map((node) => [
      node.floor.id,
      [...node.rooms].sort((one, other) => one.sortOrder - other.sortOrder).map((room) => room.id),
    ]),
  );
  const roomsById = new Map(
    areas.filter((area) => area.kind === 'room').map((area) => [area.id, area]),
  );

  const caching = useMutation({
    /**
     * Fetches the map around the house onto the hub's disk.
     *
     * @param houseId - The house.
     * @returns What the fetch did.
     */
    mutationFn: async (houseId: string) => prefetchTiles(houseId),

    /** Reads the state of the buffer again, whatever the fetch managed. */
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.tiles });
    },
  });

  const tiles = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.tiles, house?.id ?? ''],
    /**
     * Reads how much of the map around the house is on disk.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request when the page goes away.
     * @returns The state of the buffer.
     */
    queryFn: async ({ signal }) => fetchTileStatus(house?.id ?? '', signal),
    enabled: house !== undefined && isPlaced,
    // Read again while a fetch runs, so the card knows when it is done.
    refetchInterval: caching.isPending ? TILE_POLL_MS : false,
  });

  const resumedFor = useRef<string | null>(null);
  const houseId = house?.id;
  const isIncomplete = tiles.data !== undefined && tiles.data.cached < tiles.data.total;
  const { mutate: cache, isPending: isCaching } = caching;

  useEffect(() => {
    // A map left half-fetched - the hub restarted mid-way, the internet dropped - is finished in
    // the background the first time the page sees it, once per visit rather than on a loop.
    if (houseId !== undefined && isIncomplete && !isCaching && resumedFor.current !== houseId) {
      resumedFor.current = houseId;
      cache(houseId);
    }
  }, [houseId, isIncomplete, isCaching, cache]);

  // The ring plays once; cleared after it, so the next change to the same room plays it again.
  useEffect(() => {
    if (pulsed === null) {
      return undefined;
    }

    const timer = globalThis.setTimeout(() => {
      setPulsed(null);
    }, PULSE_MS);

    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [pulsed]);

  /**
   * Puts the rooms in an order: at once on the page, then on the hub, with Undo.
   *
   * @param roomId - The room that moved.
   * @param next - The order it makes.
   */
  const reorder = (roomId: string, next: RoomOrder): void => {
    const places = placesOf(next, roomsById);
    const room = roomsById.get(roomId);

    if (places.length === 0 || room === undefined) {
      return;
    }

    const before = areas;
    const moved = new Map(
      areas.map((area) => {
        const place = places.find((each) => each.id === area.id);

        return [
          area.id,
          place === undefined
            ? area
            : {
                ...area,
                sortOrder: place.change.sortOrder ?? area.sortOrder,
                parentId: place.change.parentId ?? area.parentId,
              },
        ];
      }),
    );
    const undo = placesOf(order, new Map([...moved].filter(([, area]) => area.kind === 'room')));

    // Shown at once; the hub is told after.
    queryClient.setQueryData(LIBRARY_QUERY_KEYS.areas, [...moved.values()]);
    setPulsed(roomId);

    /**
     * Sends the places.
     *
     * @param changes - What each room gets.
     */
    const send = async (changes: typeof places): Promise<void> => {
      await Promise.all(changes.map(async (each) => updateArea(each.id, each.change)));
      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.areas });
    };

    send(places).then(
      () => {
        toast.success({
          title: t('library.areas.moved', '{{room}} moved', { room: room.name }),
          action: {
            label: t('common.undo', 'Undo'),

            /** Puts every room back where it was. */
            onSelect: () => {
              void send(undo);
            },
          },
        });
      },
      (error: unknown) => {
        queryClient.setQueryData(LIBRARY_QUERY_KEYS.areas, before);
        toast.error({
          title: t('library.areas.couldNotMoveRoom', 'Could not move {{room}}', {
            room: room.name,
          }),
          message: toMessage(error),
        });
      },
    );
  };

  const drag = useRoomDrag(order, canWrite && !isSearching, reorder);

  useFlip(body, drag.draggedId === null ? MOVE_MS : DRAG_MOVE_MS);

  // A room moved from the keyboard keeps the focus; a new floor is brought into view.
  useLayoutEffect(() => {
    if (focusAfter.current !== null) {
      body.current
        ?.querySelector<HTMLElement>(`[data-room="${focusAfter.current}"] > button`)
        ?.focus();
      focusAfter.current = null;
    }

    if (scrollTo.current !== null) {
      const floor = body.current?.querySelector(`[data-flip="floor:${scrollTo.current}"]`);

      if (floor !== null && floor !== undefined) {
        scrollTo.current = null;
        floor.scrollIntoView({
          block: 'center',
          behavior: globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'auto'
            : 'smooth',
        });
      }
    }
  });

  /**
   * Makes the floors of a shape of house.
   *
   * @param levels - The floors' levels.
   */
  const makeFloors = async (levels: readonly number[]): Promise<void> => {
    if (house === undefined) {
      return;
    }

    setPresetBusy(true);

    try {
      await Promise.all(
        levels.map(async (level) =>
          createArea({ kind: 'floor', name: presetFloorName(t, level), parentId: house.id, level }),
        ),
      );

      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.areas });
    } catch (error) {
      toast.error({
        title: t('library.areas.couldNotMakeFloors', 'Could not make the floors'),
        message: toMessage(error),
      });
    } finally {
      setPresetBusy(false);
    }
  };

  // What the search shows: each floor's rooms with the devices found in them.
  const floors = (tree?.floors ?? []).flatMap((node) => {
    const isFloorFound = isSearching && matchesQuery([node.floor.name], q);
    const shown = (drag.shown.get(node.floor.id) ?? []).flatMap((id): ShownRoom[] => {
      const summary = rooms.get(id);

      if (summary === undefined) {
        return [];
      }

      const hits = isSearching
        ? summary.devices.filter((item) => matchesQuery([item.device.name], q))
        : [];

      return !isSearching || isFloorFound || matchesQuery([summary.room.name], q) || hits.length > 0
        ? [{ summary, hits }]
        : [];
    });

    return !isSearching || isFloorFound || shown.length > 0 ? [{ node, rooms: shown }] : [];
  });
  const looseHits: readonly RoomDevice[] = isSearching
    ? loose.filter((item) => matchesQuery([item.device.name], q))
    : [];
  const floorCount = tree?.floors.length ?? 0;
  const roomCount = (tree?.floors ?? []).reduce((sum, node) => sum + node.rooms.length, 0);
  const placedCount = [...rooms.values()].reduce((sum, each) => sum + each.devices.length, 0);

  /**
   * Opens a view of the dialog.
   *
   * @param view - The view.
   * @param origin - What it grows out of.
   */
  const open = (view: AreasOpening['view'], origin: HTMLElement | null): void => {
    setOpening({ view, origin });
  };

  const looseWho = (() => {
    const [first] = looseHits;

    return looseHits.length === 1 && first !== undefined
      ? first.device.name
      : t('library.areas.devices', {
          count: looseHits.length,
          defaultValue_one: '{{count}} device',
          defaultValue_other: '{{count}} devices',
        });
  })();

  const chooseRoomButton = (
    <Button
      size="compact"
      onClick={(event) => {
        open(looseView(q), event.currentTarget);
      }}
    >
      {t('library.areas.chooseARoom', 'Choose a room')}
    </Button>
  );

  return (
    <>
      <LibraryPage
        title={t('library.areas.areas', 'Areas')}
        counted={(count) =>
          t('library.areas.floors', {
            count,
            defaultValue_one: '{{count}} floor',
            defaultValue_other: '{{count}} floors',
          })
        }
        count={isPending || floorCount === 0 ? undefined : floorCount}
        summary={
          floorCount === 0
            ? []
            : [
                t('library.areas.rooms', {
                  count: roomCount,
                  defaultValue_one: '{{count}} room',
                  defaultValue_other: '{{count}} rooms',
                }),
              ]
        }
        tools={
          tree === null ? undefined : (
            <SearchField
              placeholder={t('library.areas.searchPlaceholder', 'Search rooms, devices…')}
              label={t('library.areas.searchLabel', 'Search rooms and devices')}
              value={q}
              // As wide as the other pages' searches with a button in them.
              {...(canWrite ? { className: 'w-[min(24rem,calc(100vw-12rem))] lg:w-96' } : {})}
              action={
                canWrite ? (
                  <Button
                    size="compact"
                    className="shrink-0"
                    onClick={(event) => {
                      open(newFloorForm(tree), event.currentTarget);
                    }}
                  >
                    <AppIcon id="plus" size={14} />
                    {/* A phone keeps the room for the search it sits in: the plus alone. */}
                    <span className="max-sm:sr-only">
                      {t('library.areas.addFloor', 'Add floor')}
                    </span>
                  </Button>
                ) : undefined
              }
              onChange={(next) => {
                setFilter({ q: next });
              }}
            />
          )
        }
        action={
          canWrite && !isPending && tree === null ? (
            <Button
              onClick={(event) => {
                open(houseView(null), event.currentTarget);
              }}
            >
              <AppIcon id="plus" size={15} />
              {t('library.areas.createYourHouse', 'Create your house')}
            </Button>
          ) : undefined
        }
        isPending={isPending}
        error={
          isError
            ? new Error(t('library.areas.areasCouldNotBe', 'The areas could not be read'))
            : undefined
        }
        isEmpty={tree === null}
        emptyMessage={t(
          'library.areas.noHouseYetCreate',
          'No house yet. Create it and place it on the map, then add its floors and the rooms on each; a device is put in a room from its own dialog.',
        )}
      >
        {tree === null || house === undefined ? null : (
          <div ref={body} className="flex flex-col gap-6.5">
            <HouseCard
              house={house}
              floorCount={floorCount}
              roomCount={roomCount}
              placedCount={placedCount}
              looseCount={loose.length}
              tiles={tiles.data}
              isCaching={isCaching}
              canEdit={canWrite}
              onEdit={(origin) => {
                open(houseView(house), origin);
              }}
              onLoose={(origin) => {
                open(looseView(), origin);
              }}
            />

            {floorCount === 0 ? (
              canWrite ? (
                <FloorOnboarding
                  house={house}
                  isBusy={isPresetBusy}
                  onChoose={(levels) => {
                    void makeFloors(levels);
                  }}
                />
              ) : null
            ) : floors.length === 0 ? (
              <NoMatches
                query={q}
                message={
                  <span className="flex flex-col gap-1">
                    {t('library.areas.noMatch', 'No room or floor matches “{{query}}”.', {
                      query: q.trim(),
                    })}
                    {looseHits.length === 0 ? null : (
                      <span>
                        {looseHits.length === 1 ? (
                          <Trans
                            i18nKey="library.areas.hasNoRoom"
                            defaults="<0>{{who}}</0> has no room yet."
                            values={{ who: looseWho }}
                            components={[<b key="who" className="font-medium text-foreground" />]}
                          />
                        ) : (
                          <Trans
                            i18nKey="library.areas.haveNoRoom"
                            defaults="<0>{{who}}</0> have no room yet."
                            values={{ who: looseWho }}
                            components={[<b key="who" className="font-medium text-foreground" />]}
                          />
                        )}
                      </span>
                    )}
                  </span>
                }
                clearLabel={t('library.areas.clearSearch', 'Clear search')}
                onClear={() => {
                  setFilter({ q: '' });
                }}
                action={looseHits.length === 0 ? undefined : chooseRoomButton}
              />
            ) : (
              <>
                {looseHits.length === 0 ? null : (
                  <div className="flex flex-wrap items-center gap-2.5 rounded-inner border border-warning/25 bg-warning/6 py-2.5 pr-2.5 pl-3.5 text-ui text-foreground-muted">
                    <AppIcon id="inbox" size={16} className="text-warning" />
                    <span className="grow">
                      {looseHits.length === 1 ? (
                        <Trans
                          i18nKey="library.areas.alsoMatches"
                          defaults="<0>{{who}}</0> without a room also matches."
                          values={{ who: looseWho }}
                          components={[<b key="who" className="font-medium text-foreground" />]}
                        />
                      ) : (
                        <Trans
                          i18nKey="library.areas.alsoMatch"
                          defaults="<0>{{who}}</0> without a room also match."
                          values={{ who: looseWho }}
                          components={[<b key="who" className="font-medium text-foreground" />]}
                        />
                      )}
                    </span>
                    {chooseRoomButton}
                  </div>
                )}
                {floors.map(({ node, rooms: shown }) => (
                  <FloorBlock
                    key={node.floor.id}
                    floor={node.floor}
                    rooms={shown}
                    deviceCount={node.rooms.reduce(
                      (sum, room) => sum + (rooms.get(room.id)?.devices.length ?? 0),
                      0,
                    )}
                    query={q}
                    roomIcons={roomIcons}
                    icons={icons}
                    canWrite={canWrite}
                    pulsedId={pulsed}
                    draggedId={drag.draggedId}
                    tileProps={drag.tileProps}
                    gridProps={drag.gridProps(node.floor.id)}
                    onEditFloor={(origin) => {
                      open(editFloorForm(node.floor), origin);
                    }}
                    onOpenRoom={(room: AreaView, origin) => {
                      open(roomView(room.id), origin);
                    }}
                    onEditRoom={(room: AreaView, origin) => {
                      open(editRoomForm(room), origin);
                    }}
                    onAddRoom={(origin) => {
                      open(newRoomForm(node.floor.id), origin);
                    }}
                    onStep={(room, direction) => {
                      const step = stepRoom(order, room.id, direction);

                      if (step !== null) {
                        focusAfter.current = room.id;
                        reorder(room.id, moveRoom(order, room.id, step.floorId, step.index));
                      }
                    }}
                  />
                ))}
              </>
            )}
          </div>
        )}
      </LibraryPage>

      {/*
       * Beside the frame rather than inside it: the frame shows a notice in place of its
       * children while there is no house, and the dialog that makes the house has to open then.
       */}
      {opening === null ? null : (
        <AreasDialogs
          opening={opening}
          tree={tree}
          rooms={rooms}
          loose={loose}
          icons={icons}
          roomIcons={roomIcons}
          areas={areas}
          onClose={() => {
            setOpening(null);
          }}
          onPulse={setPulsed}
          onHouseSaved={(saved, isMoved) => {
            if (isMoved && saved.latitude !== null) {
              resumedFor.current = saved.id;
              cache(saved.id);
            }
          }}
          onFloorAdded={(floorId) => {
            scrollTo.current = floorId;
          }}
        />
      )}
    </>
  );
}
