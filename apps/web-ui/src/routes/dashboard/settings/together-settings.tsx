/**
 * The settings of a together card, in the floating panel, above its size.
 *
 * Members are chosen through {@link TargetField} (multiple entities, a room, a floor, the house,
 * or a tag) narrowed to the card's domain, with {@link ExcludeField} for dynamic groups. Sample
 * cards keep their target picker disabled because they have no hub.
 */
import { useTranslation } from 'react-i18next';

import {
  membersOf,
  withChoice,
  type CapabilityState,
  type DashboardTogetherCard,
  type TogetherDomain,
  type TogetherTarget,
} from '@nebulahome/contracts';

import { kindIcon, kindName } from '@/dashboard/card-options';
import { capabilityStateOf } from '@/library/entity-control';
import { useCardSample } from '@/routes/dashboard/cards/card-sample';
import { MemberMarks, membersCount } from '@/routes/dashboard/cards/together-parts';
import type { TypeSettingsProps } from '@/routes/dashboard/settings/type-settings';
import { NameIconField } from '@/routes/library/name-icon-field';
import { ExcludeField } from '@/routes/library/targets/exclude-field';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';

/** The colour a member's mark is lit in, by kind. */
const LIT: Readonly<Record<TogetherDomain, string>> = {
  light: 'text-lamp',
  switch: 'text-primary',
  cover: 'text-cyan',
  lock: 'text-success',
  climate: 'text-heat',
};

/**
 * Whether a member is on, open, locked or working: its mark is lit.
 *
 * @param domain - Its kind.
 * @param state - Its state.
 * @returns True when it is.
 */
function isLitIn(domain: TogetherDomain, state: CapabilityState): boolean {
  switch (domain) {
    case 'light':
    case 'switch':
      return state.on_off?.isOn ?? (state.level?.level ?? 0) > 0;
    case 'cover':
      return (state.cover?.position ?? 0) > 0;
    case 'lock':
      return state.lock?.lockState === 'locked';
    case 'climate':
      return state.thermostat !== undefined && state.thermostat.mode !== 'off';
  }
}

/**
 * Renders the settings.
 *
 * @param props - See {@link TypeSettingsProps}.
 * @returns The fields.
 */
export function TogetherSettings(props: TypeSettingsProps<DashboardTogetherCard>) {
  const { t } = useTranslation();

  const { card, data, onChange } = props;
  const { target } = card;
  const domain = target.domain;
  const sample = useCardSample();
  const groupName =
    target.kind === 'area'
      ? (data.areas.find((area) => area.key === target.areaKey)?.name ?? null)
      : target.kind === 'tag'
        ? (data.tags.find((tag) => tag.key === target.tagKey)?.name ?? null)
        : null;

  const baseMembers =
    target.kind === 'area' || target.kind === 'tag'
      ? membersOf({ ...target, exclude: [] }, data.house).flatMap((entityId) => {
          const entity = data.entityById.get(entityId);

          return entity === undefined ? [] : [entity];
        })
      : [];
  const found = membersOf(target, data.house).flatMap((entityId) => {
    const entity = data.entityById.get(entityId);

    return entity === undefined ? [] : [entity];
  });
  const marks = found
    .map((entity) => ({
      id: entity.entityId,
      icon: kindIcon(`together-${domain}`),
      isOn: isLitIn(domain, capabilityStateOf(entity, data.readings[entity.entityId])),
    }))
    .sort((a, b) => Number(b.isOn) - Number(a.isOn));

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
        pick={PICK.groups}
        value={target}
        accept={(entity) => entity.domain === domain}
        disabled={sample !== null}
        onChange={(choice) => {
          if (choice === null || choice.kind === 'entity') {
            return;
          }

          const next = withChoice(target, choice, domain) as TogetherTarget;
          onChange((current) =>
            current.type === 'together' ? { ...current, target: next } : current,
          );
        }}
      />

      {target.kind === 'area' || target.kind === 'tag' ? (
        <ExcludeField
          members={baseMembers}
          value={target.exclude}
          domain={domain}
          areas={data.areas}
          devices={data.devices}
          stateOf={stateOf}
          onChange={(exclude) => {
            onChange((current) =>
              current.type === 'together' &&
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

      <div className="flex min-w-0 items-center justify-between gap-2.5 border-t border-border pt-3.5">
        <MemberMarks marks={marks} lit={LIT[domain]} />
        <span className="shrink-0 text-caption text-foreground-muted tabular-nums">
          {t('dashboard.togetherSettings.matchNow', {
            count: found.length,
            members: membersCount(domain, found.length),
            defaultValue_one: '{{members}} matches now',
            defaultValue_other: '{{members}} match now',
          })}
        </span>
      </div>

      <NameIconField
        label={t('dashboard.cardSettings.nameAndIcon', 'Name and icon')}
        value={card.title ?? ''}
        placeholder={groupName ?? kindName(`together-${domain}`)}
        fallback={kindIcon(`together-${domain}`)}
        onChange={(name) => {
          onChange((current) =>
            current.type === 'together'
              ? { ...current, title: name.trim() === '' ? null : name }
              : current,
          );
        }}
        icon={card.icon}
        onIconChange={(view) => {
          onChange((current) =>
            current.type === 'together' ? { ...current, icon: view.id } : current,
          );
        }}
      />
    </>
  );
}
