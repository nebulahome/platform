/**
 * Installing a container from an image: the search - Docker Hub's images as the owner types, or an
 * image of any registry written whole - and the settings of the one picked, filled in from what the
 * image declares.
 *
 * It answers at once: the work goes on in a tile of its own on the page behind, until it is a
 * container.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { DOCKER_HUB, parseImageReference, type ImageSearchResult } from '@nebulahome/contracts';
import { AppIcon, FormMessage, Loading } from '@nebulahome/ui';

import { CatalogueAction } from '@/components/catalogue/catalogue-action';
import { CatalogueDialog } from '@/components/catalogue/catalogue-dialog';
import {
  CONTAINER_QUERY_KEYS,
  describeImage,
  fetchImageTags,
  IMAGE_QUERY_KEYS,
  installContainer,
  searchImages,
  type ImageSearch,
} from '@/containers/api';
import {
  applyDescription,
  checkInstall,
  EMPTY_INSTALL,
  pickImage,
  type InstallDraft,
} from '@/containers/install-form';
import { typedImageOf } from '@/containers/typed-image';
import { toMessage } from '@/lib/error-message';
import { shortCount } from '@/lib/format-count';
import { isWaiting } from '@/lib/is-waiting';
import { useDebounced } from '@/lib/use-debounced';
import { ContainerMark, tintOf } from '@/routes/containers/container-parts';
import { ImageResults, shortNameOf, type ImageSort } from '@/routes/containers/image-results';
import { InstallSettings } from '@/routes/containers/install-settings';

/** How long what a registry says is trusted while the dialog is open. */
const REGISTRY_STALE_MS = 5 * 60_000;

/** What the dialog needs. */
export type InstallContainerDialogProps = {
  readonly isOpen: boolean;

  /** The names containers already have. */
  readonly taken: readonly string[];
  readonly onClose: () => void;
};

/** The image picked, and the form as it starts for it. */
type Picked = {
  readonly start: InstallDraft;

  /** What Docker Hub says of it; null for one typed whole. */
  readonly found: ImageSearchResult | null;
};

/** Nothing wrong, the same each time. */
const NO_ERRORS: Readonly<Record<string, string>> = {};

/**
 * Renders the dialog.
 *
 * @param props - See {@link InstallContainerDialogProps}.
 * @returns The dialog.
 */
export function InstallContainerDialog(props: InstallContainerDialogProps) {
  const { t } = useTranslation();

  const { isOpen, taken, onClose } = props;
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ImageSort>('stars');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [edits, setEdits] = useState<Partial<InstallDraft>>({});
  const [errors, setErrors] = useState(NO_ERRORS);
  const typed = typedImageOf(useDebounced(search, 350));
  const results = useQuery<ImageSearch>({
    queryKey: IMAGE_QUERY_KEYS.search(typed.query),
    enabled: isOpen && typed.query.length >= 2,

    /**
     * A search Docker Hub did not answer is asked again as soon as the dialog opens again.
     *
     * @param cached - The search, as it is cached.
     * @returns How long it is trusted.
     */
    staleTime: (cached) => (cached.state.data?.notice == null ? REGISTRY_STALE_MS : 0),

    /**
     * Asks Docker Hub.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns What it found.
     */
    queryFn: async ({ signal }) => searchImages(typed.query, signal),
  });
  const image = picked?.start.image ?? '';
  const tags = useQuery({
    queryKey: IMAGE_QUERY_KEYS.tags(image),
    enabled: picked !== null,
    staleTime: REGISTRY_STALE_MS,
    retry: false,

    /**
     * Reads the image's tags.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The tags.
     */
    queryFn: async ({ signal }) => fetchImageTags(image, signal),
  });
  const pickedTag = picked?.start.tag ?? '';
  const declared = useQuery({
    queryKey: IMAGE_QUERY_KEYS.describe(image, pickedTag),
    enabled: picked !== null,
    staleTime: REGISTRY_STALE_MS,
    retry: false,

    /**
     * Reads what the image declares.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns It.
     */
    queryFn: async ({ signal }) => describeImage(image, pickedTag, signal),
  });
  // What the image declares, under what the owner changed: read late, it never undoes an edit.
  const filled = useMemo(
    () =>
      picked === null || declared.data === undefined
        ? (picked?.start ?? EMPTY_INSTALL)
        : applyDescription(picked.start, declared.data),
    [picked, declared.data],
  );
  const draft = { ...filled, ...edits };
  const install = useMutation({
    mutationFn: installContainer,

    /** Shuts the dialog, and reads the list: the install is a tile of its own there now. */
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONTAINER_QUERY_KEYS.list });
      show(null);
      setSearch('');
      onClose();
    },
  });

  /**
   * Opens an image's settings afresh, or goes back to the search.
   *
   * @param next - The image, and what is known of it; null for the search.
   */
  function show(next: Picked | null): void {
    install.reset();
    setEdits({});
    setErrors(NO_ERRORS);
    setPicked(next);
  }

  /** Checks the form and sends it. */
  const submit = (): void => {
    const checked = checkInstall(draft, taken);

    setErrors(checked.errors ?? NO_ERRORS);

    if (checked.request !== null) {
      install.mutate(checked.request);
    }
  };

  const isReading = isWaiting(declared);
  const { registry } = parseImageReference(image);
  const isOnHub = registry === DOCKER_HUB;
  const name = shortNameOf(image);

  return (
    <CatalogueDialog
      isOpen={isOpen}
      onClose={() => {
        show(null);
        setSearch('');
        onClose();
      }}
      icon="container"
      title={t('containers.installContainerDialog.installAContainer', 'Install a container')}
      subtitle={t(
        'containers.installContainerDialog.from',
        'From Docker Hub, or from another registry by writing the whole image',
      )}
      search={search}
      onSearch={setSearch}
      searchPlaceholder={t(
        'containers.installContainerDialog.searchOrType',
        'Search images, or type ghcr.io/owner/app',
      )}
      results={
        <ImageResults
          typed={typed}
          found={results.data?.results}
          notice={results.data?.notice ?? null}
          error={results.error === null ? null : toMessage(results.error)}
          isFetching={results.isFetching}
          onRetry={() => {
            void results.refetch();
          }}
          sort={sort}
          onSort={setSort}
          onSearch={setSearch}
          onPick={(repository, tag, found) => {
            show({ start: { ...pickImage(EMPTY_INSTALL, repository, taken), tag }, found });
          }}
        />
      }
      item={
        picked === null
          ? null
          : {
              id: image,
              name,
              tint: tintOf(name),
              logo: <ContainerMark name={name} icon="container" size={80} />,
              by: (
                <>
                  {picked.found?.isOfficial === true ? (
                    <span className="inline-flex items-center gap-1 font-medium text-primary">
                      <AppIcon id="badge-check" size={15} />
                      {t('containers.installContainerDialog.dockerOfficial', 'Docker official')}
                    </span>
                  ) : null}
                  <span className="font-mono text-mono-caption break-all">{image}</span>
                </>
              ),
              isBusy: install.isPending,

              /** Goes back to the search. */
              onBack: () => {
                show(null);
              },
              action: (
                <CatalogueAction
                  icon="download"
                  label={t('containers.installContainerDialog.install', 'Install')}
                  isBusy={install.isPending}
                  isDisabled={isReading}
                  problems={[
                    ...(install.error === null ? [] : [toMessage(install.error)]),
                    ...(errors === NO_ERRORS
                      ? []
                      : [
                          t(
                            'containers.installContainerDialog.somethingToCorrect',
                            'Something to correct in the settings.',
                          ),
                        ]),
                  ]}
                  onRun={submit}
                />
              ),
              facts: [
                ...(picked.found === null
                  ? []
                  : [
                      {
                        label: t('containers.installContainerDialog.stars', 'Stars'),
                        value: (
                          <>
                            <AppIcon id="star" size={13} className="text-lamp" />
                            {shortCount(picked.found.stars)}
                          </>
                        ),
                      },
                      {
                        label: t('containers.installContainerDialog.downloads', 'Downloads'),
                        value: shortCount(picked.found.pulls),
                      },
                    ]),
                {
                  label: t('containers.installContainerDialog.registry', 'Registry'),
                  value: isOnHub
                    ? t('containers.installContainerDialog.dockerHub', 'Docker Hub')
                    : registry,
                },
              ],
              description: picked.found?.description ?? declared.data?.description ?? null,
              children: (
                <>
                  {declared.isError ? (
                    <FormMessage tone="muted">
                      {t(
                        'containers.installContainerDialog.notRead',
                        'What the image declares could not be read: add its ports and folders yourself.',
                      )}
                    </FormMessage>
                  ) : null}
                  <InstallSettings
                    draft={draft}
                    errors={errors}
                    tags={tags.data?.tags.map((tag) => tag.name) ?? []}
                    pending={
                      isReading ? (
                        <Loading
                          size="line"
                          label={t(
                            'containers.installContainerDialog.readingWhatTheImage',
                            'Reading what the image declares…',
                          )}
                        />
                      ) : null
                    }
                    onEdit={(change) => {
                      setEdits((current) => ({ ...current, ...change }));
                    }}
                    onSubmit={submit}
                  />
                </>
              ),
            }
      }
    />
  );
}
