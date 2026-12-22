/**
 * A block that names something the house does not have - an entity removed, a room renamed in a
 * file from another house: what happened, and what it stands for instead. It keeps as much of what
 * it set as the new one takes.
 */
import { useTranslation } from 'react-i18next';

import type {
  EntityId,
  EntityView,
  SceneMember,
  SceneTarget,
  TargetChoice,
} from '@nebulahome/contracts';
import { CanvasPanelSection, Note, toast } from '@nebulahome/ui';

import { refit } from '@/routes/library/scene-editor/scene-adding';
import { domainOf } from '@/routes/library/scene-editor/scene-face';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { retarget } from '@/routes/library/scene-editor/scene-ops';
import { useSceneStore } from '@/routes/library/scene-editor/scene-store';
import { settingsOf } from '@/routes/library/set-entity/setting-choices';
import { settingWords } from '@/routes/library/set-entity/setting-words';
import { PICK, type PickKind } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';

/** What the fields need. */
export type MissingFieldsProps = { readonly id: string; readonly member: SceneMember };

/** What may stand in for each kind of missing thing. */
const STAND_INS: Readonly<Record<SceneTarget['kind'], readonly PickKind[]>> = {
  entity: PICK.entity,
  area: PICK.area,
  tag: ['tag'],
};

/**
 * The target a choice makes of a missing one.
 *
 * @param target - The missing one.
 * @param choice - What was chosen.
 * @returns The target; null for a choice of another kind.
 */
function standIn(target: SceneTarget, choice: TargetChoice): SceneTarget | null {
  if (target.kind === 'entity') {
    return choice.kind === 'entity'
      ? { kind: 'entity', entityId: choice.entityId as EntityId }
      : null;
  }

  // The kind of thing it set stays; who to leave out was said of another place.
  if (target.kind === 'area') {
    return choice.kind === 'area' ? { ...target, areaKey: choice.areaKey, exclude: [] } : null;
  }

  return choice.kind === 'tag' ? { ...target, tagKey: choice.tagKey, exclude: [] } : null;
}

/**
 * Renders the fields.
 *
 * @param props - See {@link MissingFieldsProps}.
 * @returns The fields.
 */
export function MissingFields(props: MissingFieldsProps) {
  const { id, member } = props;
  const { target, commands } = member;
  const { t } = useTranslation();
  const store = useSceneStore();
  const house = useSceneHouse();

  /**
   * Whether an entity can stand in: it can be set, and is not in the scene already.
   *
   * @param entity - The entity.
   * @returns True when it can.
   */
  const accept = (entity: EntityView): boolean =>
    settingsOf(entity).length > 0 &&
    !store
      .getState()
      .draft.members.some(
        (each) => each.target.kind === 'entity' && each.target.entityId === entity.entityId,
      );

  return (
    <>
      <CanvasPanelSection look="plain">
        <Note tone="danger" size="compact">
          {t(
            'sceneEditor.missing.note',
            'Not in this house. Until you choose what it stands for, the scene cannot be applied.',
          )}
        </Note>
        <TargetField
          label={t('sceneEditor.missing.standsFor', 'It stands for')}
          pick={STAND_INS[target.kind]}
          value={null}
          {...(target.kind === 'entity' ? { accept } : {})}
          onChange={(choice) => {
            const next = choice === null ? null : standIn(target, choice);

            if (next === null) {
              return;
            }

            const { draft, edit } = store.getState();

            if (retarget(draft, id, next) === draft) {
              toast.info({
                title: t('sceneEditor.missing.taken', 'Already in the scene'),
                message: t('sceneEditor.missing.takenNote', 'Another block already sets it.'),
              });

              return;
            }

            edit((current) => retarget(current, id, next, refit(next, house)));
          }}
        />
      </CanvasPanelSection>
      <CanvasPanelSection
        look="plain"
        title={t('sceneEditor.missing.was', 'What it was going to set')}
        note={t('sceneEditor.missing.wasNote', 'It keeps as much of this as the new one takes.')}
      >
        <p className="px-1 text-ui text-foreground">
          {settingWords(commands, { domain: domainOf(target, house), capabilities: [] })}
        </p>
      </CanvasPanelSection>
    </>
  );
}
