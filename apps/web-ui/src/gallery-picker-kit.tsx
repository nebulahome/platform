/**
 * The gallery's picker kit: the parts the Areas and Tags pages and their pickers are built from,
 * each in every state it has. Development only.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';

import { TAG_COLORS, type TagColor } from '@nebulahome/contracts';
import {
  AddTile,
  AppIcon,
  Checkbox,
  CheckGlyph,
  ChoiceChips,
  MenuButton,
  RadioGroup,
  Button,
  CheckGroup,
  CheckMark,
  CheckRow,
  ChoiceCard,
  ChoiceCards,
  cn,
  ColorSwatches,
  GROUP_TILE_GRID,
  GroupTile,
  type GroupTileMember,
  IconWell,
  Modal,
  ModalActions,
  NEUTRAL_HUE_CLASS,
  pickedSummary,
  PickerFooterAction,
  PickerFooterClear,
  PickerPanel,
  PickerTrigger,
  type PickerOption,
  type PickerSection,
  SearchField,
  Segmented,
  SelectField,
  TAG_HUE_CLASSES,
  TileAction,
  TileChip,
  TileFact,
} from '@nebulahome/ui';

import { BrandMark } from '@/components/brand-mark';
import { BrandTile, type BrandTileProps } from '@/components/brand-tile';
import { useIconFollowsName, type IconRule } from '@/lib/icon-from-name';
import { NameIconField } from '@/routes/library/name-icon-field';

/** Every size an icon well comes in. */
const WELL_SIZES = [26, 28, 32, 36, 40, 44, 48] as const;

/**
 * The box of a checkbox, without a checkbox: empty, ticked, partly ticked, and as a warning.
 *
 * @returns The sample.
 */
export function CheckMarkSample() {
  const [state, setState] = useState<boolean | 'mixed'>(false);

  return (
    <div className="flex items-center gap-4">
      <CheckMark state={false} />
      <CheckMark state />
      <CheckMark state="mixed" />
      <CheckMark state tone="warning" />
      <CheckMark state="mixed" tone="warning" />
      <button
        type="button"
        className="flex items-center gap-2 text-ui-sm text-primary"
        onClick={() => {
          setState(state === false ? true : state === true ? 'mixed' : false);
        }}
      >
        <CheckMark state={state} />
        Press to draw the tick, the dash, and back
      </button>
    </div>
  );
}

/**
 * Icon wells in every size, neutral, solid, dashed, in a tag colour and round.
 *
 * @returns The sample.
 */
export function IconWellVariantsSample() {
  return (
    <div className="flex flex-col gap-3">
      {WELL_SIZES.map((size) => (
        <div key={size} className="flex items-center gap-3">
          <IconWell size={size}>
            <AppIcon id="house" size={16} />
          </IconWell>
          <IconWell size={size} tone="solid">
            <AppIcon id="house" size={16} />
          </IconWell>
          <IconWell size={size} look="dashed">
            <AppIcon id="map-pin" size={16} />
          </IconWell>
          <IconWell size={size} tagColor="teal">
            <AppIcon id="house" size={16} />
          </IconWell>
          <IconWell size={size} tagColor="teal" look="framed">
            <AppIcon id="house" size={16} />
          </IconWell>
          <IconWell size={size} shape="round">
            <AppIcon id="house" size={16} />
          </IconWell>
        </div>
      ))}
    </div>
  );
}

/**
 * The hue each palette colour sets for a wash, and the neutral grey, each as a small washed square.
 *
 * @returns The sample.
 */
export function HueClassesSample() {
  return (
    <div className="flex flex-wrap gap-2">
      {TAG_COLORS.map((color) => (
        <span
          key={color}
          title={color}
          className={cn(
            'size-10 rounded-tile border border-border bg-[radial-gradient(120%_90%_at_0_0,color-mix(in_srgb,var(--hue)_35%,transparent),transparent_70%)]',
            TAG_HUE_CLASSES[color],
          )}
        />
      ))}
      <span
        title="neutral"
        className={cn(
          'size-10 rounded-tile border border-border bg-[radial-gradient(120%_90%_at_0_0,color-mix(in_srgb,var(--hue)_35%,transparent),transparent_70%)]',
          NEUTRAL_HUE_CLASS,
        )}
      />
    </div>
  );
}

/** The eight colours a room offers. */
const ROOM_COLORS: readonly TagColor[] = [
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'violet',
  'pink',
];

/**
 * The palette as a room offers it: Auto and eight colours, small and medium.
 *
 * @returns The sample.
 */
export function ColorSwatchesVariantsSample() {
  const [color, setColor] = useState<TagColor | null>(null);
  const [autoColor, setAutoColor] = useState<TagColor | null>('amber');
  const auto = {
    label: 'Auto',
    color: autoColor,
    /** Chooses Auto: no colour of its own. */
    onChoose: (): void => {
      setColor(null);
    },
  };

  return (
    <div className="flex flex-col gap-4">
      <ColorSwatches
        label="Colour (small)"
        value={color}
        colors={ROOM_COLORS}
        auto={auto}
        onChange={setColor}
      />
      <ColorSwatches
        label="Colour (medium)"
        size="medium"
        value={color}
        colors={ROOM_COLORS}
        auto={auto}
        onChange={setColor}
      />
      <button
        type="button"
        className="w-fit text-ui-sm text-primary"
        onClick={() => {
          setAutoColor(autoColor === 'amber' ? null : 'amber');
        }}
      >
        Toggle what Auto stands for (amber / none)
      </button>
    </div>
  );
}

/**
 * Dialogs that open out of what was pressed, turn into a sheet on a phone, and move from one view
 * to another; the even footer.
 *
 * @returns The sample.
 */
export function ModalMotionSample() {
  const [origin, setOrigin] = useState<HTMLElement | null>(null);
  const [isOpen, setOpen] = useState(false);
  const [view, setView] = useState<'room' | 'form'>('room');

  return (
    <div className="flex flex-wrap gap-3">
      <Button
        variant="ghost"
        onClick={(event) => {
          setOrigin(event.currentTarget);
          setView('room');
          setOpen(true);
        }}
      >
        Open out of this button
      </Button>
      <button
        type="button"
        className="h-24 w-40 rounded-card border border-border bg-surface-raised text-ui"
        onClick={(event) => {
          setOrigin(event.currentTarget);
          setView('room');
          setOpen(true);
        }}
      >
        Open out of this tile
      </button>
      <Modal
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        title={view === 'room' ? 'Kitchen' : 'Edit room'}
        layout="card"
        size={view === 'room' ? 'brief' : 'medium'}
        origin={origin}
        isSheetOnPhone
        view={view}
        footer={
          <ModalActions layout="even">
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(false);
              }}
            >
              Close
            </Button>
            <Button
              onClick={() => {
                setView(view === 'room' ? 'form' : 'room');
              }}
            >
              {view === 'room' ? 'Edit room' : 'Back to the room'}
            </Button>
          </ModalActions>
        }
      >
        {view === 'room' ? (
          <p className="text-ui text-foreground-muted">
            Six devices, two on. Resize the window under 640 px to see the sheet.
          </p>
        ) : (
          <div className="flex flex-col gap-3 text-ui text-foreground-muted">
            <p>
              The form is taller and narrower: the card moves to its size and the form fades in.
            </p>
            <p>Name, icon, floor and colour would go here.</p>
            <p>Back returns to the room.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

/** Rooms to scroll under a sticky search. */
const SAMPLE_ROOMS = [
  'Attic',
  'Bathroom',
  'Bedroom',
  'Cellar',
  'Dining room',
  'Garage',
  'Hall',
  'Kitchen',
  'Laundry',
  'Living room',
  'Office',
  'Pantry',
  'Porch',
  'Studio',
  'Utility room',
];

/**
 * The search box as a 44 px field, and stuck to the top of a dialog's body over a long list.
 *
 * @returns The sample.
 */
export function SearchBoxSample() {
  const [query, setQuery] = useState('');
  const [isOpen, setOpen] = useState(false);
  const shown = SAMPLE_ROOMS.filter((room) => room.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <SearchField look="box" value={query} onChange={setQuery} placeholder="Search rooms" />
      <SearchField
        look="box"
        size="medium"
        value={query}
        onChange={setQuery}
        placeholder="Search rooms (38 px medium)"
      />
      <Button
        variant="ghost"
        className="w-fit"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open a dialog with a sticky search
      </Button>
      <Modal
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        title="Without a room"
        layout="card"
        size="brief"
      >
        <SearchField
          look="box"
          isSticky
          value={query}
          onChange={setQuery}
          placeholder="Search devices"
        />
        <ul className="flex flex-col gap-2">
          {[...shown, ...shown].map((room, index) => (
            <li
              key={`${room}-${String(index)}`}
              className="rounded-tile border border-border px-3 py-2.5 text-ui"
            >
              {room}
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}

/**
 * What the sample buttons do: nothing.
 *
 * @returns Nothing.
 */
const IGNORE = (): void => undefined;

/** Glyphs for the members of a sample tile. */
const MEMBER_ICONS = [
  'house',
  'tag',
  'plus',
  'pencil',
  'search',
  'map-pin',
  'check',
  'minus',
] as const;

/**
 * Members for a sample tile, every third one on.
 *
 * @param count - How many.
 * @param isRound - Whether they are entities.
 * @returns The members.
 */
function sampleMembers(count: number, isRound = false): GroupTileMember[] {
  return Array.from({ length: count }, (unused, index) => ({
    key: `${isRound ? 'entity' : 'device'}-${String(index)}`,
    icon: <AppIcon id={MEMBER_ICONS[index % MEMBER_ICONS.length] ?? 'house'} size={15} />,
    isOn: index % 3 === 0,
    isRound,
  }));
}

/**
 * Tiles of groups: a room with a reading and eight devices, a tag, an empty tag, one that rings,
 * one being dragged.
 *
 * @returns The sample.
 */
export function GroupTileSample() {
  const [ring, setRing] = useState(0);

  return (
    <div className="flex w-full flex-col gap-3">
      <div className={GROUP_TILE_GRID}>
        <GroupTile
          icon={<AppIcon id="house" size={20} />}
          color="amber"
          title="Kitchen"
          subtitle="8 devices · 3 on"
          aside={
            <span className="text-headline-sm font-semibold tabular">
              21.4°
              <small className="mt-1 block text-ui-sm font-normal text-foreground-muted">48%</small>
            </span>
          }
          members={sampleMembers(8)}
          openLabel="Open Kitchen"
          onOpen={IGNORE}
          editLabel="Edit room"
          onEdit={IGNORE}
        />
        <GroupTile
          icon={<AppIcon id="tag" size={20} />}
          color="teal"
          title="Night lights"
          subtitle="3 devices · 2 entities"
          members={[...sampleMembers(3), ...sampleMembers(2, true)]}
          openLabel="Open Night lights"
          onOpen={IGNORE}
          editLabel="Edit tag"
          onEdit={IGNORE}
        />
        <GroupTile
          icon={<AppIcon id="tag" size={20} />}
          color="violet"
          title="Guests"
          subtitle="Nothing yet"
          isIdle
          emptyAction={{ label: 'Add to Guests', onPress: IGNORE }}
          openLabel="Open Guests"
          onOpen={IGNORE}
          editLabel="Edit tag"
          onEdit={IGNORE}
        />
        <GroupTile
          key={ring}
          icon={<AppIcon id="house" size={20} />}
          color={null}
          title="Hall"
          subtitle="No devices"
          isHighlighted={ring > 0}
          openLabel="Open Hall"
          onOpen={() => {
            setRing(ring + 1);
          }}
        />
        <GroupTile
          key={`tag-${String(ring)}`}
          className="[--pulse-alpha:.55] [--pulse-ms:1100ms]"
          icon={<AppIcon id="tag" size={20} />}
          color="pink"
          title="Holiday"
          subtitle="Rings as a tag does: longer, a little fainter"
          isHighlighted={ring > 0}
          openLabel="Open Holiday"
          onOpen={() => {
            setRing(ring + 1);
          }}
        />
        <GroupTile
          icon={<AppIcon id="house" size={20} />}
          color="blue"
          title="Bathroom"
          subtitle="2 devices"
          members={sampleMembers(2)}
          isGhost
          openLabel="Open Bathroom"
          onOpen={IGNORE}
        />
      </div>
      <p className="text-caption text-foreground-subtle">
        Press Hall to play its ring. Under 640 px the tiles go two to a row, without strip or
        pencil.
      </p>
    </div>
  );
}

/** The colours that try the calming of a brand's: a strong one, a near-black, a near-white, none. */
const BRANDS: readonly (Pick<BrandTileProps, 'name' | 'tint'> & Partial<BrandTileProps>)[] = [
  {
    name: 'Many devices',
    tint: '#ff4b00',
    standing: { tone: 'success', label: 'Running', detail: '131 devices' },
    members: sampleMembers(5),
    membersTotal: 131,
    facts: (
      <>
        <TileFact icon="globe" title="Needs the internet" />
        <TileFact icon="circle-arrow-up" tone="primary" title="Version 1.1.0 is out" />
        <TileFact icon="radio" tone="cyan" title="5 found on the network">
          5
        </TileFact>
      </>
    ),
  },
  {
    name: 'Near-black, not signed in',
    tint: '#141414',
    standing: { tone: 'warning', label: 'Needs sign-in' },
    strip: <TileAction isLabelShown icon="user-round" label="Sign in" onPress={IGNORE} />,
    isStripKept: true,
    isIdle: true,
  },
  {
    name: 'Near-white, a name too long for the place it has',
    tint: '#f4f4f4',
    standing: { tone: 'success', label: 'Running', detail: '6 devices' },
    members: sampleMembers(6),
    membersTotal: 6,
  },
  {
    name: 'No colour, first device',
    tint: null,
    standing: { tone: 'neutral', label: 'Idle' },
    strip: <TileAction isLabelShown label="Add a device" shortLabel="Add" onPress={IGNORE} />,
    isStripKept: true,
    isIdle: true,
  },
  {
    name: 'With figures',
    tint: 'var(--color-tag-teal)',
    standing: { tone: 'accent', label: 'Starting', isBusy: true, detail: '10.10.3' },
    phoneKeeps: 'label',
    strip: (
      <>
        <TileChip icon={<AppIcon id="cpu" size={15} />} title="Processor">
          4%
        </TileChip>
        <TileChip icon={<AppIcon id="memory-stick" size={15} />} title="Memory">
          642 MB
        </TileChip>
      </>
    ),
  },
  {
    name: 'Failed',
    tint: 'var(--color-tag-red)',
    standing: { tone: 'danger', label: 'The registry says the image needs an account to be read' },
    strip: <TileAction isLabelShown icon="x" label="Dismiss" onPress={IGNORE} />,
    isStripKept: true,
    isIdle: true,
  },
];

/**
 * Tiles in a brand's own colour: an integration's, a package's, a container's.
 *
 * @returns The sample.
 */
export function BrandTileSample() {
  return (
    <MemoryRouter>
      <ul className={cn(GROUP_TILE_GRID, 'w-full')}>
        {BRANDS.map((brand) => (
          <BrandTile
            key={brand.name}
            to="/"
            mark={<BrandMark name={brand.name} size={40} color={brand.tint} />}
            standing={{ tone: 'neutral', label: 'Idle' }}
            {...brand}
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-3">
        {[16, 22, 30, 40, 48, 56, 80].map((size) => (
          <BrandMark key={size} name="Nebula" size={size} color="#ff4b00" />
        ))}
        <BrandMark name="Nebula" size={40} icon="container" color="var(--color-tag-teal)" />
      </div>
    </MemoryRouter>
  );
}

/**
 * The tiles that make a group: Add room (five slots, eight dots, a placeholder reading) and New tag
 * (four slots, twelve dots).
 *
 * @returns The sample.
 */
export function AddTileSample() {
  return (
    <div className={cn(GROUP_TILE_GRID, 'w-full')}>
      <AddTile
        label="Add room"
        ariaLabel="Add a room to Ground floor"
        colors={ROOM_COLORS}
        slots={['house', 'tag', 'search', 'map-pin', 'pencil'].map((id) => (
          <AppIcon key={id} id={id as 'house'} size={14} />
        ))}
        aside={
          <span className="text-headline-sm font-semibold">
            —°<small className="mt-1 block text-ui-sm font-normal">—%</small>
          </span>
        }
        onPress={IGNORE}
      />
      <AddTile
        label="Browse the integrations"
        note="Brands, protocols and services"
        slots={['lightbulb', 'plug', 'thermometer', 'speaker', 'cctv'].map((id) => (
          <AppIcon key={id} id={id as 'plug'} size={15} />
        ))}
        onPress={IGNORE}
      />
      <AddTile
        label="New tag"
        colors={TAG_COLORS}
        slots={['tag', 'house', 'search', 'pencil'].map((id) => (
          <AppIcon key={id} id={id as 'house'} size={14} />
        ))}
        slotDelay={60}
        dotStagger={25}
        onPress={IGNORE}
      />
      <AddTile look="row" label="Add a page" onPress={IGNORE} />
      <AddTile look="row" label="Add a page, its menu open" aria-expanded onPress={IGNORE} />
    </div>
  );
}

/**
 * Groups of rows to tick: a foldable group whose tick is mixed, a plain group naming its rows, and
 * rows with a badge and a button of their own.
 *
 * @returns The sample.
 */
export function CheckGroupSample() {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(['lamp']));
  const [isOpen, setOpen] = useState(true);
  const lights = ['lamp', 'ceiling', 'strip'];
  const onCount = lights.filter((light) => ticked.has(light)).length;

  /**
   * Ticks or unticks one row.
   *
   * @param key - The row.
   */
  const toggle = (key: string): void => {
    const next = new Set(ticked);

    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }

    setTicked(next);
  };

  return (
    <div className="flex w-full max-w-md flex-col rounded-card border border-border bg-surface px-4">
      <CheckGroup
        label="Lights"
        summary={`${String(onCount)} of 3`}
        isSummaryLit={onCount > 0}
        state={onCount === 0 ? false : onCount === lights.length ? true : 'mixed'}
        onToggle={() => {
          setTicked(onCount === lights.length ? new Set() : new Set(lights));
        }}
        checkLabel="Every light"
        isOpen={isOpen}
        onOpenChange={setOpen}
      >
        {lights.map((light) => (
          <CheckRow
            key={light}
            state={ticked.has(light)}
            onToggle={() => {
              toggle(light);
            }}
            label={`Select ${light}`}
            lead={
              <IconWell size={32}>
                <AppIcon id="house" size={16} />
              </IconWell>
            }
            title={light}
            subtitle="Light · Shelly"
          />
        ))}
      </CheckGroup>
      <CheckGroup label="Kitchen" note="Ground floor" summary="2 devices">
        <CheckRow
          state
          onToggle={IGNORE}
          label="Select Kettle"
          lead={
            <IconWell size={32}>
              <AppIcon id="house" size={16} />
            </IconWell>
          }
          title="Kettle"
          subtitle="Plug or switch"
          badge={<span className="text-caption text-success">Added</span>}
          isSelected
          trailing={
            <Button variant="ghost" size="compact">
              Choose room
            </Button>
          }
        />
        <CheckRow
          state={false}
          onToggle={IGNORE}
          label="Select Power"
          lead={
            <IconWell size={28} shape="round">
              <AppIcon id="house" size={14} />
            </IconWell>
          }
          title="Power"
          subtitle="Entity of Kettle"
          badge={<span className="text-caption text-danger">Removed</span>}
        />
      </CheckGroup>
    </div>
  );
}

/** The sample house's floors and rooms. */
const SAMPLE_FLOORS: readonly {
  readonly id: string;
  readonly name: string;
  readonly rooms: readonly string[];
}[] = [
  { id: 'cellar', name: 'Cellar', rooms: ['Laundry', 'Storage'] },
  { id: 'ground', name: 'Ground floor', rooms: ['Hall', 'Kitchen', 'Living room', 'Studio'] },
  { id: 'first', name: 'First floor', rooms: ['Bathroom', 'Bedroom', 'Office'] },
  { id: 'attic', name: 'Attic', rooms: [] },
];

/**
 * A room as a picker row.
 *
 * @param room - Its name.
 * @param isChosen - Whether it is the chosen one (a solid well).
 * @returns The row.
 */
function roomOption(room: string, isChosen: boolean): PickerOption {
  return {
    value: room,
    label: room,
    lead: (
      <IconWell size={28} tone={isChosen ? 'solid' : 'neutral'}>
        <AppIcon id="house" size={15} />
      </IconWell>
    ),
    meta: `${String(room.length % 4)} devices`,
  };
}

/**
 * The floors narrowed to a query: a floor whose name matches keeps every room.
 *
 * @param query - As typed.
 * @param chosen - The chosen room, drawn solid.
 * @returns The sections.
 */
function roomSections(query: string, chosen: ReadonlySet<string>): PickerSection[] {
  const word = query.trim().toLowerCase();

  return SAMPLE_FLOORS.flatMap((floor) => {
    const rooms = floor.name.toLowerCase().includes(word)
      ? floor.rooms
      : floor.rooms.filter((room) => room.toLowerCase().includes(word));

    return rooms.length === 0 && word !== ''
      ? []
      : [
          {
            id: floor.id,
            heading: floor.name,
            options: rooms.map((room) => roomOption(room, chosen.has(room))),
          },
        ];
  });
}

/**
 * The picker's panel, single and several: a list of floors and rooms to search and move through
 * with the arrows, a None row, an Add row for a query, and the form that takes the list's place.
 *
 * @returns The sample.
 */
export function PickerPanelSample() {
  const single = useRef<HTMLButtonElement>(null);
  const multiple = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<'single' | 'multiple' | null>(null);
  const [query, setQuery] = useState('');
  const [room, setRoom] = useState<string | null>('Kitchen');
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(['Hall']));
  const [isForm, setForm] = useState(false);
  const none: PickerOption = {
    value: '',
    label: 'No room',
    lead: (
      <IconWell size={28} look="dashed">
        <AppIcon id="map-pin" size={15} />
      </IconWell>
    ),
  };
  const add: PickerOption | undefined =
    query.trim() === ''
      ? undefined
      : {
          value: 'add',
          label: `Add “${query.trim()}”`,
          isAction: true,
          lead: (
            <IconWell size={28} tone="primary">
              <AppIcon id="plus" size={15} />
            </IconWell>
          ),
        };

  /**
   * Shuts the panel and forgets its query.
   */
  const close = (): void => {
    setOpen(null);
    setQuery('');
    setForm(false);
  };

  return (
    <div className="flex flex-wrap gap-3">
      <Button
        ref={single}
        variant="ghost"
        onClick={() => {
          setOpen(open === 'single' ? null : 'single');
        }}
      >
        Room: {room ?? 'No room'}
      </Button>
      <Button
        ref={multiple}
        variant="ghost"
        onClick={() => {
          setOpen(open === 'multiple' ? null : 'multiple');
        }}
      >
        Rooms: {String(ticked.size)} ticked
      </Button>

      <PickerPanel
        anchor={single}
        isOpen={open === 'single'}
        onClose={close}
        width={340}
        listId="gallery-room-list"
        label="Rooms"
        query={query}
        onQueryChange={setQuery}
        searchLabel="Search rooms"
        searchPlaceholder="Search rooms or floors"
        leading={[none]}
        sections={roomSections(query, new Set(room === null ? [] : [room]))}
        trailing={add}
        emptyText={`No room or floor called “${query.trim()}”.`}
        selection={{ mode: 'single', value: room ?? '' }}
        onActivate={(option) => {
          if (option.isAction === true) {
            setForm(true);

            return;
          }

          setRoom(option.value === '' ? null : option.value);
          close();
        }}
        footer={
          <PickerFooterAction
            label="Add room"
            onPress={() => {
              setForm(true);
            }}
          />
        }
        form={
          isForm ? (
            <div className="flex flex-col gap-4 p-3.5">
              <p className="text-ui font-semibold">Add room</p>
              <p className="text-ui-sm text-foreground-muted">
                The room form goes here. It is taller than the list, so the panel grows to it.
              </p>
              <p className="text-ui-sm text-foreground-muted">Name, icon, floor and colour.</p>
              <ModalActions layout="even">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setForm(false);
                  }}
                >
                  Cancel
                </Button>
                <Button onClick={close}>Add room</Button>
              </ModalActions>
            </div>
          ) : undefined
        }
      />

      <PickerPanel
        anchor={multiple}
        isOpen={open === 'multiple'}
        onClose={close}
        width={340}
        listId="gallery-room-filter"
        label="Rooms"
        query={query}
        onQueryChange={setQuery}
        searchLabel="Search rooms"
        searchPlaceholder="Search rooms or floors"
        sections={roomSections(query, new Set())}
        emptyText={`No room or floor called “${query.trim()}”.`}
        selection={{ mode: 'multiple', values: ticked }}
        groupState={(section) => {
          const count = section.options.filter((option) => ticked.has(option.value)).length;

          return count === 0 ? false : count === section.options.length ? true : 'mixed';
        }}
        onGroupToggle={(section) => {
          const next = new Set(ticked);
          const isAll = section.options.every((option) => ticked.has(option.value));

          for (const option of section.options) {
            if (isAll) {
              next.delete(option.value);
            } else {
              next.add(option.value);
            }
          }

          setTicked(next);
        }}
        onActivate={(option) => {
          const next = new Set(ticked);

          if (next.has(option.value)) {
            next.delete(option.value);
          } else {
            next.add(option.value);
          }

          setTicked(next);
        }}
        footer={
          <PickerFooterClear
            count={ticked.size}
            onClear={() => {
              setTicked(new Set());
            }}
          />
        }
      />
    </div>
  );
}

/**
 * The pickers' closed faces: a field showing the chosen room and its floor (type a letter on it to
 * search), and a filter's facet summing up what is ticked.
 *
 * @returns The sample.
 */
export function PickerTriggerSample() {
  const field = useRef<HTMLDivElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [room, setRoom] = useState<string | null>('Kitchen');
  const floor = SAMPLE_FLOORS.find((each) => room !== null && each.rooms.includes(room));

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div ref={field}>
        <PickerTrigger
          look="field"
          listId="gallery-trigger-list"
          isOpen={isOpen}
          onToggle={() => {
            setOpen(!isOpen);
          }}
          onTypeahead={(character) => {
            setQuery(character);
            setOpen(true);
          }}
          label="Room"
          lead={
            <IconWell size={28} {...(room === null ? { look: 'dashed' as const } : {})}>
              <AppIcon id={room === null ? 'map-pin' : 'house'} size={15} />
            </IconWell>
          }
          value={room ?? 'No room'}
          note={floor?.name}
          isPlaceholder={room === null}
        />
      </div>
      <PickerPanel
        anchor={field}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
          setQuery('');
        }}
        listId="gallery-trigger-list"
        label="Rooms"
        query={query}
        onQueryChange={setQuery}
        searchLabel="Search rooms"
        searchPlaceholder="Search rooms or floors"
        sections={roomSections(query, new Set(room === null ? [] : [room]))}
        selection={{ mode: 'single', value: room }}
        onActivate={(option) => {
          setRoom(option.value);
          setOpen(false);
          setQuery('');
        }}
      />
      <div className="flex gap-3">
        <div className="w-44">
          <PickerTrigger
            look="facet"
            listId="gallery-facet-empty"
            isOpen={false}
            onToggle={IGNORE}
            label="Area"
            summary={{ text: 'Any room', more: 0, isEmpty: true }}
          />
        </div>
        <div className="w-44">
          <PickerTrigger
            look="facet"
            listId="gallery-facet-some"
            isOpen={false}
            onToggle={IGNORE}
            label="Area"
            summary={{ text: 'Kitchen', more: 2, isEmpty: false }}
          />
        </div>
      </div>
    </div>
  );
}

/** The months a time trigger can be kept to. */
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/**
 * Several picks from a short fixed list, with no search: the list itself takes the keys.
 *
 * @returns The sample.
 */
export function PickerNoSearchSample() {
  const field = useRef<HTMLDivElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [months, setMonths] = useState<ReadonlySet<string>>(
    new Set(['November', 'December', 'January']),
  );
  const chosen = MONTHS.filter((month) => months.has(month));

  return (
    <div className="w-80">
      <div ref={field}>
        <PickerTrigger
          look="field"
          listId="gallery-months"
          isOpen={isOpen}
          onToggle={() => {
            setOpen(!isOpen);
          }}
          label="Months"
          value={
            chosen.length === 0 || chosen.length === 12
              ? 'Every month'
              : chosen.length <= 4
                ? chosen.map((month) => month.slice(0, 3)).join(', ')
                : `${String(chosen.length)} months`
          }
        />
      </div>
      <PickerPanel
        anchor={field}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        listId="gallery-months"
        label="Months"
        hasSearch={false}
        sections={[
          {
            id: 'months',
            options: MONTHS.map((month) => ({ value: month, label: month, lead: null })),
          },
        ]}
        selection={{ mode: 'multiple', values: months }}
        onActivate={(option) => {
          const next = new Set(months);

          if (!next.delete(option.value)) {
            next.add(option.value);
          }

          setMonths(next);
        }}
      />
    </div>
  );
}

/** Icons the swap sample steps through. */
const SWAP_ICONS = ['house', 'tag', 'search', 'pencil'] as const;

/**
 * Rows that light at once and fade out behind the pointer, and an icon that grows into place when
 * it changes.
 *
 * @returns The sample.
 */
export function RowLitSample() {
  const [step, setStep] = useState(0);
  const icon = SWAP_ICONS[step % SWAP_ICONS.length] ?? 'house';

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="flex w-64 flex-col rounded-card border border-border bg-surface p-1">
        {SAMPLE_ROOMS.slice(0, 5).map((room) => (
          <div
            key={room}
            className="row-lit flex min-h-9.5 items-center gap-2.5 rounded-chip py-1 pr-2.5 pl-1.5 text-ui text-foreground-muted"
          >
            <IconWell size={28}>
              <AppIcon id="house" size={15} />
            </IconWell>
            {room}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <IconWell size={44} tagColor="amber">
          <span key={icon} className="flex animate-icon-swap">
            <AppIcon id={icon} size={18} />
          </span>
        </IconWell>
        <Button
          variant="ghost"
          onClick={() => {
            setStep(step + 1);
          }}
        >
          Change the icon
        </Button>
      </div>
    </div>
  );
}

/** Rules for the sample's rooms: the icon a name stands for. */
const SAMPLE_ICON_RULES: readonly IconRule[] = [
  [/kitchen|cucina/u, 'cooking-pot'],
  [/bed|camera/u, 'bed-double'],
  [/bath|bagno/u, 'bath'],
  [/garage/u, 'car'],
];

/** The sample's icons, read without a hub. */
const ICON_SAMPLE_CACHE = new QueryClient({ defaultOptions: { queries: { retry: false } } });

/**
 * The name and icon field tinted in the room's colour, its icon following the name until one is
 * picked (it grows into place as it changes).
 *
 * @returns The sample.
 */
export function TintedNameIconSample() {
  const [name, setName] = useState('');
  const [color, setColor] = useState<TagColor | null>('teal');
  const follows = useIconFollowsName({
    rules: SAMPLE_ICON_RULES,
    fallback: 'house',
    initialIcon: null,
    isNew: true,
  });

  return (
    <QueryClientProvider client={ICON_SAMPLE_CACHE}>
      <div className="flex w-full max-w-md flex-col gap-3">
        <NameIconField
          label="Name and icon"
          value={name}
          onChange={(value) => {
            setName(value);
            follows.onNameChange(value);
          }}
          icon={follows.icon}
          onIconChange={(view) => {
            follows.onPick(view.id);
          }}
          tagColor={color}
          placeholder="Kitchen, Bedroom…"
          hint={follows.isAuto ? undefined : 'Click the icon to pick another.'}
        />
        <ColorSwatches label="Colour" value={color} colors={ROOM_COLORS} onChange={setColor} />
        <p className="text-caption text-foreground-subtle">
          Type Kitchen, Bedroom, Bath or Garage. The glyphs come from the hub&apos;s catalogue, so
          here the button may show an empty square.
        </p>
      </div>
    </QueryClientProvider>
  );
}

/**
 * Choice cards that lift under the pointer: the Areas page's first-run cards.
 *
 * @returns The sample.
 */
export function LiftedChoiceSample() {
  const [choice, setChoice] = useState('floors');

  return (
    <ChoiceCards label="How to start" className="w-full max-w-md">
      <ChoiceCard
        isLifted
        isChosen={choice === 'floors'}
        onSelect={() => {
          setChoice('floors');
        }}
      >
        A house with floors
      </ChoiceCard>
      <ChoiceCard
        isLifted
        isChosen={choice === 'flat'}
        onSelect={() => {
          setChoice('flat');
        }}
      >
        A flat on one floor
      </ChoiceCard>
    </ChoiceCards>
  );
}

/**
 * Every selection mark of the app, side by side, all drawn with the one tick or the growing dot:
 * press the switch to watch them draw in and out together.
 *
 * @returns The sample.
 */
export function TicksSample() {
  const [isOn, setOn] = useState(true);

  return (
    <div className="flex w-full flex-col gap-4">
      <Button
        variant="ghost"
        className="w-fit"
        onClick={() => {
          setOn(!isOn);
        }}
      >
        {isOn ? 'Untick everything' : 'Tick everything'}
      </Button>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-5 text-ui-sm text-foreground-muted">
        <div className="flex flex-col gap-2">
          1 · Checkbox
          <Checkbox label="Notify me" isChecked={isOn} onChange={setOn} />
        </div>
        <div className="flex flex-col gap-2">
          2 · Colour swatch
          <ColorSwatches
            label="Colour"
            isLabelHidden
            value={isOn ? 'teal' : 'pink'}
            colors={['teal', 'pink']}
            onChange={(color) => {
              setOn(color === 'teal');
            }}
          />
        </div>
        <div className="flex flex-col gap-2">
          3 · Choice chips
          <ChoiceChips
            label="Rooms"
            hasCheck
            options={[
              { value: 'hall', label: 'Hall' },
              { value: 'attic', label: 'Attic' },
            ]}
            value={isOn ? ['hall'] : ['attic']}
            onChange={(value) => {
              setOn(value.includes('hall'));
            }}
          />
        </div>
        <div className="flex flex-col gap-2">
          4 · Radio
          <RadioGroup
            label="Radio"
            isLabelHidden
            options={[
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
            value={isOn ? 'on' : 'off'}
            onChange={(value) => {
              setOn(value === 'on');
            }}
          />
        </div>
        <div className="flex flex-col gap-2">
          5 · Menu&apos;s current item
          <MenuButton
            label="Blaster"
            variant="ghost"
            items={[
              { label: 'Hall', isChosen: isOn, onSelect: IGNORE },
              { label: 'Garage', isChosen: !isOn, onSelect: IGNORE },
            ]}
          />
        </div>
        <div className="flex flex-col gap-2">
          6–8 · People, members, entities (several)
          <span className="flex items-center gap-2.5 text-foreground">
            <CheckMark state={isOn} /> Anna
          </span>
        </div>
        <div className="flex flex-col gap-2">
          9 · Vacuum room chip
          <span className="inline-flex h-7 w-fit items-center gap-1.5 rounded-pill border border-primary/60 bg-primary/12 px-2.5 text-caption text-foreground">
            <span
              className={cn(
                'flex shrink-0 overflow-hidden transition-[width,margin] duration-180',
                isOn ? 'w-3' : '-mr-1.5 w-0',
              )}
            >
              <CheckGlyph size={12} isShown={isOn} />
            </span>
            Kitchen
          </span>
        </div>
        <div className="flex flex-col gap-2">
          10–12 · Entity option, palette, template
          <span className="flex items-center gap-3 text-foreground">
            <CheckGlyph size={17} strokeWidth={2} isShown={isOn} className="text-tag-amber" />
            <CheckGlyph size={15} strokeWidth={2} isShown={isOn} className="text-primary" />
            <CheckGlyph size={14} strokeWidth={2} isShown={isOn} className="text-primary" />
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * The segmented control with icon-only options: the dashboard editor's screen widths.
 *
 * @returns The sample.
 */
export function IconSegmentedSample() {
  const [screen, setScreen] = useState<'phone' | 'tablet' | 'desktop'>('desktop');

  return (
    <Segmented
      label="Preview width"
      size="toolbar"
      isIconOnly
      options={[
        { value: 'phone', label: 'Phone', icon: 'house' },
        { value: 'tablet', label: 'Tablet', icon: 'tag' },
        { value: 'desktop', label: 'Desktop', icon: 'search' },
      ]}
      value={screen}
      onChange={setScreen}
    />
  );
}

/**
 * Medium dialog triggers (with trailing count, note truncation, swap key, invalid monospace state)
 * and facet triggers driven by `pickedSummary`.
 *
 * @returns The sample.
 */
export function PickerTriggerVariantsSample() {
  const [step, setStep] = useState(0);
  const items = [
    { key: 'kitchen', name: 'Kitchen lights', note: 'Ground floor, east side', count: '4' },
    { key: 'hall', name: 'Hallway sconces', note: 'Ground floor entrance', count: '2' },
  ];
  const current = items[step % items.length] ?? items[0];

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <PickerTrigger
        look="field"
        size="medium"
        popup="dialog"
        isOpen={false}
        onToggle={() => {
          setStep(step + 1);
        }}
        label="Target"
        title="Press to swap the preview value"
        valueKey={current?.key}
        lead={
          <IconWell size={26} tagColor="amber">
            <AppIcon id="lightbulb" size={15} />
          </IconWell>
        }
        value={<span>{current?.name}</span>}
        note={current?.note}
        trailing={current?.count}
      />
      <PickerTrigger
        look="field"
        size="medium"
        popup="dialog"
        isOpen={false}
        onToggle={IGNORE}
        label="Missing target"
        title="light.old_lamp is missing"
        isInvalid
        isValueKept
        isValueMono
        lead={
          <IconWell size={26} tone="danger" look="dashed">
            <AppIcon id="unlink-2" size={15} />
          </IconWell>
        }
        value="light.old_lamp"
        note="Missing"
      />
      <div className="flex flex-wrap gap-2">
        <div className="w-36">
          <PickerTrigger
            look="facet"
            listId="gallery-summary-0"
            isOpen={false}
            onToggle={IGNORE}
            label="Empty summary"
            summary={pickedSummary([], 'Any')}
          />
        </div>
        <div className="w-44">
          <PickerTrigger
            look="facet"
            listId="gallery-summary-2"
            isOpen={false}
            onToggle={IGNORE}
            label="Two picked summary"
            summary={pickedSummary(['Kitchen', 'Hall'], 'Any')}
          />
        </div>
        <div className="w-44">
          <PickerTrigger
            look="facet"
            listId="gallery-summary-4"
            isOpen={false}
            onToggle={IGNORE}
            label="Four picked summary"
            summary={pickedSummary(['Kitchen', 'Hall', 'Office', 'Attic'], 'Any')}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Segmented options with member counts and an animated marker dot on the active group tab.
 *
 * @returns The sample.
 */
export function SegmentedMetaSample() {
  const [domain, setDomain] = useState<'light' | 'switch' | 'cover'>('light');

  return (
    <Segmented
      label="Target domain"
      value={domain}
      onChange={setDomain}
      options={[
        { value: 'light', label: 'Lights', meta: '12', marker: true, markerLabel: 'Has choice' },
        { value: 'switch', label: 'Switches', meta: '4' },
        { value: 'cover', label: 'Covers', meta: '3' },
      ]}
    />
  );
}

/**
 * A select field showing option meta counts in both the closed face and the open list.
 *
 * @returns The sample.
 */
export function SelectFieldMetaSample() {
  const [domain, setDomain] = useState('light');

  return (
    <div className="w-full max-w-xs">
      <SelectField
        label="Domain"
        value={domain}
        onChange={setDomain}
        options={[
          { value: 'light', label: 'Lights', meta: '12' },
          { value: 'switch', label: 'Switches', meta: '4' },
          { value: 'cover', label: 'Covers', meta: '3' },
          { value: 'climate', label: 'Climate', meta: '2' },
          { value: 'lock', label: 'Locks', meta: '1' },
        ]}
      />
    </div>
  );
}

/**
 * Choice chips in `exclude` tone: chosen chips are dashed, struck through, and dim their mark.
 *
 * @returns The sample.
 */
export function ExcludeChoiceChipsSample() {
  const [excluded, setExcluded] = useState<string[]>(['desk']);
  const options = [
    { value: 'ceiling', label: 'Ceiling lamp' },
    { value: 'desk', label: 'Desk lamp' },
    { value: 'strip', label: 'Shelf strip' },
  ];

  return (
    <ChoiceChips
      label="Exclude lights"
      tone="exclude"
      hasCheck
      value={excluded}
      onChange={setExcluded}
      options={options.map((item) => {
        const isOut = excluded.includes(item.value);

        return {
          value: item.value,
          label: item.label,
          title: isOut ? 'Excluded. Press to put it back.' : 'Press to exclude',
          leading: (
            <IconWell size={26} shape="round" tone="neutral">
              <AppIcon id="lightbulb" size={14} />
            </IconWell>
          ),
        };
      })}
    />
  );
}

/**
 * A picker panel with `noteLayout="subline"` so each row places its note beneath the label.
 *
 * @returns The sample.
 */
export function PickerPanelSublineSample() {
  const anchor = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(['desk']));
  const rows: readonly PickerOption[] = [
    {
      value: 'ceiling',
      label: 'Ceiling lamp',
      note: 'Kitchen · light.kitchen_ceiling',
      meta: 'On',
      lead: (
        <IconWell size={26} tagColor="amber">
          <AppIcon id="lightbulb" size={15} />
        </IconWell>
      ),
    },
    {
      value: 'desk',
      label: 'Desk lamp',
      note: 'Office · light.office_desk',
      meta: 'Off',
      lead: (
        <IconWell size={26}>
          <AppIcon id="lightbulb" size={15} />
        </IconWell>
      ),
    },
  ].filter((row) => row.label.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div>
      <Button
        ref={anchor}
        variant="ghost"
        onClick={() => {
          setOpen(!isOpen);
        }}
      >
        Subline panel ({String(picked.size)} excluded)
      </Button>
      <PickerPanel
        anchor={anchor}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        width={340}
        listId="gallery-subline-list"
        label="Lights"
        query={query}
        onQueryChange={setQuery}
        searchLabel="Search lights"
        searchPlaceholder="Search lights…"
        noteLayout="subline"
        sections={[{ id: 'lights', heading: 'Lights', options: rows }]}
        selection={{ mode: 'multiple', values: picked }}
        onActivate={(option) => {
          const next = new Set(picked);
          if (!next.delete(option.value)) {
            next.add(option.value);
          }
          setPicked(next);
        }}
      />
    </div>
  );
}
