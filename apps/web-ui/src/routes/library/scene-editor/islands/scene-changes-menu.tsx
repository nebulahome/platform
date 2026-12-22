/**
 * The list of what changed in a scene, opened from the subtitle (`ChangesMenu`). A block changed or
 * added is shown on the grid, which makes it glow; one removed is listed struck through; a field of
 * Details opens Details.
 */
import { useTranslation } from 'react-i18next';

import type { MenuItem } from '@nebulahome/ui';

import { ChangesMenu } from '@/routes/library/editor/islands/changes-menu';
import { useSceneActions } from '@/routes/library/scene-editor/scene-actions';
import {
  useSceneChanges,
  type SceneChange,
  type SceneField,
} from '@/routes/library/scene-editor/scene-changes';
import { domainOf, faceOf } from '@/routes/library/scene-editor/scene-face';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { useScene } from '@/routes/library/scene-editor/scene-store';
import { domainIcon } from '@/routes/library/targets/target-words';

/**
 * Renders the list.
 *
 * @returns The button that opens it.
 */
export function SceneChangesMenu() {
  const { t } = useTranslation();
  const house = useSceneHouse();
  const changes = useSceneChanges();
  const { show } = useSceneActions();
  const openOverlay = useScene((state) => state.openOverlay);

  const fieldWords: Record<SceneField, string> = {
    name: t('automationTree.changes.name', 'Name'),
    icon: t('automationTree.changes.icon', 'Icon'),
    areaKey: t('sceneEditor.details.area', 'Area'),
    onFailure: t('onFailure.title', 'On partial failure'),
  };
  const kindWords = {
    changed: t('automationTree.changes.changed', 'changed'),
    added: t('automationTree.changes.added', 'added'),
    removed: t('automationTree.changes.removed', 'removed'),
  } as const;

  /**
   * One change as a row of the list.
   *
   * @param change - The change.
   * @returns The row.
   */
  const rowOf = (change: SceneChange): MenuItem => {
    if (change.kind === 'details') {
      return {
        id: `details-${change.field}`,
        label: fieldWords[change.field],
        description: t('automationTree.changes.detailsChanged', 'Details · changed'),
        icon: 'sliders-horizontal',
        tone: 'warning',

        /** Opens Details, where the field is. */
        onSelect: () => {
          openOverlay('details');
        },
      };
    }

    const { target } = change.member;
    const face = faceOf(target, house);

    return {
      id: change.id,
      label: face.name,
      description: `${face.kicker} · ${kindWords[change.kind]}`,
      icon: domainIcon(domainOf(target, house)),
      tone: 'warning',
      isStruck: change.kind === 'removed',

      /** Shows the block on the grid. */
      onSelect: () => {
        show(change.id);
      },
    };
  };

  return <ChangesMenu count={changes.count} items={changes.items.map(rowOf)} />;
}
