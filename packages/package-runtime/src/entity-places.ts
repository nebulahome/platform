/**
 * Keys and indexes made from names a device or an owner chose (ROOT PLAN_INTEGRATIONS_V2.md §5.5):
 * an MQTT unique id's tail, a Modbus template's entity id, an IR button's name. Pure, and the same
 * names give the same places at every start.
 */
import type { EntityPlace } from './integration.js';

/** The longest a key is (`entityKeySchema`). */
const KEY_MAXIMUM = 32;

/** The highest index (`entityIndexSchema`). */
const INDEX_MAXIMUM = 999;

/**
 * Any text as an entity key: lower-case letters, digits and underscores, at most 32, beginning
 * with a letter and never ending in `_<digits>`, whose digits are joined to what is before them.
 *
 * @param text - A name, a tail, an id.
 * @returns The key: `Vol +` is `vol`, `Channel 1` is `channel1`, `1` is `e1`.
 */
export function entityKeyOf(text: string): string {
  const slug = text
    .normalize('NFKD')
    // The accents NFKD split off, so `Température` is `temperature`, not `tempe_rature`.
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '_')
    .replaceAll(/^_+|_+$/gu, '');

  if (slug === '') {
    return 'entity';
  }

  const lettered = /^[a-z]/u.test(slug) ? slug : `e_${slug}`;

  // A long one keeps its end: it is what tells a device's entities apart.
  const kept =
    lettered.length <= KEY_MAXIMUM
      ? lettered
      : lettered.slice(-KEY_MAXIMUM).replace(/^[^a-z]+/u, '');
  const key = kept === '' ? `e_${slug.slice(2 - KEY_MAXIMUM).replace(/^_+/u, '')}` : kept;

  return key.replaceAll(/_(?=[\d_]+$)/gu, '');
}

/**
 * Each item with its key and index, from names that may end in a number.
 *
 * A name ending in `_<n>` is its key and index - `rl_1`, `rl_2` are `rl` 1 and 2 - counted from 1:
 * when a key's names count from 0 (`relay_0`), 1 is added to each. A key that is also a name of
 * its own (`power` beside `power_1`), or a number past 999, keeps the digits in the key
 * (`power1`), since a key is never both alone and repeated.
 *
 * @param items - One device's items, in its order.
 * @param nameOf - The name of an item.
 * @returns Each item with its place, in the same order.
 */
export function withPlaces<T>(
  items: readonly T[],
  nameOf: (item: T) => string,
): (readonly [T, EntityPlace])[] {
  const split = items.map((item) => {
    const name = nameOf(item);
    const numbered = /^(.*[A-Za-z0-9])_(\d+)$/u.exec(name);

    return numbered === null
      ? { item, base: name, number: undefined }
      : { item, base: numbered[1] ?? name, number: Number(numbered[2]) };
  });
  const plain = new Set(split.flatMap(({ base, number }) => (number === undefined ? [base] : [])));
  const fromZero = new Set(split.flatMap(({ base, number }) => (number === 0 ? [base] : [])));

  return split.map(({ item, base, number }): readonly [T, EntityPlace] => {
    if (number === undefined) {
      return [item, { key: entityKeyOf(base) }];
    }

    const index = number + (fromZero.has(base) ? 1 : 0);

    return plain.has(base) || index > INDEX_MAXIMUM
      ? [item, { key: entityKeyOf(`${base}${String(number)}`) }]
      : [item, { key: entityKeyOf(base), index }];
  });
}
