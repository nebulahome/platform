/**
 * Reads the plain house snapshot rows needed to resolve target membership.
 *
 * `@nebulahome/db` has no dependency on `@nebulahome/contracts`, so callers convert the returned
 * rows into a `TargetHouse` with `targetHouseFromRows`.
 */
import { sql } from 'drizzle-orm';

import type { Database } from './client.js';

/** Plain entity row for target resolution. */
export type TargetHouseEntityRow = {
  /** Entity address (`light.kitchen`). */
  readonly entityId: string;
  /** Optional display domain override chosen by the owner. */
  readonly shownDomain: string | null;
  /** Alias `behaves_as` type id when the entity is an alias. */
  readonly aliasBehavesAs: string | null;
  /** Whether the entity is enabled. */
  readonly isEnabled: boolean;
  /** Whether the entity is hidden. */
  readonly isHidden: boolean;
  /** Whether the entity is linked to another entity. */
  readonly isLinked: boolean;
  /** Effective area key (the entity's own area, else its device's area). */
  readonly areaKey: string | null;
  /** Merged tag keys from both the entity and its device. */
  readonly tagKeys: readonly string[];
};

/** Plain area row for target resolution. */
export type TargetHouseAreaRow = {
  /** The area key. */
  readonly key: string;
  /** The parent area's key, or null for the house root. */
  readonly parentKey: string | null;
};

/** Plain house snapshot rows returned by {@link readTargetHouseRows}. */
export type TargetHouseRows = {
  /** Every entity row with its effective area key and merged tag keys. */
  readonly entities: readonly TargetHouseEntityRow[];
  /** Every area row with its parent key. */
  readonly areas: readonly TargetHouseAreaRow[];
  /** Every tag key in the house. */
  readonly tagKeys: readonly string[];
};

/**
 * Reads all entities, areas, and tag keys required to build a `TargetHouse`.
 *
 * @param db - Connected database handle.
 * @returns Plain entity, area, and tag rows ready for `targetHouseFromRows`.
 */
export async function readTargetHouseRows(db: Database): Promise<TargetHouseRows> {
  const [entityRows, areaRows, tagRows] = await Promise.all([
    db.execute<TargetHouseEntityRow>(sql`
      SELECT
        e.entity_id AS "entityId",
        e.shown_domain AS "shownDomain",
        (SELECT al.behaves_as FROM registry.aliases al WHERE al.entity_id = e.id) AS "aliasBehavesAs",
        e.is_enabled AS "isEnabled",
        e.is_hidden AS "isHidden",
        (e.linked_to IS NOT NULL) AS "isLinked",
        a.key AS "areaKey",
        ARRAY(
          SELECT t.key
          FROM registry.entity_tags et
          JOIN registry.tags t ON t.id = et.tag_id
          WHERE et.entity_id = e.id
          UNION
          SELECT t.key
          FROM registry.device_tags dt
          JOIN registry.tags t ON t.id = dt.tag_id
          WHERE dt.device_id = e.device_id
          ORDER BY 1
        ) AS "tagKeys"
      FROM registry.entities e
      LEFT JOIN registry.devices d ON d.id = e.device_id
      LEFT JOIN registry.areas a ON a.id = coalesce(e.area_id, d.area_id)
      ORDER BY e.entity_id
    `),
    db.execute<TargetHouseAreaRow>(sql`
      SELECT
        a.key AS "key",
        p.key AS "parentKey"
      FROM registry.areas a
      LEFT JOIN registry.areas p ON p.id = a.parent_id
      ORDER BY a.key
    `),
    db.execute<{ readonly key: string }>(sql`
      SELECT t.key AS "key"
      FROM registry.tags t
      ORDER BY t.key
    `),
  ]);

  return {
    entities: [...entityRows],
    areas: [...areaRows],
    tagKeys: tagRows.map((row) => row.key),
  };
}
