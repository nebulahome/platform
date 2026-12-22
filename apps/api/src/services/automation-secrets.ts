/**
 * The Authorization header of an HTTP request action: stored sealed, never served again.
 *
 * On a save, a header named `authorization` (in any case) typed in plain is sealed with the
 * installation's key (`@nebulahome/db` sealed.ts) before the row is written, and `core` opens it to
 * send it. On a read, every sealed value is masked as `{ $sealed: true, ref }`, `ref` being a hash
 * of the cipher text, and a save that sends a masked value back keeps the stored one it names.
 *
 * Only a value the automations already hold can be named that way by an automation, and by an alias
 * only one of its own; and a sealed value a client sends as it is - copied out of a backup, say - is
 * refused: otherwise an HTTP request action could be made to send any secret the installation keeps
 * to any address.
 */
import { createHash, randomBytes } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { isRecord, ValidationError } from '@nebulahome/contracts';
import { isSealed, schema, sealSecret, type Database, type SealedValue } from '@nebulahome/db';

/** Whose sealed values a masked one may name: the automations', or those of one alias (or none). */
export type SecretHolder = 'automations' | { readonly alias: string | null };

/** Hides which plain value a ref is of: a new one each time the service starts. */
const PLAIN_SALT = randomBytes(16).toString('hex');

/**
 * Names a stored value without giving it away.
 *
 * @param sealed - The cipher text.
 * @returns The first 16 hexadecimal digits of its SHA-256.
 */
function refOf(sealed: string): string {
  return createHash('sha256').update(sealed).digest('hex').slice(0, 16);
}

/**
 * Copies a document, replacing what a visitor says to.
 *
 * @param node - The document, or any part of it.
 * @param visit - Returns a part's replacement, or undefined to copy it and go inside.
 * @returns The copy.
 */
function mapJson(node: unknown, visit: (object: Record<string, unknown>) => unknown): unknown {
  if (Array.isArray(node)) {
    return node.map((child) => mapJson(child, visit));
  }

  if (!isRecord(node)) {
    return node;
  }

  return (
    visit(node) ??
    Object.fromEntries(Object.entries(node).map(([key, child]) => [key, mapJson(child, visit)]))
  );
}

/**
 * An Authorization header stored in plain, as an alias had them before they were sealed.
 *
 * @param object - Any object of a document.
 * @returns Its value, or null for anything else.
 */
function plainSecretOf(object: Record<string, unknown>): string | null {
  const { name, value } = object;

  return typeof name === 'string' &&
    name.toLowerCase() === 'authorization' &&
    typeof value === 'string' &&
    value !== ''
    ? value
    : null;
}

/**
 * Masks every secret value of a document, for it to leave the server.
 *
 * @param definition - An automation's document, an alias's parts, or any part of either.
 * @returns A copy in which each reads `{ $sealed: true, ref }`.
 */
export function maskSecrets<T>(definition: T): T {
  return mapJson(definition, (object) => {
    if (isSealed(object)) {
      return { $sealed: true, ref: refOf(object.$sealed) };
    }

    const plain = plainSecretOf(object);

    return plain === null
      ? undefined
      : { ...object, value: { $sealed: true, ref: refOf(PLAIN_SALT + plain) } };
  }) as T;
}

/**
 * The secret values a masked one may name now, by its ref.
 *
 * @param db - The database.
 * @param holder - Whose.
 * @returns Each, by ref: sealed, or in plain where it was stored so.
 */
async function keptSecrets(
  db: Database,
  holder: SecretHolder,
): Promise<Map<string, SealedValue | string>> {
  const kept = new Map<string, SealedValue | string>();

  if (holder !== 'automations' && holder.alias === null) {
    return kept;
  }

  const rows =
    holder === 'automations'
      ? await db
          .select({ document: schema.registry.automations.definition })
          .from(schema.registry.automations)
      : await db
          .select({ document: schema.registry.aliases.parts })
          .from(schema.registry.aliases)
          .where(eq(schema.registry.aliases.id, holder.alias ?? ''));

  for (const row of rows) {
    mapJson(row.document, (object) => {
      const plain = plainSecretOf(object);

      if (isSealed(object)) {
        kept.set(refOf(object.$sealed), object);
      } else if (plain !== null) {
        kept.set(refOf(PLAIN_SALT + plain), plain);
      }

      return undefined;
    });
  }

  return kept;
}

/**
 * Seals what a save sends: a typed Authorization header, and a masked one back to what it names.
 *
 * @param db - The database, to find the values masked ones name.
 * @param definition - An automation's document, an alias's parts, or one block of either.
 * @param key - The installation's key.
 * @param holder - Whose stored values a masked one may name.
 * @returns A copy fit to store, or to hand `core`.
 * @throws {ValidationError} When a sealed value is not one the holder has.
 */
export async function sealSecrets<T>(
  db: Database,
  definition: T,
  key: Buffer,
  holder: SecretHolder = 'automations',
): Promise<T> {
  // Read only when a masked value has to be found, which a document without one never needs.
  const kept = JSON.stringify(definition).includes('"$sealed"')
    ? await keptSecrets(db, holder)
    : new Map<string, SealedValue | string>();

  /**
   * Seals one part of the document.
   *
   * @param node - The part.
   * @returns Its copy, fit to store.
   */
  const seal = (node: unknown): unknown =>
    mapJson(node, (object) => {
      if ('$sealed' in object) {
        const stored = typeof object['ref'] === 'string' ? kept.get(object['ref']) : undefined;

        if (object['$sealed'] !== true || stored === undefined) {
          throw new ValidationError(
            'A secret header is not one this house keeps: type its value again',
          );
        }

        return typeof stored === 'string' ? sealSecret(stored, key) : stored;
      }

      if (object['type'] !== 'http_request' || !Array.isArray(object['headers'])) {
        return undefined;
      }

      // The rest of the block is strings; its headers are where a secret is.
      return {
        ...object,
        headers: object['headers'].map((header: unknown) =>
          isRecord(header) &&
          typeof header['name'] === 'string' &&
          header['name'].toLowerCase() === 'authorization' &&
          typeof header['value'] === 'string' &&
          header['value'] !== ''
            ? { ...header, value: sealSecret(header['value'], key) }
            : seal(header),
        ),
      };
    });

  return seal(definition) as T;
}
