/**
 * The areas redesign in the gallery: the room form, the room picker and filter, and the Areas page
 * with its dialogs, over the mockups' sample house (Casa: Piano Terra and Secondo Piano).
 *
 * Room glyphs come from the hub's catalogue, so without a hub the icons may show as empty squares.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

import type { AreaView } from '@nebulahome/contracts';
import { Facet } from '@nebulahome/ui';

import { buildAreaTree, NO_AREA } from '@/lib/area-tree';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { FilterSheet } from '@/routes/library/filter-sheet';
import { RoomFilter } from '@/routes/library/room-filter';
import {
  newRoomDraft,
  roomDraftOf,
  RoomFormFields,
  type RoomDraft,
} from '@/routes/library/room-form';
import { RoomPicker, type RoomPickerVariants } from '@/routes/library/room-picker';
import { AREA_SAMPLE_AREAS, TALL_AREA_SAMPLES } from '@/testing/area-samples';
import { aDevice } from '@/testing/fixtures';

/**
 * A cache with a house in it, read without a hub.
 *
 * @param areas - The house's areas.
 * @returns The cache.
 */
function seededCache(areas: readonly AreaView[]): QueryClient {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });

  cache.setQueryData(LIBRARY_QUERY_KEYS.areas, areas);

  return cache;
}

/** The sample house. */
const AREAS_CACHE = seededCache(AREA_SAMPLE_AREAS);

/** The taller house, with devices added lately in Sala, Studio and Garage: the recents. */
const TALL_CACHE = seededCache(TALL_AREA_SAMPLES);

TALL_CACHE.setQueryData(LIBRARY_QUERY_KEYS.devices, [
  aDevice({ id: 'g1', areaId: 'sala', createdAt: new Date('2026-12-03') }),
  aDevice({ id: 'g2', areaId: 'studio', createdAt: new Date('2026-12-02') }),
  aDevice({ id: 'g3', areaId: 'garage', createdAt: new Date('2026-12-01') }),
  aDevice({ id: 'g4', areaId: 'bagno_2', createdAt: new Date('2026-11-01') }),
]);

/**
 * A sample area by id.
 *
 * @param id - Its id.
 * @param areas - Where to look.
 * @returns The area.
 * @throws {Error} When the samples have no such area.
 */
function sampleArea(id: string, areas: readonly AreaView[] = AREA_SAMPLE_AREAS): AreaView {
  const found = areas.find((area) => area.id === id);

  if (found === undefined) {
    throw new Error(`No sample area ${id}`);
  }

  return found;
}

/**
 * One room form around a draft it owns.
 *
 * @param props - What it starts from.
 * @param props.title - What the sample shows.
 * @param props.start - The draft to begin with.
 * @param props.isNew - Whether the room is being made.
 * @param props.areas - The house.
 * @returns The sample.
 */
function RoomFormSample(props: {
  readonly title: string;
  readonly start: RoomDraft;
  readonly isNew: boolean;
  readonly areas?: readonly AreaView[];
}) {
  const [draft, setDraft] = useState(props.start);
  const floors = buildAreaTree(props.areas ?? AREA_SAMPLE_AREAS)?.floors ?? [];

  return (
    <div className="flex w-[35rem] max-w-full flex-col gap-3 rounded-card border border-border px-6 py-5.5">
      <p className="text-caption text-foreground-subtle">{props.title}</p>
      <RoomFormFields
        draft={draft}
        onChange={setDraft}
        floors={floors}
        isNew={props.isNew}
        onSubmit={() => undefined}
      />
    </div>
  );
}

/**
 * The room form: new (type Bagno: the bath, teal), typed, a picked icon, many floors, an edit.
 *
 * @returns The samples.
 */
export function RoomFormSamples() {
  return (
    <QueryClientProvider client={AREAS_CACHE}>
      <div className="flex flex-wrap gap-4">
        <RoomFormSample
          title="New on Piano Terra: Cucina is not suggested, type Bagno"
          start={newRoomDraft('piano_terra')}
          isNew
        />
        <RoomFormSample title="Typed" start={newRoomDraft('piano_terra', 'Bagno')} isNew />
        <RoomFormSample
          title="A picked icon, a colour"
          start={{
            ...newRoomDraft('secondo_piano', 'Biblioteca'),
            icon: 'book-open',
            isIconAuto: false,
            color: 'violet',
          }}
          isNew
        />
        <RoomFormSample
          title="Many floors: the list scrolls, Mansarda centred"
          start={newRoomDraft('mansarda')}
          isNew
          areas={TALL_AREA_SAMPLES}
        />
        <RoomFormSample
          title="Edit Cucina"
          start={roomDraftOf(sampleArea('cucina'))}
          isNew={false}
        />
      </div>
    </QueryClientProvider>
  );
}

/**
 * One room picker around a value it owns.
 *
 * @param props - What it starts from.
 * @param props.title - What the sample shows.
 * @param props.label - The field's label.
 * @param props.start - The value to begin with.
 * @param props.variants - The picker's variants.
 * @returns The sample.
 */
function RoomPickerSample(props: {
  readonly title: string;
  readonly label: string;
  readonly start: string | null;
  readonly variants?: RoomPickerVariants;
}) {
  const [value, setValue] = useState(props.start);

  return (
    <div className="flex w-[22rem] max-w-full flex-col gap-2">
      <p className="text-caption text-foreground-subtle">{props.title}</p>
      <RoomPicker
        label={props.label}
        value={value}
        onChange={setValue}
        canAddRoom
        {...props.variants}
      />
    </div>
  );
}

/**
 * The room picker: a device's room (recents, Add room), a scene's area (whole house, whole floor),
 * a dashboard card's place (keys, no none row, no Add room), and a stored key the house lost.
 *
 * @returns The samples.
 */
export function RoomPickerSamples() {
  return (
    <div className="flex flex-col gap-6">
      <QueryClientProvider client={TALL_CACHE}>
        <div className="flex flex-wrap gap-6">
          <RoomPickerSample
            title="A device's room: recents over the list, two Bagno with their floor"
            label="Room"
            start="bagno"
            variants={{ hasRecents: true }}
          />
          <RoomPickerSample title="No room yet" label="Room" start={null} />
        </div>
      </QueryClientProvider>
      <QueryClientProvider client={AREAS_CACHE}>
        <div className="flex flex-wrap gap-6">
          <RoomPickerSample
            title="A scene's area: whole house, whole floors"
            label="Area"
            start="secondo_piano"
            variants={{ none: 'None', canPickHouse: true, canPickFloors: true }}
          />
          <RoomPickerSample
            title="A card's place: keys, no none row, no Add room"
            label="Where"
            start={null}
            variants={{ by: 'key', none: null, canPickFloors: true, canAddRoom: false }}
          />
          <RoomPickerSample
            title="A key the house no longer has"
            label="Area"
            start="taverna"
            variants={{ by: 'key' }}
          />
        </div>
      </QueryClientProvider>
    </div>
  );
}

/** What the sample devices are in, by area key: a few rooms, no room, and a key the house lost. */
const FILTER_COUNTS = new Map([
  ['cucina', 4],
  ['sala', 14],
  ['bagno', 1],
  ['camera', 3],
  ['taverna', 2],
  [NO_AREA, 6],
]);

/**
 * The Area facet in a Filter sheet, ticked as it is used.
 *
 * @returns The sample.
 */
export function RoomFilterSample() {
  const [values, setValues] = useState<string[]>(['sala']);

  return (
    <QueryClientProvider client={AREAS_CACHE}>
      <div className="flex justify-center">
        <FilterSheet
          label="Narrow the devices"
          count={values.length === 0 ? 0 : 1}
          onClear={() => {
            setValues([]);
          }}
        >
          <Facet title="Area">
            <RoomFilter
              label="Area"
              values={values}
              onChange={setValues}
              counts={FILTER_COUNTS}
              countWord={(count) => `${String(count)} ${count === 1 ? 'device' : 'devices'}`}
            />
          </Facet>
        </FilterSheet>
      </div>
    </QueryClientProvider>
  );
}
