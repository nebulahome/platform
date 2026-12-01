/**
 * A scene's own page: `/scenes/new` makes one, `/scenes/:sceneId` changes one.
 *
 * The form is the scene editor's (`scene-dialog.tsx`), drawn as a page as the board draws it:
 * its members in the main column, What it is and How it applies beside them, Apply now, Delete,
 * Cancel and Save in the header. Saving and deleting go back to the list; Apply now applies the
 * scene as it is saved, and a toast says how it went.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';

import { DetailPlaceholder } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { applyScene, fetchScenes, LIBRARY_QUERY_KEYS } from '@/library/api';
import { toastSceneApplied, toastSceneFailed } from '@/library/scene-apply-toast';
import { PageScroll } from '@/routes/library/library-page';
import { SceneDialog } from '@/routes/library/scene-dialog';

/**
 * Renders a scene's page.
 *
 * @returns The page.
 */
export function ScenePage() {
  const { t } = useTranslation();

  const { sceneId } = useParams();
  const navigate = useNavigate();
  const isNew = sceneId === undefined;

  const scenes = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.scenes,
    enabled: !isNew,
    queryFn: signalled(fetchScenes),
  });
  const apply = useMutation({
    /**
     * Applies the scene.
     *
     * @param id - The scene.
     * @returns What the server reported.
     */
    mutationFn: async (id: string) => applyScene(id),

    /**
     * Says how it went.
     *
     * @param result - What the server reported.
     * @param id - The scene.
     */
    onSuccess: (result, id) => {
      toastSceneApplied(result, scenes.data?.find((each) => each.id === id)?.name ?? id);
    },

    /**
     * Says why nothing was applied.
     *
     * @param error - What went wrong.
     * @param id - The scene.
     */
    onError: (error, id) => {
      toastSceneFailed(error, scenes.data?.find((each) => each.id === id)?.name ?? id);
    },
  });

  /** Goes back to the list. */
  const back = (): void => {
    void navigate('/scenes');
  };

  const scene = scenes.data?.find((each) => each.id === sceneId);

  if (!isNew && scene === undefined) {
    return (
      <PageScroll>
        <DetailPlaceholder isProblem={!scenes.isPending}>
          {scenes.isPending
            ? t('library.scene.reading', 'Reading…')
            : scenes.error === null
              ? t('library.scene.thereIsNoScene', 'There is no scene with that id.')
              : toMessage(scenes.error)}
        </DetailPlaceholder>
      </PageScroll>
    );
  }

  return (
    <div className="flex min-h-0 grow flex-col">
      <SceneDialog
        key={scene?.id ?? 'new'}
        presentation="page"
        target={scene === undefined ? { mode: 'create' } : { mode: 'edit', scene }}
        onClose={back}
        onSaved={back}
        onDeleted={back}
        onApply={(id) => {
          apply.mutate(id);
        }}
      />
    </div>
  );
}
