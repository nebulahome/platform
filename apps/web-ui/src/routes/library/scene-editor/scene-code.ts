/**
 * A scene as code (`editor/code/`): what it sets and what a partial failure does, as JSON. Its
 * name, its icon and its area are Details' and are not in it. A block that still stands for the
 * same thing keeps its id, so only what the text changed shows as changed.
 */
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { onFailureSchema, sceneMembersSchema } from '@nebulahome/contracts';

import { carryMemberIds, type SceneDraft } from '@/library/scene-draft';
import { serialize, type CodeText } from '@/routes/library/editor/code/code-text';
import {
  useCodeSwitch,
  type CodeReading,
  type CodeSwitch,
} from '@/routes/library/editor/code/use-code-switch';
import { useSceneStore } from '@/routes/library/scene-editor/scene-store';

/** What the code holds. */
const sceneCodeSchema = z.strictObject({
  onFailure: onFailureSchema,
  members: sceneMembersSchema,
});

/** What edited text says: what to put in the scene, or what is wrong with it. */
export type SceneCodeCheck =
  | { readonly ok: true; readonly scene: z.output<typeof sceneCodeSchema> }
  | { readonly ok: false; readonly message: string };

/**
 * A scene as the Code view shows it.
 *
 * @param draft - The scene.
 * @returns The text, and each block's lines.
 */
export function sceneToCode(draft: Pick<SceneDraft, 'onFailure' | 'members'>): CodeText {
  const { onFailure, members } = draft;

  return serialize({ onFailure, members }, new Set<object>(members));
}

/**
 * Reads edited text back.
 *
 * @param text - The text.
 * @returns What it holds, or the first problem in it.
 */
export function readSceneCode(text: string): SceneCodeCheck {
  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }

  const parsed = sceneCodeSchema.safeParse(raw);

  if (parsed.success) {
    return { ok: true, scene: parsed.data };
  }

  const [issue] = parsed.error.issues;
  const path = issue?.path.join('.') ?? '';

  return {
    ok: false,
    message: [path, issue?.message ?? ''].filter((part) => part !== '').join(': '),
  };
}

/**
 * Switches the scene editor between the grid and the code.
 *
 * @returns See {@link CodeSwitch}.
 */
export function useSceneCode(): CodeSwitch {
  const store = useSceneStore();
  const { t } = useTranslation();
  const read = useCallback(
    (text: string): CodeReading => {
      const check = readSceneCode(text);

      return check.ok
        ? {
            ok: true,

            /** Puts it in the scene. */
            apply: () => {
              store.getState().edit(
                (draft) => ({
                  ...draft,
                  onFailure: check.scene.onFailure,
                  members: carryMemberIds(draft.members, check.scene.members),
                }),
                { select: null },
              );
            },
          }
        : check;
    },
    [store],
  );

  return useCodeSwitch(read, t('sceneEditor.code.appliedNote', 'The grid now follows the code.'));
}
