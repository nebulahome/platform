/**
 * The settings of an activity card: what it follows, chosen through {@link TargetField} (any
 * single entity, up to 32 entities, an area, a floor, the house, or a tag) with {@link ExcludeField}
 * over every member when following a dynamic group.
 */
import { useTranslation } from 'react-i18next';

import {
  membersOf,
  withChoice,
  type CapabilityState,
  type DashboardActivityCard,
} from '@nebulahome/contracts';

import { capabilityStateOf } from '@/library/entity-control';
import type { TypeSettingsProps } from '@/routes/dashboard/settings/type-settings';
import { ExcludeField } from '@/routes/library/targets/exclude-field';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';

/**
 * Renders the settings.
 *
 * @param props - See {@link TypeSettingsProps}.
 * @returns The fields.
 */
export function ActivitySettings(props: TypeSettingsProps<DashboardActivityCard>) {
  const { t } = useTranslation();

  const { card, data, onChange } = props;
  const { target } = card;
  const baseMembers =
    target.kind === 'area' || target.kind === 'tag'
      ? membersOf({ ...target, exclude: [] }, data.house).flatMap((entityId) => {
          const entity = data.entityById.get(entityId);

          return entity === undefined ? [] : [entity];
        })
      : [];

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

  return (
    <>
      <TargetField
        label={t('automationPanels.target.title', 'Target')}
        pick={PICK.anything}
        maxEntities={32}
        value={target}
        onChange={(choice) => {
          if (choice === null) {
            return;
          }

          const next = withChoice(target, choice, undefined);
          onChange((current) =>
            current.type === 'activity' ? { ...current, target: next } : current,
          );
        }}
      />

      {target.kind === 'area' || target.kind === 'tag' ? (
        <ExcludeField
          members={baseMembers}
          value={target.exclude}
          areas={data.areas}
          devices={data.devices}
          stateOf={stateOf}
          onChange={(exclude) => {
            onChange((current) =>
              current.type === 'activity' &&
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
