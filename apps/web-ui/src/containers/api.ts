/**
 * The calls the containers pages make.
 *
 * Every answer is parsed with the contract's schema, as everywhere else, so a server that changes
 * the shape fails the parse instead of drawing a page out of whatever arrived.
 */
import { z } from 'zod';

import {
  composeDocumentSchema,
  composeValidationSchema,
  containerDetailSchema,
  containerLogsReplySchema,
  containersViewSchema,
  containerSummarySchema,
  imageDescriptionSchema,
  imageSearchReplySchema,
  imageTagsReplySchema,
  type ComposeDefinition,
  type ComposeDocument,
  type ComposeValidation,
  type ContainerAction,
  type ContainerDetail,
  type ContainerInstallRequest,
  type ContainerLogsReply,
  type ContainersView,
  type ContainerSummary,
  type ImageDescription,
  type HubNotice,
  type ImageSearchReply,
  type ImageTagsReply,
} from '@nebulahome/contracts';

import { apiRequest } from '@/lib/api-client';
import { isApiError } from '@/lib/api-error';

/** Where the containers are cached. */
export const CONTAINER_QUERY_KEYS = {
  all: ['containers'],
  list: ['containers', 'list'],
  /**
   * Where one container is cached.
   *
   * @param name - Its name.
   * @returns The key.
   */
  one: (name: string) => ['containers', 'one', name] as const,

  /**
   * Where one container's logs are cached.
   *
   * @param name - Its name.
   * @returns The key.
   */
  logs: (name: string) => ['containers', 'logs', name] as const,

  /**
   * Where the file of a compose project deployed from here is cached.
   *
   * @param project - The project.
   * @returns The key.
   */
  compose: (project: string) => ['containers', 'compose', project] as const,
} as const;

/** Where what the registries say is cached: it changes slowly, and is not the machine's. */
export const IMAGE_QUERY_KEYS = {
  /**
   * Where a search is cached.
   *
   * @param query - What was looked for.
   * @returns The key.
   */
  search: (query: string) => ['container-images', 'search', query] as const,

  /**
   * Where an image's tags are cached.
   *
   * @param image - The image.
   * @returns The key.
   */
  tags: (image: string) => ['container-images', 'tags', image] as const,

  /**
   * Where what an image declares is cached.
   *
   * @param image - The image.
   * @param tag - The tag.
   * @returns The key.
   */
  describe: (image: string, tag: string) => ['container-images', 'describe', image, tag] as const,
} as const;

/**
 * The path of one container.
 *
 * @param name - Its name.
 * @returns `/containers/<name>`.
 */
function pathOf(name: string): string {
  return `/containers/${encodeURIComponent(name)}`;
}

/**
 * The path of one compose project.
 *
 * @param project - The project.
 * @returns `/compose-projects/<project>`.
 */
function composePathOf(project: string): string {
  return `/compose-projects/${encodeURIComponent(project)}`;
}

/**
 * Reads every container, and whether Docker can be seen.
 *
 * @param signal - Cancels the request.
 * @returns Docker's status, the containers, and what is being installed or deployed.
 */
export async function fetchContainers(signal?: AbortSignal): Promise<ContainersView> {
  return apiRequest('/containers', containersViewSchema, { signal });
}

/**
 * Reads one container.
 *
 * @param name - Its name.
 * @param signal - Cancels the request.
 * @returns The container.
 */
export async function fetchContainer(name: string, signal?: AbortSignal): Promise<ContainerDetail> {
  return apiRequest(pathOf(name), containerDetailSchema, { signal });
}

/**
 * Reads the last lines a container wrote, or those after the last read.
 *
 * @param name - Its name.
 * @param tail - How many lines at most.
 * @param since - Only those after this cursor, which the last read answered.
 * @param signal - Cancels the request.
 * @returns The lines, oldest first, and where the next read carries on.
 */
export async function fetchContainerLogs(
  name: string,
  tail: number,
  since?: string,
  signal?: AbortSignal,
): Promise<ContainerLogsReply> {
  const query = new URLSearchParams({ tail: String(tail) });

  if (since !== undefined) {
    query.set('since', since);
  }

  return apiRequest(`${pathOf(name)}/logs?${query.toString()}`, containerLogsReplySchema, {
    signal,
  });
}

/**
 * Starts, stops or restarts a container.
 *
 * @param name - Its name.
 * @param action - What to do.
 * @returns The container as it now is.
 */
export async function controlContainer(
  name: string,
  action: ContainerAction,
): Promise<ContainerSummary> {
  return apiRequest(`${pathOf(name)}/${action}`, containerSummarySchema, { method: 'POST' });
}

/**
 * Lets this browser open the containers' own pages: the API puts the access token in the cookie
 * `/api/ingress/` reads, which the page's own requests carry where no header can go.
 */
export async function openIngressSession(): Promise<void> {
  // `204`: nothing to validate.
  await apiRequest('/ingress/session', z.undefined(), { method: 'POST' });
}

/**
 * Starts updating a container to the newest image on offer.
 *
 * @param name - Its name.
 */
export async function updateContainer(name: string): Promise<void> {
  await apiRequest(`${pathOf(name)}/update`, z.unknown(), { method: 'POST' });
}

/**
 * Stops and removes a container.
 *
 * @param name - Its name.
 * @param removeVolumes - Also the volumes Docker made for it alone.
 */
export async function removeContainer(name: string, removeVolumes: boolean): Promise<void> {
  await apiRequest(`${pathOf(name)}?volumes=${String(removeVolumes)}`, z.unknown(), {
    method: 'DELETE',
  });
}

/** What Docker Hub found, or why it could not be searched, told as the Community Hub's is. */
export type ImageSearch = ImageSearchReply & { readonly notice: HubNotice | null };

/**
 * Looks for images on Docker Hub. Docker Hub not answering is an answer here: an image of another
 * registry can be installed all the same.
 *
 * @param query - What to look for.
 * @param signal - Cancels the request.
 * @returns What Docker Hub found.
 * @throws {ApiError} When it is Nebula Home that did not answer, or refused.
 */
export async function searchImages(query: string, signal?: AbortSignal): Promise<ImageSearch> {
  try {
    const { results } = await apiRequest(
      `/container-images/search?q=${encodeURIComponent(query)}`,
      imageSearchReplySchema,
      { signal },
    );

    return { results, notice: null };
  } catch (error: unknown) {
    if (!isApiError(error) || error.code !== 'UPSTREAM') {
      throw error;
    }

    const { status, reason } = error.details;

    return {
      results: [],
      notice: {
        state: status === undefined ? 'unreachable' : 'failing',
        reason: typeof reason === 'string' ? `${error.message}: ${reason}` : error.message,
      },
    };
  }
}

/**
 * Reads the tags of an image worth offering.
 *
 * @param image - The image, without a tag.
 * @param signal - Cancels the request.
 * @returns The tags, the newest first.
 */
export async function fetchImageTags(image: string, signal?: AbortSignal): Promise<ImageTagsReply> {
  return apiRequest(
    `/container-images/tags?image=${encodeURIComponent(image)}`,
    imageTagsReplySchema,
    { signal },
  );
}

/**
 * Reads what an image declares: its ports, its environment, its volumes.
 *
 * @param image - The image, without a tag.
 * @param tag - The tag.
 * @param signal - Cancels the request.
 * @returns What it declares.
 */
export async function describeImage(
  image: string,
  tag: string,
  signal?: AbortSignal,
): Promise<ImageDescription> {
  return apiRequest(
    `/container-images/describe?image=${encodeURIComponent(image)}&tag=${encodeURIComponent(tag)}`,
    imageDescriptionSchema,
    { signal },
  );
}

/**
 * Starts installing a container; the list follows it.
 *
 * @param request - What the form said.
 */
export async function installContainer(request: ContainerInstallRequest): Promise<void> {
  await apiRequest('/containers', z.unknown(), { method: 'POST', body: request });
}

/**
 * Forgets an install that failed.
 *
 * @param name - The container's name.
 */
export async function dismissInstall(name: string): Promise<void> {
  await apiRequest(`/container-installs/${encodeURIComponent(name)}`, z.unknown(), {
    method: 'DELETE',
  });
}

/**
 * Checks a compose file without running anything.
 *
 * @param definition - The project, its file and its `.env`.
 * @returns What is wrong, and the services it declares.
 */
export async function validateCompose(definition: ComposeDefinition): Promise<ComposeValidation> {
  return apiRequest('/compose-projects/validate', composeValidationSchema, {
    method: 'POST',
    body: definition,
  });
}

/**
 * Keeps a compose file and brings its project up: a new project, or a change to one.
 *
 * @param definition - The project, its file and its `.env`.
 * @param isNew - Whether the project is new.
 */
export async function deployCompose(definition: ComposeDefinition, isNew: boolean): Promise<void> {
  await (isNew
    ? apiRequest('/compose-projects', z.unknown(), { method: 'POST', body: definition })
    : apiRequest(composePathOf(definition.project), z.unknown(), {
        method: 'PUT',
        body: { file: definition.file, env: definition.env },
      }));
}

/**
 * Reads the file and `.env` of a compose project deployed from here.
 *
 * @param project - The project.
 * @param signal - Cancels the request.
 * @returns Them.
 */
export async function fetchCompose(
  project: string,
  signal?: AbortSignal,
): Promise<ComposeDocument> {
  return apiRequest(composePathOf(project), composeDocumentSchema, { signal });
}

/**
 * Starts, stops, or pulls newer images for every service of a compose project.
 *
 * @param project - The project.
 * @param action - What to do.
 */
export async function controlCompose(
  project: string,
  action: 'start' | 'stop' | 'pull',
): Promise<void> {
  await apiRequest(`${composePathOf(project)}/${action}`, z.unknown(), { method: 'POST' });
}

/**
 * Takes a compose project down, and forgets it.
 *
 * @param project - The project.
 * @param removeVolumes - Also its volumes.
 * @param removeFiles - Also its folder.
 */
export async function removeCompose(
  project: string,
  removeVolumes: boolean,
  removeFiles: boolean,
): Promise<void> {
  await apiRequest(
    `${composePathOf(project)}?volumes=${String(removeVolumes)}&files=${String(removeFiles)}`,
    z.unknown(),
    { method: 'DELETE' },
  );
}
