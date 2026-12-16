/**
 * The tags redesign in the gallery: the tag form (new, a clash, an edit).
 *
 * Tag glyphs come from the hub's catalogue, so without a hub the icon button may show an empty
 * square.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

import type { TagView } from '@nebulahome/contracts';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { TagField } from '@/routes/library/tag-field';
import { newTagDraft, tagDraftOf, TagFormFields, type TagDraft } from '@/routes/library/tag-form';
import { ESTERNO_TAG, FEW_TAGS } from '@/testing/tag-samples';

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
