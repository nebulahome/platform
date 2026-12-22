/**
 * What the search for an image found: the image just as it was typed, when it names a registry or a
 * tag, then Docker Hub's, in the order asked for. Nothing typed yet, a few names to start from.
 */
import { useTranslation } from 'react-i18next';

import type { HubNotice, ImageSearchResult } from '@nebulahome/contracts';
import { Button, FormMessage, NoMatches, Segmented } from '@nebulahome/ui';

import { CATALOGUE_ROWS, CatalogueGroup } from '@/components/catalogue/catalogue-results';
import { CatalogueCount, CatalogueRow, Stars } from '@/components/catalogue/catalogue-row';
import { SourceNotice } from '@/components/catalogue/source-notice';
import type { TypedImage } from '@/containers/typed-image';
import { ContainerMark, tintOf } from '@/routes/containers/container-parts';

/** What Docker Hub's images are sorted by. */
export const IMAGE_SORTS = ['stars', 'downloads', 'name'] as const;

/** What Docker Hub's images are sorted by. */
export type ImageSort = (typeof IMAGE_SORTS)[number];

/** Images many houses run, to start from. */
const STARTERS = ['jellyfin', 'pihole', 'grafana', 'nginx'] as const;

/**
 * The image's own name, which its container is offered and its colour follows.
 *
 * @param image - The image: `linuxserver/jellyfin`.
 * @returns `jellyfin`.
 */
export function shortNameOf(image: string): string {
  return image.split('/').at(-1) ?? image;
}

/**
 * Sorts what Docker Hub found, in the browser: it answers a page of a few.
 *
 * @param images - What it found.
 * @param sort - What by.
 * @returns Them, sorted: by name A to Z, or the most stars or downloads first.
 */
function sorted(images: readonly ImageSearchResult[], sort: ImageSort): ImageSearchResult[] {
  return [...images].sort((one, other) =>
    sort === 'name'
      ? one.repository.localeCompare(other.repository)
      : sort === 'stars'
        ? other.stars - one.stars
        : other.pulls - one.pulls,
  );
}

/** What an image's row needs. */
type ImageRowProps = {
  readonly image: string;
  readonly found: ImageSearchResult | null;
  readonly note?: string;
  readonly onOpen: () => void;
};

/**
 * One image.
 *
 * @param props - See {@link ImageRowProps}.
 * @returns Its row.
 */
function ImageRow(props: ImageRowProps) {
  const { t } = useTranslation();
  const { image, found, note, onOpen } = props;
  const official = t('containers.installContainerDialog.dockerOfficial', 'Docker official');
  const name = shortNameOf(image);

  return (
    <CatalogueRow
      logo={<ContainerMark name={name} icon="container" size={48} />}
      name={image}
      tint={tintOf(name)}
      officialLabel={found?.isOfficial === true ? official : undefined}
      description={found?.description ?? null}
      facts={
        found === null ? (
          <span>{note}</span>
        ) : (
          <>
            <Stars count={found.stars} />
            <CatalogueCount
              icon="download"
              count={found.pulls}
              title={t('containers.installContainerDialog.downloadCount', {
                count: found.pulls,
                defaultValue_one: '{{count}} download',
                defaultValue_other: '{{count}} downloads',
              })}
            />
            {found.isOfficial ? <span>{official}</span> : null}
          </>
        )
      }
      onOpen={onOpen}
    />
  );
}

/** What the list needs. */
export type ImageResultsProps = {
  /** What was typed, read. */
  readonly typed: TypedImage;

  /** What Docker Hub found; undefined until it answers. */
  readonly found: readonly ImageSearchResult[] | undefined;

  /** Why Docker Hub could not be searched; null when it was. */
  readonly notice: HubNotice | null;

  /** Why Nebula Home could not ask it, in a sentence. */
  readonly error: string | null;

  /** Whether it is being asked now, and asks it again. */
  readonly isFetching: boolean;
  readonly onRetry: () => void;

  readonly sort: ImageSort;
  readonly onSort: (sort: ImageSort) => void;

  /** Searches for something else; an empty search clears it. */
  readonly onSearch: (search: string) => void;

  /** Opens an image's settings, with its tag when one was typed. */
  readonly onPick: (image: string, tag: string, found: ImageSearchResult | null) => void;
};

/**
 * Renders the list.
 *
 * @param props - See {@link ImageResultsProps}.
 * @returns The images.
 */
export function ImageResults(props: ImageResultsProps) {
  const { t } = useTranslation();
  const { typed, found, notice, error, isFetching, onRetry, sort, onSort, onSearch, onPick } =
    props;
  const { exact, query, isPinned } = typed;
  const isAsking = query.length >= 2;

  if (isPinned) {
    return (
      <NoMatches
        isInPanel
        query=""
        message={t(
          'containers.installContainerDialog.pinned',
          'An image pinned to a digest cannot be installed from here.',
        )}
        hint={t('containers.installContainerDialog.pinnedHint', 'Write it with its tag instead.')}
      />
    );
  }

  if (!isAsking && exact === null) {
    return (
      <div className="flex grow flex-col items-center justify-center gap-4 py-16 text-center">
        <p className="text-ui text-foreground-muted">
          {t(
            'containers.installContainerDialog.typeAnImage',
            "Type an image's name, or start from one of these.",
          )}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {STARTERS.map((starter) => (
            <Button
              key={starter}
              variant="ghost"
              size="compact"
              onClick={() => {
                onSearch(starter);
              }}
            >
              {starter}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex grow flex-col gap-7">
      {exact === null ? null : (
        <CatalogueGroup
          label={
            query === ''
              ? t('containers.installContainerDialog.anotherRegistry', 'From another registry')
              : t('containers.installContainerDialog.asTyped', 'As you typed it')
          }
          aside={exact.registry}
        >
          <ul className={CATALOGUE_ROWS}>
            <ImageRow
              image={exact.image}
              found={null}
              note={t('containers.installContainerDialog.withTag', 'Tag {{tag}}', {
                tag: exact.tag,
              })}
              onOpen={() => {
                onPick(exact.image, exact.tag, null);
              }}
            />
          </ul>
        </CatalogueGroup>
      )}

      {!isAsking ? null : error !== null ? (
        <FormMessage>{error}</FormMessage>
      ) : notice !== null ? (
        <SourceNotice
          source="docker-hub"
          notice={notice}
          isOverList={exact !== null}
          isAsking={isFetching}
          onRetry={onRetry}
        />
      ) : found === undefined ? (
        <p role="status" className="py-16 text-center text-ui text-foreground-subtle">
          {t('containers.installContainerDialog.askingDockerHub', 'Asking Docker Hub…')}
        </p>
      ) : found.length === 0 ? (
        <NoMatches
          isInPanel
          query={query}
          message={t(
            'containers.installContainerDialog.dockerHubHasNo',
            'Docker Hub has no image called “{{query}}”.',
            { query },
          )}
          clearLabel={t('library.searchField.clearTheSearch', 'Clear the search')}
          onClear={() => {
            onSearch('');
          }}
        />
      ) : (
        <CatalogueGroup
          label={t('containers.installContainerDialog.dockerHubImages', 'Docker Hub images')}
          aside={
            <Segmented
              label={t('containers.installContainerDialog.sortBy', 'Sort by')}
              size="compact"
              options={[
                {
                  value: 'stars',
                  label: t('containers.installContainerDialog.stars', 'Stars'),
                },
                {
                  value: 'downloads',
                  label: t('containers.installContainerDialog.downloads', 'Downloads'),
                },
                { value: 'name', label: t('containers.installContainerDialog.name', 'Name') },
              ]}
              value={sort}
              onChange={onSort}
            />
          }
        >
          <ul className={CATALOGUE_ROWS}>
            {sorted(found, sort).map((image) => (
              <ImageRow
                key={image.repository}
                image={image.repository}
                found={image}
                onOpen={() => {
                  onPick(image.repository, 'latest', image);
                }}
              />
            ))}
          </ul>
        </CatalogueGroup>
      )}
    </div>
  );
}
