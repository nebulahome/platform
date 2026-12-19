/**
 * The settings of an entity list, in the floating panel, above its size.
 *
 * The target is chosen through {@link TargetField} (any entity, up to 12 entities, a room, a
 * floor, the house, or a tag). With an explicit `entities` list, ordered rows stay underneath so
 * entries can be reordered or removed; with a dynamic group (`area` or `tag`), {@link ExcludeField}
 * appears underneath. A new list waits for its target; once it has one, it is no longer left out
 * at Done.
 */
import { useTranslation } from 'react-i18next';

import {
  membersOf,
  withChoice,
  type CapabilityState,
  type DashboardCard,
  type DashboardListCard,
} from '@nebulahome/contracts';

import { capabilityStateOf } from '@/library/entity-control';
import { entityKindOf } from '@/library/entity-kind';
import { ChosenRow, moved } from '@/routes/dashboard/settings/overview-fields';
import type { TypeSettingsProps } from '@/routes/dashboard/settings/type-settings';
import { EntityTile } from '@/routes/library/entity-tile';
import { ExcludeField } from '@/routes/library/targets/exclude-field';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';

/** The most entities an explicit list target holds (`dashboardListCardSchema`). */
const MOST = 12;

/**
 * Renders the settings.
 *
 * @param props - See {@link TypeSettingsProps}.
 * @returns The fields.
 */
export function ListSettings(props: TypeSettingsProps<DashboardListCard>) {
  const { t } = useTranslation();

  const { card, data, isPending, onChange, onSettled } = props;
  const { target } = card;

  /**
   * Stores the next target and settles a newly added pending list card once chosen.
   *
   * @param next - The next target, or null when cleared.
   */
  const setTarget = (next: DashboardListCard['target']): void => {
    onChange((current): DashboardCard =>
      current.type === 'list' ? { ...current, target: next } : current,
    );

    if (isPending && next !== null) {
      onSettled();
    }
  };

  /**
   * Reads an entity's current capability state from the dashboard data.
   *
   * @param entityId - The entity address.
   * @returns Its state, or undefined if unknown.
   */
  const stateOf = (entityId: string): CapabilityState | undefined => {
    const entity = data.entityById.get(entityId);

    return entity === undefined ? undefined : capabilityStateOf(entity, data.readings[entityId]);
  };

  const baseMembers =
    target !== null && (target.kind === 'area' || target.kind === 'tag')
      ? membersOf({ ...target, exclude: [] }, data.house).flatMap((entityId) => {
          const entity = data.entityById.get(entityId);

          return entity === undefined ? [] : [entity];
        })
      : [];

  return (
    <>
      <TargetField
        label={t('automationPanels.target.title', 'Target')}
        pick={PICK.anything}
        maxEntities={MOST}
        isOptional
        value={target}
        onChange={(choice) => {
          setTarget(choice === null ? null : withChoice(target, choice, undefined));
        }}
      />

      {target?.kind === 'entities' ? (
        <ul className="flex flex-col gap-1.5">
          {target.entityIds.map((entityId, index) => {
            const entity = data.entityById.get(entityId);

            return (
              <ChosenRow
                key={entityId}
                glyph={
                  entity === undefined ? null : (
                    <EntityTile
                      icon={undefined}
                      kind={entityKindOf(entity)}
                      isActive={null}
                      size="tiny"
                      isPlain
                    />
                  )
                }
                name={entity?.name ?? entityId}
                note={entity?.areaName}
                onUp={
                  index === 0
                    ? undefined
                    : () => {
                        setTarget({ ...target, entityIds: moved(target.entityIds, index, -1) });
                      }
                }
                onDown={
                  index === target.entityIds.length - 1
                    ? undefined
                    : () => {
                        setTarget({ ...target, entityIds: moved(target.entityIds, index, 1) });
                      }
                }
                onRemove={() => {
                  const rest = target.entityIds.filter((each) => each !== entityId);
                  if (rest.length === 0) {
                    setTarget(null);
                  } else if (rest.length === 1 && rest[0] !== undefined) {
                    setTarget({ kind: 'entity', entityId: rest[0] });
                  } else {
                    setTarget({ ...target, entityIds: rest });
                  }
                }}
              />
            );
          })}
        </ul>
      ) : null}

      {target !== null && (target.kind === 'area' || target.kind === 'tag') ? (
        <ExcludeField
          members={baseMembers}
          value={target.exclude}
          areas={data.areas}
          devices={data.devices}
          stateOf={stateOf}
          onChange={(exclude) => {
            onChange((current) =>
              current.type === 'list' &&
              current.target !== null &&
              (current.target.kind === 'area' || current.target.kind === 'tag')
                ? {
                    ...current,
                    target: {
                      ...current.target,
                      exclude: exclude.flatMap((id) => data.entityById.get(id)?.entityId ?? []),
                    },
                  }
                : current,
            );
          }}
        />
      ) : null}
    </>
  );
}
