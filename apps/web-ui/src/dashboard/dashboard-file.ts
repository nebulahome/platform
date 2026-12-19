/**
 * Reading a dashboard file a person chose, before anything is sent.
 *
 * The server checks the file again, but a file that is not JSON, or is JSON of something else, or
 * comes from a newer platform, is better refused here in words the person can act on - and a file
 * that reads is shown before it is imported: its name, how many cards, and how many of them name
 * entities or scenes this house does not have.
 */
import {
  dashboardDocumentSchema,
  missingOf,
  referencesOfTarget,
  type DashboardDocument,
} from '@nebulahome/contracts';

import { allCards } from '@/dashboard/dashboard-layout';
import { translate } from '@/i18n/messages';
import { saveJsonFile } from '@/library/library-file';

/** What reading a file produced. */
export type DashboardFileReading =
  | { readonly ok: true; readonly document: DashboardDocument }
  | { readonly ok: false; readonly problem: string };

/** What a file will bring in, for the preview. */
export type DashboardFileSummary = {
  /** How many cards, the ones inside containers counted. */
  readonly cards: number;

  /** Counts of referenced entities, areas, and tags absent from this house. */
  readonly missing: {
    readonly entities: number;
    readonly areas: number;
    readonly tags: number;
  };

  /** How many cards name a scene this house has no scene for. */
  readonly missingScenes: number;
};

/**
 * Reads the text of a chosen file as a dashboard.
 *
 * @param text - What the file holds.
 * @returns The dashboard, or why it is not one.
 */
export function readDashboardFile(text: string): DashboardFileReading {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      problem: translate(
        'dashboard.dashboardFile.thisFileIsNot',
        'This file is not JSON, so it cannot be a dashboard.',
      ),
    };
  }

  const format =
    typeof parsed === 'object' && parsed !== null && 'format' in parsed ? parsed.format : undefined;

  if (format !== 'nebula-home/dashboard') {
    return {
      ok: false,
      problem: translate(
        'dashboard.dashboardFile.thisFileIsNot2',
        'This file is not a Nebula Home dashboard.',
      ),
    };
  }

  const result = dashboardDocumentSchema.safeParse(parsed);

  if (!result.success) {
    const first = result.error.issues[0];

    return {
      ok: false,
      problem:
        first === undefined
          ? translate(
              'dashboard.dashboardFile.thisDashboardFileDoes',
              'This dashboard file does not read.',
            )
          : translate(
              'dashboard.dashboardFile.thisDashboardFileDoes2',
              'This dashboard file does not read: {{message}}.',
              { message: first.message },
            ),
    };
  }

  return { ok: true, document: result.data };
}

/**
 * Counts what a file brings in, and what of it this house cannot show.
 *
 * @param document - The dashboard in the file.
 * @param hasEntity - Whether this house has an entity at an address.
 * @param hasScene - Whether this house has a scene with an id.
 * @param hasArea - Whether this house has an area with a key.
 * @param hasTag - Whether this house has a tag with a key.
 * @returns The counts.
 */
export function summariseDashboardFile(
  document: DashboardDocument,
  hasEntity: (entityId: string) => boolean,
  hasScene: (sceneId: string) => boolean,
  hasArea: (areaKey: string) => boolean = () => true,
  hasTag: (tagKey: string) => boolean = () => true,
): DashboardFileSummary {
  const cards = allCards(document.layout);
  const missingEntityIds = new Set<string>();
  const missingAreaKeys = new Set<string>();
  const missingTagKeys = new Set<string>();

  /**
   * Collects missing entity, area, and tag references for a single target.
   *
   * @param target - Target carried by the card.
   */
  const checkTarget = (target: Parameters<typeof referencesOfTarget>[0]): void => {
    const found = missingOf(referencesOfTarget(target), {
      entity: hasEntity,
      area: hasArea,
      tag: hasTag,
    });

    for (const id of found.entities) {
      missingEntityIds.add(id);
    }

    for (const key of found.areas) {
      missingAreaKeys.add(key);
    }

    for (const key of found.tags) {
      missingTagKeys.add(key);
    }
  };

  for (const card of cards) {
    switch (card.type) {
      case 'entity':
        if (!hasEntity(card.entityId)) {
          missingEntityIds.add(card.entityId);
        }
        break;
      case 'energy':
        for (const entityId of [
          card.solarPower,
          card.batteryPower,
          card.batteryLevel,
          card.gridPower,
          card.homePower,
        ]) {
          if (entityId !== null && !hasEntity(entityId)) {
            missingEntityIds.add(entityId);
          }
        }
        break;
      case 'together':
      case 'activity':
        checkTarget(card.target);
        break;
      case 'list':
        if (card.target !== null) {
          checkTarget(card.target);
        }
        break;
      case 'compare':
        for (const entityId of card.entityIds) {
          if (!hasEntity(entityId)) {
            missingEntityIds.add(entityId);
          }
        }
        break;
      case 'actions':
        for (const item of card.items) {
          if (item.kind === 'entity' && !hasEntity(item.entityId)) {
            missingEntityIds.add(item.entityId);
          }
        }
        break;
      case 'room':
        if (!hasArea(card.areaKey)) {
          missingAreaKeys.add(card.areaKey);
        }
        break;
      case 'summary':
        if (card.areaKey !== null && !hasArea(card.areaKey)) {
          missingAreaKeys.add(card.areaKey);
        }
        break;
      default:
        break;
    }
  }

  return {
    cards: cards.length,
    missing: {
      entities: missingEntityIds.size,
      areas: missingAreaKeys.size,
      tags: missingTagKeys.size,
    },
    missingScenes: cards.filter((card) => card.type === 'scene' && !hasScene(card.sceneId)).length,
  };
}

/**
 * Hands the person a dashboard file to save.
 *
 * @param file - What the file holds.
 * @param fileName - What it is called.
 */
export function saveDashboardFile(file: DashboardDocument, fileName: string): void {
  saveJsonFile(file, fileName);
}
