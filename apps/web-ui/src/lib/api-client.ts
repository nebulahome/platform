/**
 * The only place this application talks to the API.
 *
 * Three things happen here that must not be spread across the components that call it.
 *
 * **Responses are parsed, not cast.** Every call names the Zod schema its answer must satisfy.
 * A server that changes shape produces a loud failure at the boundary rather than `undefined`
 * arriving somewhere three components away.
 *
 * **A 401 refreshes once, then retries.** The access token lives fifteen minutes, so this will
 * happen to every session that stays open.
 *
 * **Refreshes are single-flight, and that is a correctness requirement rather than an
 * optimisation.** A refresh token is single-use, and presenting a spent one is how the API
 * detects theft: it revokes the entire session family. Two requests that both hit a 401 and both
 * refresh would present the same token twice and sign the person out - the client would have
 * framed itself as an attacker. One in-flight refresh, awaited by everyone.
 */
import { z } from 'zod';

import { useMaintenance } from '@/auth/maintenance-store';
import { readRefreshToken, writeRefreshToken } from '@/auth/token-storage';
import { translate } from '@/i18n/messages';
import { ApiError, isApiUnreachable, toApiError } from '@/lib/api-error';

/** Where the API lives. Same origin in development, where Vite proxies `/api` across. */
const BASE_PATH = '/api/v1';

/**
 * An address on the API, for what the browser fetches itself: a download's link.
 *
 * @param path - The path below `/api/v1`.
 * @returns The address.
 */
export function apiPath(path: string): string {
  return `${BASE_PATH}${path}`;
}

/**
 * A collection response.
 *
 * @param item - What one entry looks like.
 * @returns The schema of a whole collection of them.
 */
export const collectionSchema = <TItem extends z.ZodType>(
  item: TItem,
): z.ZodObject<{ items: z.ZodArray<TItem> }> => z.object({ items: z.array(item) });

/** What one call needs. */
export type RequestOptions = {
  /** The HTTP method. Defaults to `GET`. */
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

  /** The body, serialised as JSON. */
  readonly body?: unknown;

  /** Whether to attach the access token, and to refresh it on a 401. Defaults to true. */
  readonly isAuthenticated?: boolean;

  /** Cancels the request. */
  readonly signal?: AbortSignal | undefined;

  /** What the caller can take back. JSON unless said otherwise. */
  readonly accept?: string;

  /**
   * Headers a particular endpoint asks for, such as `Idempotency-Key` on a command.
   *
   * Never the credential or the content type: those are this module's, set after these, so a
   * caller cannot present a token of its own or send a body the server reads as something else.
   */
  readonly headers?: Readonly<Record<string, string>>;
};

/** What the client needs from the session to do its work. */
export type SessionBridge = {
  /** The access token to present, or null when there is none. */
  readonly readAccessToken: () => string | null;

  /** Records a freshly minted pair. */
  readonly onRefreshed: (accessToken: string, refreshToken: string) => void;

  /** Called when the session is gone for good and the person has to sign in again. */
  readonly onSignedOut: () => void;
};

/** The session the client is currently working on behalf of. */
let session: SessionBridge | undefined;

/** The refresh in flight, if there is one. Everybody who needs a token awaits this. */
let refreshInFlight: Promise<string | null> | undefined;

/**
 * Tells the client how to reach the session.
 *
 * Injected rather than imported, because the store imports the client to make its calls; having
 * the client import the store back would be a cycle, and the one that survives a bundler is
 * never the one you expect.
 *
 * @param bridge - How to read and update the tokens.
 */
export function connectSession(bridge: SessionBridge): void {
  session = bridge;
}

/**
 * Turns a failed answer into the error it is - and, when it says the installation is being
 * restored, puts the maintenance screen up: whichever request met it, the whole page is waiting.
 *
 * @param response - The answer.
 * @param body - Its parsed body.
 * @returns The error.
 */
function failureOf(response: Response, body: unknown): ApiError {
  const failure = toApiError(response, body);

  if (failure.code === 'MAINTENANCE') {
    useMaintenance.getState().enter();
  }

  return failure;
}

/**
 * Sends one request, without any refresh handling.
 *
 * @param path - The path below `/api/v1`.
 * @param options - Method, body, credentials and cancellation.
 * @param accessToken - The token to present, when there is one.
 * @returns The raw response.
 * @throws {ApiError} When the request never reached the server.
 */
async function send(
  path: string,
  options: RequestOptions,
  accessToken: string | null,
): Promise<Response> {
  const headers = new Headers(options.headers);

  headers.set('accept', options.accept ?? 'application/json');

  if (options.body !== undefined) {
    headers.set('content-type', 'application/json');
  }

  if (accessToken !== null) {
    headers.set('authorization', `Bearer ${accessToken}`);
  }

  try {
    return await globalThis.fetch(`${BASE_PATH}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  } catch (cause: unknown) {
    // An aborted request is the caller changing their mind, not a failure worth rendering.
    if (cause instanceof DOMException && cause.name === 'AbortError') {
      throw cause;
    }

    throw new ApiError({
      code: 'NETWORK',
      status: 0,
      message: translate('errors.unreachable', 'The server could not be reached'),
      cause,
    });
  }
}

/**
 * Reads a response body, tolerating the ones that have none.
 *
 * @param response - The response to read.
 * @returns The parsed body, or undefined for a `204`.
 */
async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return undefined;
  }

  try {
    return (await response.json()) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Exchanges the stored refresh token for a new pair, once.
 *
 * @returns The new access token, or null when there is nothing to refresh with or the refresh
 * was refused. A refusal is terminal: the token was spent, revoked or belongs to a session the
 * API has ended, and none of those get better by trying again.
 * @throws {ApiError} When the API could not be reached, which is not a refusal and leaves the
 * stored token exactly where it was.
 */
async function refreshOnce(): Promise<string | null> {
  const refreshToken = readRefreshToken();

  if (refreshToken === null) {
    return null;
  }

  const response = await send(
    '/auth/refresh',
    { method: 'POST', body: { refreshToken }, isAuthenticated: false },
    null,
  );

  if (!response.ok) {
    const failure = failureOf(response, await readBody(response));

    // Not every failed answer is the API refusing the token. A `502` is the proxy in front
    // saying the API is not there - which it is not, for the first seconds after `pnpm dev`
    // and for the length of every restart. Throwing the token away on that would sign a person
    // out of a wall tablet every time the service was redeployed, for no reason the token could
    // have known about. Only an answer from the API itself is final.
    // Nor is a restore in progress: the session may well outlive it, if it fails. Nor a rate
    // limit, which is about how often the token was offered, not about the token.
    if (isApiUnreachable(failure) || failure.code === 'MAINTENANCE' || response.status === 429) {
      throw failure;
    }

    writeRefreshToken(null);
    session?.onSignedOut();

    return null;
  }

  const body = (await readBody(response)) as
    { tokens?: { accessToken?: unknown; refreshToken?: unknown } } | undefined;
  const accessToken = body?.tokens?.accessToken;
  const nextRefreshToken = body?.tokens?.refreshToken;

  if (typeof accessToken !== 'string' || typeof nextRefreshToken !== 'string') {
    writeRefreshToken(null);
    session?.onSignedOut();

    return null;
  }

  writeRefreshToken(nextRefreshToken);
  session?.onRefreshed(accessToken, nextRefreshToken);

  return accessToken;
}

/**
 * Refreshes, or joins the refresh already running.
 *
 * @returns The new access token, or null when the session is over.
 */
export async function refreshAccessToken(): Promise<string | null> {
  refreshInFlight ??= refreshOnce().finally(() => {
    refreshInFlight = undefined;
  });

  return refreshInFlight;
}

/**
 * Sends one request with the session's credential, refreshing it once on a 401.
 *
 * @param path - The path below `/api/v1`.
 * @param options - Method, body, credentials and cancellation.
 * @returns The response, which may still be a refusal.
 * @throws {ApiError} When the server cannot be reached, or the credential is gone for good.
 */
async function sendWithCredential(path: string, options: RequestOptions): Promise<Response> {
  const isAuthenticated = options.isAuthenticated ?? true;
  const response = await send(
    path,
    options,
    isAuthenticated ? (session?.readAccessToken() ?? null) : null,
  );

  if (response.status !== 401 || !isAuthenticated) {
    return response;
  }

  const accessToken = await refreshAccessToken();

  if (accessToken === null) {
    throw failureOf(response, await readBody(response));
  }

  return send(path, options, accessToken);
}

/**
 * Reads a picture from the API: a map tile, for the map to draw.
 *
 * A plain `<img>` cannot carry the credential, so the map fetches each tile through here and
 * shows the bytes it gets back.
 *
 * @param path - The path below `/api/v1`.
 * @param options - Credentials and cancellation.
 * @returns The picture.
 * @throws {ApiError} When the server refuses, or cannot be reached.
 */
export async function apiBlob(path: string, options: RequestOptions = {}): Promise<Blob> {
  const response = await sendWithCredential(path, {
    ...options,
    accept: options.accept ?? 'image/png,image/*',
  });

  if (!response.ok) {
    throw failureOf(response, await readBody(response));
  }

  return response.blob();
}

/**
 * Calls the API and validates what comes back.
 *
 * @param path - The path below `/api/v1`.
 * @param schema - What a successful body must satisfy.
 * @param options - Method, body, credentials and cancellation.
 * @returns The parsed body.
 * @throws {ApiError} When the server refuses, when it cannot be reached, or when its answer does
 * not match `schema`.
 */
export async function apiRequest<TSchema extends z.ZodType>(
  path: string,
  schema: TSchema,
  options: RequestOptions = {},
): Promise<z.output<TSchema>> {
  const response = await sendWithCredential(path, options);
  const body = await readBody(response);

  if (!response.ok) {
    throw failureOf(response, body);
  }

  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    throw new ApiError({
      code: 'VALIDATION',
      status: response.status,
      message: translate(
        'errors.shape',
        'The answer from {{path}} is not the shape this client expects',
        { path },
      ),
      details: {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      traceId: response.headers.get('x-trace-id') ?? '',
    });
  }

  return parsed.data;
}

/** What an upload reports while it goes, and how it is stopped. */
export type UploadOptions = {
  /** Called as the bytes leave: how many, of how many. */
  readonly onProgress?: (loaded: number, total: number) => void;

  /** Stops the upload. */
  readonly signal?: AbortSignal;
};

/**
 * Sends one upload, without any refresh handling.
 *
 * Through `XMLHttpRequest` rather than `fetch`, which says nothing about a body as it leaves.
 *
 * @param path - The path below `/api/v1`.
 * @param body - The file.
 * @param options - Progress and cancellation.
 * @param accessToken - The token to present, when there is one.
 * @returns The status and the parsed body.
 * @throws {ApiError} When the upload never reached the server, or stopped on the way.
 * @throws {DOMException} When it was aborted.
 */
async function sendUpload(
  path: string,
  body: Blob,
  options: UploadOptions,
  accessToken: string | null,
): Promise<{ readonly status: number; readonly body: unknown }> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();

    /** Stops the upload. */
    const abort = (): void => {
      request.abort();
    };

    request.open('PUT', `${BASE_PATH}${path}`);
    request.setRequestHeader('accept', 'application/json');
    request.setRequestHeader('content-type', 'application/octet-stream');

    if (accessToken !== null) {
      request.setRequestHeader('authorization', `Bearer ${accessToken}`);
    }

    /**
     * Reports the bytes sent.
     *
     * @param event - How far it is.
     */
    request.upload.onprogress = (event) => {
      options.onProgress?.(event.loaded, event.lengthComputable ? event.total : body.size);
    };
    /** Hands back the answer, whatever its status. */
    request.onload = () => {
      options.signal?.removeEventListener('abort', abort);

      let parsed: unknown;

      try {
        parsed = request.responseText === '' ? undefined : JSON.parse(request.responseText);
      } catch {
        parsed = undefined;
      }

      resolve({ status: request.status, body: parsed });
    };
    /** Says the server could not be reached. */
    request.onerror = () => {
      options.signal?.removeEventListener('abort', abort);
      reject(
        new ApiError({
          code: 'NETWORK',
          status: 0,
          message: translate('errors.unreachable', 'The server could not be reached'),
        }),
      );
    };
    /** Says the upload was stopped. */
    request.onabort = () => {
      options.signal?.removeEventListener('abort', abort);
      reject(new DOMException('The upload was stopped', 'AbortError'));
    };

    if (options.signal?.aborted === true) {
      reject(new DOMException('The upload was stopped', 'AbortError'));

      return;
    }

    options.signal?.addEventListener('abort', abort, { once: true });
    request.send(body);
  });
}

/**
 * Uploads a file as the request's body, and validates what comes back.
 *
 * @param path - The path below `/api/v1`.
 * @param body - The file.
 * @param schema - What a successful answer must satisfy.
 * @param options - Progress and cancellation.
 * @returns The parsed answer.
 * @throws {ApiError} When the server refuses, cannot be reached, or the answer has another shape.
 */
export async function apiUpload<TSchema extends z.ZodType>(
  path: string,
  body: Blob,
  schema: TSchema,
  options: UploadOptions = {},
): Promise<z.output<TSchema>> {
  let answer = await sendUpload(path, body, options, session?.readAccessToken() ?? null);

  if (answer.status === 401) {
    const accessToken = await refreshAccessToken();

    if (accessToken === null) {
      throw toApiError(new Response(null, { status: answer.status }), answer.body);
    }

    answer = await sendUpload(path, body, options, accessToken);
  }

  if (answer.status < 200 || answer.status >= 300) {
    throw failureOf(new Response(null, { status: answer.status }), answer.body);
  }

  const parsed = schema.safeParse(answer.body);

  if (!parsed.success) {
    throw new ApiError({
      code: 'VALIDATION',
      status: answer.status,
      message: translate(
        'errors.shape',
        'The answer from {{path}} is not the shape this client expects',
        { path },
      ),
    });
  }

  return parsed.data;
}

/**
 * Forgets the session the client was working on behalf of.
 *
 * Exported for the tests, which stand the module up more than once in a process.
 */
export function disconnectSession(): void {
  session = undefined;
  refreshInFlight = undefined;
}
