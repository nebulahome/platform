/**
 * What a room's, a floor's or a tag's block stands for: which kind of thing in it, which of them
 * to leave out, and which follow another block instead.
 */
import { useTranslation } from 'react-i18next';

import type { EntityId, SceneMember, SceneTarget, TargetDomain } from '@nebulahome/contracts';
import { CanvasPanelSection, Card, Note, PanelRow } from '@nebulahome/ui';

import { blockIdOf } from '@/lib/block-ids';
import { namesText } from '@/library/scene-apply-toast';
import { domainsTaken, refit } from '@/routes/library/scene-editor/scene-adding';
import { domainOf, entityName, faceOf } from '@/routes/library/scene-editor/scene-face';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { memberById, retarget } from '@/routes/library/scene-editor/scene-ops';
import { ownedBy } from '@/routes/library/scene-editor/scene-rows';
import { useScene, useSceneStore } from '@/routes/library/scene-editor/scene-store';
import { settingsOf } from '@/routes/library/set-entity/setting-choices';
import { domainCounts, DomainField } from '@/routes/library/targets/domain-field';
import { ExcludeField } from '@/routes/library/targets/exclude-field';
import { resolveTargetView } from '@/routes/library/targets/group-entity';

/** What the fields need. */
export type GroupFieldsProps = { readonly id: string; readonly member: SceneMember };

/**
 * Renders the fields.
 *
 * @param props - See {@link GroupFieldsProps}.
 * @returns The box, and what follows another block.
 */
export function GroupFields(props: GroupFieldsProps) {
  const { id, member } = props;
  const { target } = member;
  const { t } = useTranslation();
  const store = useSceneStore();
  const house = useSceneHouse();
  const draft = useScene((state) => state.draft);

  if (target.kind === 'entity') {
    return null;
  }

  const domain = domainOf(target, house);
  const { allMembers, domainMembers, activeMembers } = resolveTargetView(
    target,
    (each) => (each.kind === 'entities' ? [] : house.entitiesOf(each)),
    (entity) => settingsOf(entity).length > 0,
  );
  const taken = domainsTaken(draft.members, target, id);
  const hasDomains = domainCounts(allMembers).some(
    (each) => each.domain !== domain && !taken.has(each.domain),
  );

  // Those another block is closer to: its own first, then a smaller group.
  const owned = ownedBy(draft.members, house.house);
  const ownerOf = new Map(
    [...owned].flatMap(([owner, entityIds]) => entityIds.map((each) => [each, owner] as const)),
  );
  const elsewhere = activeMembers.filter((entity) => ownerOf.get(entity.entityId) !== id);
  const own = elsewhere.filter(
    (entity) => memberById(draft, ownerOf.get(entity.entityId) ?? '')?.target.kind === 'entity',
  );
  const smaller = draft.members.flatMap((other) => {
    const count = elsewhere.filter(
      (entity) =>
        ownerOf.get(entity.entityId) === blockIdOf(other) && other.target.kind !== 'entity',
    ).length;

    return count === 0 ? [] : [{ name: faceOf(other.target, house).name, count }];
  });
  const notes = [
    ...(own.length === 0
      ? []
      : [
          t('sceneEditor.group.own', {
            count: own.length,
            names: namesText(own.map((entity) => entityName(entity, house))),
            defaultValue_one: '{{names}} follows its own block.',
            defaultValue_other: '{{names}} follow their own blocks.',
          }),
        ]),
    ...smaller.map(({ name, count }) =>
      t('sceneEditor.group.smaller', {
        count,
        name,
        defaultValue_one: '{{count}} follows {{name}}, which sets fewer.',
        defaultValue_other: '{{count}} follow {{name}}, which sets fewer.',
      }),
    ),
  ];

  /**
   * Makes the block stand for something else in the same place.
   *
   * @param next - What.
   * @param isRefitted - Whether its settings are to fit another kind of thing.
   */
  const change = (next: SceneTarget, isRefitted: boolean): void => {
    store
      .getState()
      .edit((current) =>
        isRefitted ? retarget(current, id, next, refit(next, house)) : retarget(current, id, next),
      );
  };

  return (
    <CanvasPanelSection
      look="plain"
      note={
        notes.length === 0
          ? undefined
          : notes.map((note) => (
              <span key={note} className="block">
                {note}
              </span>
            ))
      }
    >
      <Card radius="inner" padding="none">
        {hasDomains ? (
          <PanelRow
            size="panel"
            title={t('automationPanels.domain.title', 'Domain')}
            control={
              <div className="w-46">
                <DomainField
                  isLabelHidden
                  isMenu
                  members={allMembers}
                  value={domain}
                  taken={taken}
                  onChange={(next) => {
                    change({ ...target, domain: next as TargetDomain, exclude: [] }, true);
                  }}
                />
              </div>
            }
          />
        ) : null}
        <PanelRow size="panel" title={t('automationPanels.exclude.title', 'Exclude')}>
          <ExcludeField
            isLabelHidden
            members={domainMembers}
            value={target.exclude}
            domain={domain}
            areas={house.areas}
            devices={house.devices}
            stateOf={(entityId) => {
              const entity = house.entityOf(entityId);

              return entity === undefined ? undefined : house.stateOf(entity);
            }}
            onChange={(exclude) => {
              change({ ...target, exclude: exclude as EntityId[] }, false);
            }}
          />
        </PanelRow>
      </Card>
      {(owned.get(id)?.length ?? 0) > 0 ? null : (
        <Note tone="warning" size="compact">
          {t(
            'sceneEditor.group.nothing',
            'Nothing is left to set here: every entity is excluded or follows another block.',
          )}
        </Note>
      )}
    </CanvasPanelSection>
  );
}
