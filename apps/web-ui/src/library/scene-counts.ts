/** What a scene amounts to, for a list or a card: how many entities it sets, how many it lacks. */
import type { SceneView } from '@nebulahome/contracts';

/**
 * How many entities a scene sets now, its rooms and tags resolved.
 *
 * @param scene - The scene.
 * @returns The number.
 */
export function sceneEntityCount(scene: Pick<SceneView, 'counts'>): number {
  return scene.counts.reduce((sum, { count }) => sum + count, 0);
}

/**
 * How many of the things a scene names the house does not have; while there is any, it cannot be
 * applied.
 *
 * @param scene - The scene.
 * @returns The number.
 */
export function sceneMissingCount(scene: Pick<SceneView, 'missing'>): number {
  const { entities, areas, tags } = scene.missing;

  return entities.length + areas.length + tags.length;
}
