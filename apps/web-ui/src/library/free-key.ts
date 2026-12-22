/**
 * Creates something under a key nobody has: the one asked for, or the first of `key_2`, `key_3`…
 * the API does not answer with a conflict. A copy, an import, a first save: the person never
 * chooses the key, so a clash is resolved rather than reported.
 */
import { ApiError } from '@/lib/api-error';

/** How many keys are tried before the clash is reported after all. */
const MAX_TRIES = 50;

/**
 * Creates it, stepping its key past every one taken.
 *
 * @param body - What to create.
 * @param create - Sends one create.
 * @returns What was created.
 * @throws {ApiError} When the API refuses it for any reason but a taken key, or every key tried
 * is taken.
 */
export async function withFreeKey<TBody extends { readonly key: string }, TView>(
  body: TBody,
  create: (body: TBody) => Promise<TView>,
): Promise<TView> {
  for (let attempt = 1; ; attempt += 1) {
    const key = attempt === 1 ? body.key : `${body.key}_${String(attempt)}`;

    try {
      // eslint-disable-next-line no-await-in-loop -- the next key is tried only once this one is refused
      return await create({ ...body, key });
    } catch (error: unknown) {
      if (!(error instanceof ApiError) || error.status !== 409 || attempt >= MAX_TRIES) {
        throw error;
      }
    }
  }
}
