/**
 * The room picker: a field that shows the chosen room and its floor, and the panel it drops - the
 * rooms under their floors in name order, a search that folds accents and can turn into
 * "Add “x”", the recent rooms, and an Add room form that takes the panel's place.
 *
 * Variants turn on choosing a whole floor or the whole house (what a scene or a dashboard card may
 * stand on) and say what "none" is called, or that there is none. The values are area ids, or keys
 * (`by="key"`) where the caller stores keys. The panel is exported alone for the Areas page, which
 * hangs it off its Move buttons.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import type { AreaView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  FieldShell,
  FormMessage,
  GroupLabel,
  IconWell,
  PickerFooterAction,
  PickerPanel,
  PickerTrigger,
  type PickerOption,
  type PickerSection,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { recentRoomIds, roomSections, twinRoomNames } from '@/lib/area-tree';
import { toMessage } from '@/lib/error-message';
import { ROOM_ICON_FALLBACK, roomColorOf } from '@/lib/room-icons';
import { foldForSearch } from '@/lib/search-text';
import { signalled } from '@/lib/signalled';
import { createArea, fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { newRoomDraft, RoomFormFields, type RoomDraft } from '@/routes/library/room-form';
import { useAreas } from '@/routes/library/use-areas';

/** The variants every room picker takes. */
export type RoomPickerVariants = {
  /** What the values are: area ids (default) or keys. */
  readonly by?: 'id' | 'key';

  /** The leading row for no value: "No room" by default; null for no such row. */
  readonly none?: string | null;

  /** A "Whole house" row in the leading block. */
  readonly canPickHouse?: boolean;

  /** A "Whole floor" row heading each floor. */
  readonly canPickFloors?: boolean;

  /** The rooms of the latest-added devices, as chips over the list. */
  readonly hasRecents?: boolean;

  /** Whether a room can be made from here; whether the person may change areas when not said. */
  readonly canAddRoom?: boolean;

  /** The floor the Add room form starts on (an id or a key, as `by` says). */
  readonly addRoomFloor?: string | null;
};

/** What the field needs. */
export type RoomPickerProps = RoomPickerVariants & {
  readonly label: string;
  readonly isLabelHidden?: boolean;

  /** How tall the closed field is: 44 px, or 38 beside the kit's other fields. */
  readonly size?: 'large' | 'medium';
  readonly hint?: ReactNode;
  readonly error?: string | undefined;

  /** The chosen area; null for the none row. */
  readonly value: string | null;
  readonly onChange: (value: string | null) => void;
  readonly disabled?: boolean;
};

/** What the panel alone needs. */
export type RoomPickerPanelProps = RoomPickerVariants & {
  /** What it hangs off, and is focused again after a pick. */
  readonly anchor: RefObject<HTMLElement | null>;
  readonly isOpen: boolean;
  readonly onClose: () => void;

  /** Above the search: "Put <b>Lamp</b> in". */
  readonly heading?: ReactNode;
  readonly value: string | null;
  readonly onChange: (value: string | null) => void;

  /** In pixels; the anchor's width when left out. */
  readonly width?: number;

  /** The listbox's id, for the trigger's `aria-controls`. */
  readonly listId?: string;

  /** What the search starts with as it opens (a letter typed on the field). */
  readonly startQuery?: string;
};

/** The value of the none row inside the panel. */
const NONE_VALUE = '';

/** The prefix of the Add room rows: `add:` plus the floor, or nothing for "Add “q”". */
const ADD_PREFIX = 'add:';

/** How many recent rooms are offered at most. */
const RECENTS_MAX = 3;

/** How many rooms the house needs before recents are worth showing. */
const RECENTS_FROM = 6;

/**
 * Says how many devices are in a room.
 *
 * @param t - The translator.
 * @param count - How many.
 * @returns "Empty", "1 device", "3 devices".
 */
function devicesWord(t: ReturnType<typeof useTranslation>['t'], count: number): string {
  return count === 0
    ? t('library.roomPicker.empty', 'Empty')
    : t('library.roomPicker.devices', {
        count,
        defaultValue_one: '{{count}} device',
        defaultValue_other: '{{count}} devices',
      });
}

/**
 * Renders the panel.
 *
 * @param props - See {@link RoomPickerPanelProps}.
 * @returns The panel, while open.
 */
export function RoomPickerPanel(props: RoomPickerPanelProps) {
  const { t, i18n } = useTranslation();
  const can = useSession((state) => state.can);

  const {
    anchor,
    isOpen,
    onClose,
    heading,
    value,
    onChange,
    width,
    by = 'id',
    canPickHouse = false,
    canPickFloors = false,
    hasRecents = false,
    canAddRoom = can('area:write'),
    addRoomFloor = null,
    startQuery = '',
  } = props;
  const none = props.none === undefined ? t('library.roomPicker.noRoom', 'No room') : props.none;

  const queryClient = useQueryClient();
  const { areas, tree } = useAreas();
  const ownListId = useId();
  const listId = props.listId ?? ownListId;
  const nameInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(startQuery);
  const [draft, setDraft] = useState<RoomDraft | null>(null);
  const [isCreating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(isOpen);

  // Each opening starts afresh: the search as the caller says, no form.
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);

    if (isOpen) {
      setQuery(startQuery);
      setDraft(null);
      setProblem(null);
    }
  }

  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
    enabled: isOpen && hasRecents,
  });
  const icons = useCatalogueIcons(areas.map((area) => area.icon));
  const isForm = draft !== null;

  // The form takes the panel with its name ready to type in.
  useEffect(() => {
    if (isForm) {
      nameInput.current?.focus();
    }
  }, [isForm]);

  /**
   * The value an area is reported by.
   *
   * @param area - The area.
   * @returns Its id or key.
   */
  const valueOf = (area: AreaView): string => (by === 'id' ? area.id : area.key);

  const byValue = new Map(areas.map((area) => [valueOf(area), area]));
  const chosen = value === null ? undefined : byValue.get(value);
  const floors = tree?.floors ?? [];
  const twins = twinRoomNames(tree);
  const floorNames = new Map(floors.map((node) => [node.floor.id, node.floor.name]));
  const roomCount = floors.reduce((total, node) => total + node.rooms.length, 0);
  const isBlank = query.trim() === '';

  /**
   * Draws an area's glyph.
   *
   * @param area - The area.
   * @param size - In pixels.
   * @returns Its catalogue icon, or the door.
   */
  const glyphOf = (area: AreaView, size: number) => (
    <DeviceIcon
      icon={area.icon === null ? undefined : icons.get(area.icon)}
      fallback={ROOM_ICON_FALLBACK}
      size={size}
    />
  );

  /**
   * The floor of a room that shares its name with a room on another floor.
   *
   * @param room - The room.
   * @returns Its floor's name, or undefined for a room whose name is its own.
   */
  const twinNote = (room: AreaView): string | undefined =>
    twins.has(foldForSearch(room.name)) ? floorNames.get(room.parentId ?? '') : undefined;

  /**
   * A room's row.
   *
   * @param room - The room.
   * @returns The option.
   */
  const roomOption = (room: AreaView): PickerOption => {
    const isChosen = chosen?.id === room.id;
    const color = roomColorOf(room);

    return {
      value: valueOf(room),
      label: room.name,
      lead: isChosen ? (
        <IconWell size={28} tone="solid">
          {glyphOf(room, 15)}
        </IconWell>
      ) : (
        <IconWell size={28} tagColor={color ?? undefined}>
          {glyphOf(room, 15)}
        </IconWell>
      ),
      note: twinNote(room),
      meta: devicesWord(t, room.deviceCount),
    };
  };

  /**
   * An Add room row.
   *
   * @param valueText - Its value: `add:` and a floor, or `add:` alone.
   * @param label - What it says.
   * @returns The option.
   */
  const addOption = (valueText: string, label: string): PickerOption => ({
    value: valueText,
    label,
    lead: (
      <IconWell size={28} tone="primary">
        <AppIcon id="plus" size={15} />
      </IconWell>
    ),
    isAction: true,
  });

  const leading: PickerOption[] = [
    ...(none === null
      ? []
      : [
          {
            value: NONE_VALUE,
            label: none,
            lead: (
              <IconWell size={28} look="dashed">
                <AppIcon id="map-pin-off" size={15} />
              </IconWell>
            ),
          },
        ]),
    ...(canPickHouse && tree !== null
      ? [
          {
            value: valueOf(tree.house),
            label: t('library.roomPicker.wholeHouse', 'Whole house'),
            lead: (
              <IconWell size={28} tone={chosen?.id === tree.house.id ? 'solid' : 'neutral'}>
                <AppIcon id="house" size={15} />
              </IconWell>
            ),
          },
        ]
      : []),
  ];

  const sections: PickerSection[] = roomSections(tree, {
    query,
    canPickFloors,
    locale: i18n.language,
  }).map((section) => ({
    id: section.floor.id,
    heading: section.floor.name,
    options: [
      ...(section.isFloorPick
        ? [
            {
              value: valueOf(section.floor),
              label: t('library.roomPicker.wholeFloor', 'Whole floor'),
              lead: (
                <IconWell size={28} tone={chosen?.id === section.floor.id ? 'solid' : 'neutral'}>
                  <AppIcon id="layers" size={15} />
                </IconWell>
              ),
            },
          ]
        : []),
      ...section.rooms.map(roomOption),
      ...(section.rooms.length === 0 && isBlank && canAddRoom
        ? [
            addOption(
              `${ADD_PREFIX}${section.floor.id}`,
              t('library.roomPicker.addRoom', 'Add room'),
            ),
          ]
        : []),
    ],
  }));

  const folded = foldForSearch(query);
  const isNameTaken = floors.some((node) =>
    node.rooms.some((room) => foldForSearch(room.name) === folded),
  );
  const trailing =
    !isBlank && canAddRoom && floors.length > 0 && !isNameTaken
      ? addOption(
          ADD_PREFIX,
          t('library.roomPicker.addName', 'Add “{{name}}”', { name: query.trim() }),
        )
      : undefined;

  const recents =
    hasRecents && roomCount >= RECENTS_FROM
      ? recentRoomIds(devices.data ?? [], RECENTS_MAX, chosen?.id ?? null).flatMap((id) => {
          const room = areas.find((area) => area.id === id && area.kind === 'room');

          return room === undefined ? [] : [room];
        })
      : [];

  /** Shuts the panel and gives the focus back to what it hangs off. */
  const shut = (): void => {
    onClose();
    anchor.current?.focus();
  };

  /**
   * Picks a value, shuts the panel.
   *
   * @param picked - The value; the none row's for null.
   */
  const pick = (picked: string): void => {
    onChange(picked === NONE_VALUE ? null : picked);
    shut();
  };

  /**
   * Starts the Add room form.
   *
   * @param floorId - The floor it starts on, when an empty floor's row asked.
   * @param name - The name it starts with.
   */
  const startForm = (floorId: string | undefined, name: string): void => {
    const wanted = addRoomFloor === null ? undefined : byValue.get(addRoomFloor)?.id;
    const chosenFloor = chosen?.kind === 'room' ? chosen.parentId : null;
    const start = floorId ?? wanted ?? chosenFloor ?? floors[0]?.floor.id ?? '';

    setDraft(newRoomDraft(start, name.trim()));
    setProblem(null);
  };

  /** Leaves the form for the list, the search ready again. */
  const backToList = (): void => {
    setDraft(null);
    setProblem(null);
  };

  /** Makes the drafted room and picks it. */
  const submit = async (): Promise<void> => {
    if (draft === null || draft.name.trim() === '' || isCreating) {
      return;
    }

    setCreating(true);
    setProblem(null);

    try {
      const room = await createArea({
        kind: 'room',
        name: draft.name.trim(),
        parentId: draft.floorId,
        icon: draft.icon,
        ...(draft.color === null ? {} : { color: draft.color }),
      });

      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.areas });
      pick(valueOf(room));
    } catch (failure: unknown) {
      setProblem(toMessage(failure));
    } finally {
      setCreating(false);
    }
  };

  const top =
    recents.length === 0 ? undefined : (
      <div className="flex flex-col gap-1.5 px-2.5 pt-2 pb-2.5">
        <GroupLabel>{t('library.roomPicker.recent', 'Recent')}</GroupLabel>
        <div className="flex h-7.5 flex-wrap gap-1.5 overflow-hidden">
          {recents.map((room) => (
            <button
              key={room.id}
              type="button"
              tabIndex={-1}
              onClick={() => {
                pick(valueOf(room));
              }}
              className="flex h-7.5 items-center gap-1.5 rounded-pill border border-border-strong bg-surface-raised px-2.5 text-ui-sm text-foreground transition-[background-color,border-color,transform] duration-120 hover:border-primary/35 hover:bg-surface-high active:scale-[.94]"
            >
              {glyphOf(room, 16)}
              {room.name}
              {twinNote(room) === undefined ? null : (
                <span className="text-foreground-subtle">{twinNote(room)}</span>
              )}
            </button>
          ))}
        </div>
      </div>
    );

  return (
    <PickerPanel
      anchor={anchor}
      isOpen={isOpen}
      onClose={onClose}
      listId={listId}
      label={t('library.roomPicker.rooms', 'Rooms')}
      heading={heading}
      query={query}
      onQueryChange={setQuery}
      searchLabel={t('library.roomPicker.searchRooms', 'Search rooms')}
      searchPlaceholder={t('library.roomPicker.searchPlaceholder', 'Search rooms or floors')}
      leading={leading}
      top={top}
      sections={sections}
      trailing={trailing}
      emptyText={t('library.roomPicker.noMatch', 'No room or floor called “{{query}}”.', {
        query: query.trim(),
      })}
      selection={{
        mode: 'single',
        value: value ?? (none === null ? null : NONE_VALUE),
      }}
      onActivate={(option) => {
        if (option.isAction === true) {
          const floorId = option.value.slice(ADD_PREFIX.length);

          startForm(floorId === '' ? undefined : floorId, floorId === '' ? query : '');
        } else {
          pick(option.value);
        }
      }}
      footer={
        canAddRoom && floors.length > 0 ? (
          <PickerFooterAction
            label={t('library.roomPicker.addRoom', 'Add room')}
            onPress={() => {
              startForm(undefined, '');
            }}
          />
        ) : undefined
      }
      onSearchKeyDown={(event) => {
        if (event.key === 'Escape') {
          anchor.current?.focus();
        }
      }}
      {...(width === undefined ? {} : { width })}
      form={
        draft === null ? undefined : (
          // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape in any of the form's fields goes back to the list.
          <div
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                backToList();
              }
            }}
          >
            <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-3 text-ui">
              <IconWell size={28} tone="primary">
                <AppIcon id="plus" size={15} />
              </IconWell>
              <span className="font-semibold text-foreground">
                {t('library.roomPicker.addRoom', 'Add room')}
              </span>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-3.5">
              <RoomFormFields
                draft={draft}
                onChange={setDraft}
                floors={floors}
                isNew
                nameRef={nameInput}
                onSubmit={() => {
                  void submit();
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-border px-3.5 py-3">
              <Button variant="ghost" disabled={isCreating} onClick={backToList}>
                {t('library.roomPicker.cancel', 'Cancel')}
              </Button>
              <Button
                disabled={draft.name.trim() === ''}
                isBusy={isCreating}
                onClick={() => {
                  void submit();
                }}
              >
                {t('library.roomPicker.addRoom', 'Add room')}
              </Button>
            </div>
            {problem === null ? null : <FormMessage className="px-3.5 pb-3">{problem}</FormMessage>}
          </div>
        )
      }
    />
  );
}

/**
 * Renders the field.
 *
 * @param props - See {@link RoomPickerProps}.
 * @returns The field, and its panel when open.
 */
export function RoomPicker(props: RoomPickerProps) {
  const { t } = useTranslation();

  const {
    label,
    isLabelHidden = false,
    size = 'large',
    hint,
    error,
    value,
    onChange,
    disabled = false,
    by = 'id',
    ...variants
  } = props;
  const none = props.none === undefined ? t('library.roomPicker.noRoom', 'No room') : props.none;

  const { areas } = useAreas();
  const icons = useCatalogueIcons(areas.map((area) => area.icon));
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const [isOpen, setOpen] = useState(false);
  const [startQuery, setStartQuery] = useState('');

  const chosen =
    value === null ? undefined : areas.find((area) => (by === 'id' ? area.id : area.key) === value);

  /**
   * The name of the floor a room is on.
   *
   * @param area - The room.
   * @returns The floor's name.
   */
  const floorOf = (area: AreaView): string | undefined =>
    areas.find((each) => each.id === area.parentId)?.name;

  // A dashed well, for none and for what is not there.
  const dashed = (
    <IconWell size={28} look="dashed">
      <AppIcon id="map-pin-off" size={15} />
    </IconWell>
  );

  const face: {
    readonly lead: ReactNode;
    readonly value: ReactNode;
    readonly note?: ReactNode;
    readonly isPlaceholder: boolean;
  } =
    value === null
      ? {
          lead: dashed,
          value: none ?? t('library.roomPicker.chooseRoom', 'Choose a room'),
          isPlaceholder: true,
        }
      : chosen === undefined
        ? {
            lead: dashed,
            value: t('library.roomPicker.unknownRoom', 'Unknown room'),
            isPlaceholder: true,
          }
        : chosen.kind === 'house'
          ? {
              lead: (
                <IconWell size={28}>
                  <AppIcon id="house" size={15} />
                </IconWell>
              ),
              value: t('library.roomPicker.wholeHouse', 'Whole house'),
              isPlaceholder: false,
            }
          : chosen.kind === 'floor'
            ? {
                lead: (
                  <IconWell size={28}>
                    <AppIcon id="layers" size={15} />
                  </IconWell>
                ),
                value: t('library.roomPicker.floorWhole', '{{floor}} · Whole floor', {
                  floor: chosen.name,
                }),
                isPlaceholder: false,
              }
            : {
                lead: (
                  <IconWell size={28} tagColor={roomColorOf(chosen) ?? undefined}>
                    <DeviceIcon
                      icon={chosen.icon === null ? undefined : icons.get(chosen.icon)}
                      fallback={ROOM_ICON_FALLBACK}
                      size={15}
                    />
                  </IconWell>
                ),
                value: chosen.name,
                note: floorOf(chosen),
                isPlaceholder: false,
              };

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint} error={error}>
      {(ids) => (
        <>
          <PickerTrigger
            ref={trigger}
            look="field"
            size={size}
            id={ids.id}
            listId={listId}
            isOpen={isOpen}
            onToggle={() => {
              setStartQuery('');
              setOpen(!isOpen);
            }}
            onTypeahead={(character) => {
              setStartQuery(character);
              setOpen(true);
            }}
            label={label}
            describedBy={ids.describedBy}
            disabled={disabled}
            lead={face.lead}
            value={face.value}
            note={face.note}
            isPlaceholder={face.isPlaceholder}
          />
          <RoomPickerPanel
            {...variants}
            by={by}
            none={none}
            anchor={trigger}
            listId={listId}
            isOpen={isOpen}
            onClose={() => {
              setOpen(false);
            }}
            value={value}
            onChange={onChange}
            startQuery={startQuery}
          />
        </>
      )}
    </FieldShell>
  );
}
