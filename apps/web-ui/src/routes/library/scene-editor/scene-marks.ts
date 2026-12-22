/**
 * How each block of a scene fared, from how its entities did: a room of three lights of which one
 * did not answer is one block with "1 of 3 did not answer".
 */
import { sceneMemberKey, type SceneEntityOutcome, type SceneMember } from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import type { SceneMark } from '@/routes/library/scene-editor/scene-store';

/**
 * How one block fared.
 *
 * @param entities - Its entities' outcomes.
 * @returns The mark; null when it had none.
 */
export function markOf(entities: readonly SceneEntityOutcome[]): SceneMark | null {
  const failed = entities.filter((entity) => entity.result === 'failed');
  const sent = entities.filter((entity) => entity.result !== 'skipped');

  if (entities.length === 0) {
    return null;
  }

  if (failed.length > 0) {
    return failed.length === sent.length
      ? {
          tone: 'danger',
          label:
            failed.length === 1
              ? (failed[0]?.error ?? translate('sceneEditor.mark.silent', 'It did not answer'))
              : translate('sceneEditor.mark.allSilent', 'None of them answered'),
        }
      : {
          tone: 'warning',
          label: translate('sceneEditor.mark.someSilent', '{{failed}} of {{all}} did not answer', {
            failed: failed.length,
            all: sent.length,
          }),
        };
  }

  if (sent.length === 0) {
    return {
      tone: 'neutral',
      label: translate('sceneEditor.mark.skipped', 'It takes nothing of what this sets'),
    };
  }

  return sent.some((entity) => entity.result === 'rolled_back')
    ? { tone: 'neutral', label: translate('sceneEditor.mark.putBack', 'Put back as it was') }
    : { tone: 'success', label: translate('sceneEditor.mark.done', 'Done') };
}

/**
 * How every block of a scene fared.
 *
 * @param entities - The entities' outcomes.
 * @param members - The scene's members.
 * @returns The marks, by block; a block that was not sent has none.
 */
export function marksOf(
  entities: readonly SceneEntityOutcome[],
  members: readonly SceneMember[],
): ReadonlyMap<string, SceneMark> {
  return new Map(
    members.flatMap((member) => {
      const key = sceneMemberKey(member.target);
      const mark = markOf(entities.filter((entity) => entity.member === key));

      return mark === null ? [] : [[blockIdOf(member), mark] as const];
    }),
  );
}
