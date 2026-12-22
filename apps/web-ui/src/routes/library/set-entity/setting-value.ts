/**
 * What one or several entities are told of one setting: the same, different things, or something on
 * only some of them.
 */
import { sceneSettingOf, type CommandStep, type SceneSettingKey } from '@nebulahome/contracts';

import { stableJson } from '@/lib/stable-json';

/** What is said of one setting. */
export type SettingValue = {
  /** The commands sent for it, each once: one when all that set it say the same. */
  readonly steps: readonly CommandStep[];

  /** How many set it, out of how many. */
  readonly count: number;
  readonly total: number;
};

/**
 * What some lists of commands say of one setting.
 *
 * @param lists - What each entity is told.
 * @param key - The setting.
 * @returns See {@link SettingValue}.
 */
export function mergeSteps(
  lists: readonly (readonly CommandStep[])[],
  key: SceneSettingKey,
): SettingValue {
  const all = lists.flatMap((steps) => steps.filter((step) => sceneSettingOf(step)?.key === key));
  const distinct = new Map(all.map((step) => [stableJson(step.params), step]));

  return { steps: [...distinct.values()], count: all.length, total: lists.length };
}
