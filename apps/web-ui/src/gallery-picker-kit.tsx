/**
 * The gallery's picker kit: the parts the Areas and Tags pages and their pickers are built from,
 * each in every state it has. Development only.
 */
import { useState } from 'react';

import { TAG_COLORS, type TagColor } from '@nebulahome/contracts';
import {
  AddTile,
  AppIcon,
  Button,
  CheckGroup,
  CheckMark,
  CheckRow,
  cn,
  ColorSwatches,
  GROUP_TILE_GRID,
  GroupTile,
  type GroupTileMember,
  IconWell,
  Modal,
  ModalActions,
  NEUTRAL_HUE_CLASS,
  SearchField,
  TAG_HUE_CLASSES,
} from '@nebulahome/ui';

/** Every size an icon well comes in. */
const WELL_SIZES = [28, 32, 36, 40, 44, 48] as const;

/**
 * The box of a checkbox, without a checkbox: empty, ticked, partly ticked, and as a warning.
 *
 * @returns The sample.
 */
export function CheckMarkSample() {
  return (
    <div className="flex items-center gap-4">
      <CheckMark state={false} />
      <CheckMark state />
      <CheckMark state="mixed" />
      <CheckMark state tone="warning" />
      <CheckMark state="mixed" tone="warning" />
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
    key: String(index),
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
        label="New tag"
        colors={TAG_COLORS}
        slots={['tag', 'house', 'search', 'pencil'].map((id) => (
          <AppIcon key={id} id={id as 'house'} size={14} />
        ))}
        onPress={IGNORE}
      />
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
