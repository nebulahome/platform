/**
 * The scene's Details: its icon and name, the area it belongs to, and what happens when one of its
 * entities does not answer. Every change is an edit of the scene, one step for Undo per word typed.
 */
import { useTranslation } from 'react-i18next';

import { CanvasPanelSection } from '@nebulahome/ui';

import type { SceneDraft } from '@/library/scene-draft';
import { NameIconField } from '@/routes/library/name-icon-field';
import { RoomPicker } from '@/routes/library/room-picker';
import { useScene } from '@/routes/library/scene-editor/scene-store';
import { OnFailureField } from '@/routes/library/targets/on-failure-field';

/**
 * Renders the fields.
 *
 * @returns Details' body.
 */
export function DetailsFields() {
  const { t } = useTranslation();
  const draft = useScene((state) => state.draft);
  const edit = useScene((state) => state.edit);

  /**
   * Changes the scene's own fields.
   *
   * @param change - What changes.
   * @param field - The field typed in, which joins the steps of one word.
   */
  const set = (change: Partial<SceneDraft>, field?: string): void => {
    edit((current) => ({ ...current, ...change }), field === undefined ? {} : { coalesce: field });
  };

  return (
    <>
      <CanvasPanelSection>
        <NameIconField
          value={draft.name}
          maxLength={120}
          icon={draft.icon}
          fallback="clapperboard"
          placeholder={t('sceneEditor.details.namePlaceholder', 'Movie night')}
          {...(draft.key === ''
            ? {}
            : {
                hint: (
                  <>
                    {t('sceneEditor.details.key', 'Key')}{' '}
                    <span className="font-mono">{draft.key}</span> ·{' '}
                    {t('sceneEditor.details.keyNote', 'it never changes')}
                  </>
                ),
              })}
          onChange={(name) => {
            set({ name }, 'name');
          }}
          onIconChange={(icon) => {
            set({ icon: icon.id });
          }}
        />
        <RoomPicker
          by="key"
          label={t('sceneEditor.details.area', 'Area')}
          none={t('sceneEditor.details.noArea', 'None')}
          canPickHouse
          canPickFloors
          value={draft.areaKey}
          onChange={(areaKey) => {
            set({ areaKey });
          }}
        />
      </CanvasPanelSection>
      <CanvasPanelSection title={t('onFailure.title', 'On partial failure')}>
        <OnFailureField
          isLabelHidden
          value={draft.onFailure}
          onChange={(onFailure) => {
            set({ onFailure });
          }}
        />
      </CanvasPanelSection>
    </>
  );
}
