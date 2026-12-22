/**
 * Sending a scene to the house from its editor: all of it as it is saved (Apply now), or some
 * blocks as they stand (Try), which is never saved. While it goes on a light runs round the
 * blocks; then each says how it went. What went well fades after a moment, what did not stays
 * until the next edit.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { sceneMemberKey, type SceneEntityOutcome, type SceneMember } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { whyFailed } from '@/lib/error-message';
import { applyScene, LIBRARY_QUERY_KEYS, tryScene } from '@/library/api';
import { namesText, toastSceneApplied, toastSceneFailed } from '@/library/scene-apply-toast';
import { domainOf, entityName, faceOf } from '@/routes/library/scene-editor/scene-face';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { marksOf } from '@/routes/library/scene-editor/scene-marks';
import { useSceneStore, type SceneMark } from '@/routes/library/scene-editor/scene-store';

/** How long the marks of what went well stay. */
const MARK_MS = 6000;

/** What can be sent. */
export type SceneSend = {
  /** Applies the scene as it is saved. */
  readonly apply: (sceneId: string) => void;

  /** Sends some blocks as they stand. */
  readonly tryBlocks: (ids: ReadonlySet<string>) => void;
};

/**
 * Sends the scene, or some of it.
 *
 * @returns See {@link SceneSend}.
 */
export function useSceneSend(): SceneSend {
  const { t } = useTranslation();
  const store = useSceneStore();
  const house = useSceneHouse();
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  /** Puts the light on some blocks. */
  const start = useCallback(
    (members: readonly SceneMember[], what: 'apply' | 'try'): void => {
      const running: SceneMark = {
        tone: 'running',
        label: translate('sceneEditor.mark.running', 'On its way'),
      };

      clearTimeout(timer.current);
      store.getState().setSending(what);
      store.getState().mark(new Map(members.map((member) => [blockIdOf(member), running])));
    },
    [store],
  );

  /** Says on the blocks how it went, and opens a folded row something failed in. */
  const land = useCallback(
    (entities: readonly SceneEntityOutcome[]): void => {
      const state = store.getState();
      const { members } = state.draft;
      const marks = marksOf(entities, members);

      state.setSending(null);
      state.mark(marks);

      for (const member of members) {
        const tone = marks.get(blockIdOf(member))?.tone;

        if (tone === 'danger' || tone === 'warning') {
          state.fold(domainOf(member.target, house), false);
        }
      }

      timer.current = setTimeout(() => {
        store.getState().fade(marks);
      }, MARK_MS);
    },
    [store, house],
  );

  /** Forgets a send that never landed. */
  const fail = useCallback((): void => {
    store.getState().setSending(null);
    store.getState().mark(null);
  }, [store]);

  /** Names an entity in a message. */
  const nameOf = useCallback(
    (entityId: string): string => {
      const entity = house.entityOf(entityId);

      return entity === undefined ? entityId : entityName(entity, house);
    },
    [house],
  );

  const apply = useCallback(
    (sceneId: string): void => {
      const { name, members } = store.getState().draft;

      /** Sends it: the first time, and from Try again. */
      const send = (): void => {
        // One send at a time: the marks and the light on the blocks are of one.
        if (store.getState().sending !== null) {
          return;
        }

        start(members, 'apply');
        applyScene(sceneId)
          .then(async (run) => {
            land(run.entities);
            toastSceneApplied(run, name, { nameOf, onRetry: send });
            // Its last run, and its History.
            await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.scenes });
          })
          .catch((error: unknown) => {
            fail();
            toastSceneFailed(error, name);
          });
      };

      send();
    },
    [store, start, land, fail, nameOf, queryClient],
  );

  const tryBlocks = useCallback(
    (ids: ReadonlySet<string>): void => {
      const { draft, sending } = store.getState();
      const { members } = draft;
      const chosen = members.filter((member) => ids.has(blockIdOf(member)));

      if (chosen.length === 0 || sending !== null) {
        return;
      }

      const who = namesText(chosen.map((member) => faceOf(member.target, house).name));

      start(chosen, 'try');
      tryScene({
        members: [...members],
        only: chosen.map((member) => sceneMemberKey(member.target)),
      })
        .then(({ entities }) => {
          const failed = entities.filter((entity) => entity.result === 'failed');
          const message = t('sceneEditor.try.note', 'Only tried: nothing is saved.');

          land(entities);

          if (entities.length === 0) {
            toast.info({
              title: t('sceneEditor.try.nothing', 'Nothing to send'),
              message: t(
                'sceneEditor.group.nothing',
                'Nothing is left to set here: every entity is excluded or follows another block.',
              ),
            });
          } else if (failed.length === 0) {
            toast.success({
              title: t('sceneEditor.try.answered', {
                count: chosen.length,
                who,
                defaultValue_one: '{{who}} answered',
                defaultValue_other: '{{who}} answered',
              }),
              message,
            });
          } else {
            toast.warning({
              title: t('sceneEditor.try.silent', {
                count: failed.length,
                who: namesText(failed.map((entity) => nameOf(entity.entityId))),
                defaultValue_one: '{{who}} did not answer',
                defaultValue_other: '{{who}} did not answer',
              }),
              message,
            });
          }
        })
        .catch((error: unknown) => {
          fail();
          toast.error({
            title: t('sceneEditor.try.failed', 'Couldn’t try {{who}}', { who }),
            ...whyFailed(error),
          });
        });
    },
    [store, house, start, land, fail, nameOf, t],
  );

  return { apply, tryBlocks };
}
