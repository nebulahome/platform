/**
 * The tags redesign in the gallery: the tag form (new, a clash, an edit), the tag field, the Tags
 * page's tiles, the page itself and its dialog's views.
 *
 * Tag glyphs come from the hub's catalogue, so without a hub the icons may show as empty squares.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';

import { TAG_COLORS, type IconView, type TagView } from '@nebulahome/contracts';
import { AddTile, Button } from '@nebulahome/ui';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { vendorNamesOf } from '@/library/device-entities';
import { TagField } from '@/routes/library/tag-field';
import { newTagDraft, tagDraftOf, TagFormFields, type TagDraft } from '@/routes/library/tag-form';
import { tagContentsView } from '@/routes/library/tags/tag-contents-view';
import { editTagForm, newTagForm } from '@/routes/library/tags/tag-form-view';
import { tagPickView } from '@/routes/library/tags/tag-pick-view';
import { TagTile } from '@/routes/library/tags/tag-tile';
import { TagsDialogs, type TagsOpening, type TagsView } from '@/routes/library/tags/tags-dialogs';
import { buildTagHouse, carriersOf } from '@/routes/library/tags/use-tag-carriers';
import { TagsPage } from '@/routes/library/tags-page';
import {
  ESTERNO_TAG,
  FEW_TAGS,
  OSPITI_ROLE,
  seedTagSamples,
  TAG_SAMPLE_AREAS,
  TAG_SAMPLE_DEVICES,
  TAG_SAMPLE_ENTITIES,
  TAG_SAMPLE_TAGS,
  TAG_SAMPLE_VENDORS,
} from '@/testing/tag-samples';

/** The samples' tags and icons, read without a hub: the tags are seeded, the icons stay empty. */
const TAG_SAMPLE_CACHE = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
});

TAG_SAMPLE_CACHE.setQueryData(LIBRARY_QUERY_KEYS.tags, FEW_TAGS);

/**
 * One tag form around a draft it owns.
 *
 * @param props - What it starts from.
 * @param props.title - What the sample shows.
 * @param props.start - The draft to begin with.
 * @param props.editing - The tag being edited.
 * @param props.swatchSize - The swatches' size.
 * @param props.hasPreview - Whether to show the preview.
 * @returns The sample.
 */
function TagFormSample(props: {
  readonly title: string;
  readonly start: TagDraft;
  readonly editing?: TagView;
  readonly swatchSize: 'small' | 'medium';
  readonly hasPreview: boolean;
}) {
  const [draft, setDraft] = useState(props.start);

  return (
    <div className="flex w-[35rem] max-w-full flex-col gap-3 rounded-card border border-border px-6 py-5.5">
      <p className="text-caption text-foreground-subtle">{props.title}</p>
      <TagFormFields
        draft={draft}
        onChange={setDraft}
        tags={FEW_TAGS}
        editing={props.editing}
        swatchSize={props.swatchSize}
        hasPreview={props.hasPreview}
        onSubmit={() => undefined}
      />
    </div>
  );
}

/**
 * The tag form: the page dialog's (new, clash, edit) and the tag field's (small swatches, no preview).
 *
 * @returns The samples.
 */
export function TagFormSamples() {
  return (
    <QueryClientProvider client={TAG_SAMPLE_CACHE}>
      <div className="flex flex-wrap gap-4">
        <TagFormSample
          title="New: type Giardino or Notte, the icon follows"
          start={newTagDraft(FEW_TAGS)}
          swatchSize="medium"
          hasPreview
        />
        <TagFormSample
          title="Clash"
          start={newTagDraft(FEW_TAGS, 'esterno')}
          swatchSize="medium"
          hasPreview
        />
        <TagFormSample
          title="Edit Esterno"
          start={tagDraftOf(ESTERNO_TAG)}
          editing={ESTERNO_TAG}
          swatchSize="medium"
          hasPreview
        />
        <TagFormSample
          title="The tag field's form"
          start={newTagDraft(FEW_TAGS, 'Luci')}
          swatchSize="small"
          hasPreview={false}
        />
      </div>
    </QueryClientProvider>
  );
}

/**
 * One tag field around the ids it owns.
 *
 * @param props - What it starts from.
 * @param props.title - What the sample shows.
 * @param props.start - The tag ids on the row.
 * @param props.disabled - Whether it is read-only.
 * @returns The sample.
 */
function TagFieldSample(props: {
  readonly title: string;
  readonly start: readonly string[];
  readonly disabled?: boolean;
}) {
  const [value, setValue] = useState(props.start);

  return (
    <div className="flex w-[30rem] max-w-full flex-col gap-2">
      <p className="text-caption text-foreground-subtle">{props.title}</p>
      <TagField value={value} onChange={setValue} canCreate disabled={props.disabled ?? false} />
    </div>
  );
}

/**
 * The tag field: none, a few, so many they fold, read-only.
 *
 * @returns The samples.
 */
export function TagFieldSamples() {
  return (
    <QueryClientProvider client={TAG_SAMPLE_CACHE}>
      <div className="flex flex-wrap gap-6">
        <TagFieldSample title="No tags" start={[]} />
        <TagFieldSample title="A few" start={['t1', 't3']} />
        <TagFieldSample title="Folded to two rows" start={FEW_TAGS.map((tag) => tag.id)} />
        <TagFieldSample title="Read-only" start={['t2', 't5']} disabled />
      </div>
    </QueryClientProvider>
  );
}

/** The Tags page's samples: the sample house seeded, so the page reads it without a hub. */
const TAGS_PAGE_CACHE = seedTagSamples(
  new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  }),
);

/** The same house with no tags at all. */
const EMPTY_TAGS_CACHE = seedTagSamples(
  new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  }),
  [],
);

/**
 * Lets the gallery's owner write everything.
 *
 * @returns True.
 */
function mayWrite(): boolean {
  return true;
}

/** The sample house as the tags show it. */
const SAMPLE_HOUSE = buildTagHouse({
  devices: TAG_SAMPLE_DEVICES,
  entities: TAG_SAMPLE_ENTITIES,
  areas: TAG_SAMPLE_AREAS,
  vendorNames: vendorNamesOf(TAG_SAMPLE_VENDORS),
  canWriteDevice: true,
  canWriteEntity: mayWrite,
});

/** No icons read: the gallery has no hub. */
const NO_ICONS = new Map<string, IconView>();

/**
 * A sample tag by name.
 *
 * @param name - Its name.
 * @returns The tag; the first one when the name is unknown.
 */
function sampleTag(name: string): TagView {
  return TAG_SAMPLE_TAGS.find((tag) => tag.name === name) ?? ESTERNO_TAG;
}

/**
 * One tile of a sample tag.
 *
 * @param props - The tag, the search and whether it rings.
 * @param props.name - The tag's name.
 * @param props.query - The page's search.
 * @param props.isHighlighted - Whether it rings.
 * @returns The tile.
 */
function TagTileSample(props: {
  readonly name: string;
  readonly query?: string;
  readonly isHighlighted?: boolean;
}) {
  const tag = sampleTag(props.name);

  return (
    <div className="w-60">
      <TagTile
        tag={tag}
        carriers={carriersOf(tag, SAMPLE_HOUSE)}
        query={props.query ?? ''}
        icons={NO_ICONS}
        tagIcons={NO_ICONS}
        isHighlighted={props.isHighlighted ?? false}
        onOpen={doNothing}
        onEdit={doNothing}
        onPick={doNothing}
      />
    </div>
  );
}

/** Does nothing: a sample's button. */
function doNothing(): void {
  // A sample.
}

/**
 * The tag tile's states: a tag on many things (its strip folds to +N), one on nothing, one found
 * through a thing it is on, and one ringing after a save (press Ring to play it again).
 *
 * @returns The samples.
 */
export function TagTileSamples() {
  const [ring, setRing] = useState(0);

  return (
    <div className="flex flex-wrap items-start gap-3">
      <TagTileSample name="Batteria" />
      <TagTileSample name="Natale" />
      <TagTileSample name="Esterno" query="giardino" />
      <TagTileSample key={ring} name="Clima" isHighlighted={ring > 0} />
      <Button
        variant="ghost"
        size="compact"
        onClick={() => {
          setRing((count) => count + 1);
        }}
      >
        Ring
      </Button>
      <div className="w-60">
        <AddTile
          label="New tag"
          colors={TAG_COLORS}
          slots={[]}
          slotDelay={60}
          dotStagger={25}
          onPress={doNothing}
        />
      </div>
    </div>
  );
}

/**
 * The Tags page over the sample house, and with no tags at all.
 *
 * @param props - Which.
 * @param props.isEmpty - The page with no tags.
 * @returns The page.
 */
export function TagsPageSample(props: { readonly isEmpty?: boolean }) {
  return (
    <QueryClientProvider client={props.isEmpty === true ? EMPTY_TAGS_CACHE : TAGS_PAGE_CACHE}>
      <MemoryRouter initialEntries={['/tags']}>
        <div className="h-[44rem] w-full overflow-hidden rounded-card border border-border">
          <TagsPage />
        </div>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** The Tags page dialog's views, each opened by a button. */
const DIALOG_SAMPLES: readonly { readonly label: string; readonly view: TagsView }[] = [
  { label: 'Ospiti (role note)', view: tagContentsView(sampleTag('Ospiti')) },
  { label: 'Batteria (searchable)', view: tagContentsView(sampleTag('Batteria')) },
  { label: 'Natale (empty)', view: tagContentsView(sampleTag('Natale')) },
  { label: 'New tag', view: newTagForm(TAG_SAMPLE_TAGS) },
  { label: 'Edit Ospiti', view: editTagForm(sampleTag('Ospiti')) },
  {
    label: 'Delete Ospiti (role)',
    view: { ...editTagForm(sampleTag('Ospiti')), isConfirming: true },
  },
  {
    label: 'What aaa groups (just made)',
    view: tagPickView(sampleTag('aaa'), SAMPLE_HOUSE, { fresh: true }),
  },
  { label: 'What Clima groups', view: tagPickView(sampleTag('Clima'), SAMPLE_HOUSE) },
  {
    label: 'What Clima groups, searched',
    view: { ...tagPickView(sampleTag('Clima'), SAMPLE_HOUSE), query: 'batt' },
  },
];

/**
 * The Tags page's dialog, one button per view.
 *
 * @returns The samples.
 */
export function TagsDialogSamples() {
  const [opening, setOpening] = useState<TagsOpening | null>(null);

  return (
    <QueryClientProvider client={TAGS_PAGE_CACHE}>
      <div className="flex flex-wrap gap-2">
        {DIALOG_SAMPLES.map((sample) => (
          <Button
            key={sample.label}
            variant="ghost"
            onClick={(event) => {
              setOpening({ view: sample.view, origin: event.currentTarget });
            }}
          >
            {sample.label}
          </Button>
        ))}
      </div>
      {opening === null ? null : (
        <TagsDialogs
          opening={opening}
          tags={TAG_SAMPLE_TAGS}
          house={SAMPLE_HOUSE}
          icons={NO_ICONS}
          tagIcons={NO_ICONS}
          roles={[OSPITI_ROLE]}
          onClose={() => {
            setOpening(null);
          }}
          onPulse={doNothing}
          onCreated={doNothing}
        />
      )}
    </QueryClientProvider>
  );
}
