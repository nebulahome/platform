/**
 * Settings > People > SSO > Roles (`/settings/people/sso/roles`).
 *
 * Role-centric group mapping table for all eligible roles (dynamically excludes `owner` and
 * `service`, includes all custom roles). Displays `RoleKindTag`, `SsoGroupPicker` chips, hover-
 * quiet priority arrow buttons when two or more roles hold groups, and a `Default role`
 * `SelectField` dynamically excluding `owner`, `service`, and `admin`.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoEligibleRole, SsoRolesView } from '@nebulahome/contracts';
import {
  AppIcon,
  Chip,
  cn,
  FormMessage,
  GroupLabel,
  IconButton,
  IconWell,
  Note,
  SaveBar,
  SelectField,
  toast,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { UnsavedGuard } from '@/lib/use-unsaved-guard';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { RoleChip, RoleKindTag } from '@/routes/settings/role-parts';
import {
  SettingsCard,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from '@/routes/settings/settings-ui';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import { SsoGroupPicker } from '@/routes/settings/sso/sso-group-picker';
import {
  fetchRoles,
  fetchSsoOverview,
  fetchSsoRoles,
  SETTINGS_QUERY_KEYS,
  updateSsoRoles,
} from '@/settings/api';

/** One ordered role row inside the mapping editor. */
type RoleRuleDraft = {
  readonly role: SsoEligibleRole;
  readonly groups: readonly string[];
};

/** Editable draft for role mappings and default role. */
type RolesDraft = {
  readonly defaultRoleId: string;
  readonly rules: readonly RoleRuleDraft[];
};

/**
 * Checks whether a role may be assigned via SSO mapping (`owner` and `service` never allowed).
 *
 * @param role - Role entry from the API.
 * @returns True when eligible as a mapping row.
 */
function isMappableRole(role: SsoEligibleRole): boolean {
  const key = role.key.toLowerCase();

  return key !== 'owner' && key !== 'service';
}

/**
 * Checks whether a role may serve as the SSO default role (never `owner`, `service`, or `admin`).
 *
 * @param role - Role entry from the API.
 * @returns True when eligible as default role.
 */
function isEligibleDefaultRole(role: SsoEligibleRole): boolean {
  const key = role.key.toLowerCase();

  return role.canBeDefault && key !== 'owner' && key !== 'service' && key !== 'admin';
}

/**
 * Builds an ordered list of role mapping rows from the server view.
 *
 * @param view - Loaded server roles view.
 * @returns Initial editable draft ordered by lowest `sortOrder` first.
 */
function draftFromRolesView(view: SsoRolesView): RolesDraft {
  const eligible = view.eligibleRoles.filter(isMappableRole);
  const groupsByRole = new Map<string, string[]>();
  const minOrderByRole = new Map<string, number>();

  for (const mapping of [...view.mappings].sort(
    (left, right) => left.sortOrder - right.sortOrder,
  )) {
    const existing = groupsByRole.get(mapping.roleId) ?? [];

    existing.push(mapping.groupName);
    groupsByRole.set(mapping.roleId, existing);

    if (!minOrderByRole.has(mapping.roleId)) {
      minOrderByRole.set(mapping.roleId, mapping.sortOrder);
    }
  }

  const ordered = [...eligible].sort((left, right) => {
    const leftOrder = minOrderByRole.get(left.id) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = minOrderByRole.get(right.id) ?? Number.MAX_SAFE_INTEGER;

    if (leftOrder !== rightOrder) {
      return leftOrder - rightOrder;
    }

    return left.name.localeCompare(right.name);
  });

  return {
    defaultRoleId: view.defaultRoleId,
    rules: ordered.map((role) => ({
      role,
      groups: groupsByRole.get(role.id) ?? [],
    })),
  };
}

/**
 * Renders the SSO Roles mapping sub-page.
 *
 * @returns The role mapping settings screen.
 */
export function SsoRolesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const [draft, setDraft] = useState<RolesDraft | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const rolesQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.ssoRoles,
    queryFn: signalled(fetchSsoRoles),
  });

  const overviewQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    queryFn: signalled(fetchSsoOverview),
  });

  const directoryRolesQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.roles,
    queryFn: signalled(fetchRoles),
  });

  const roleIconIds = (directoryRolesQuery.data ?? []).map((role) => role.icon);
  const catalogueIcons = useCatalogueIcons(roleIconIds);
  const roleIconById = new Map(
    (directoryRolesQuery.data ?? []).map((role) => [role.id, role.icon]),
  );

  const view = rolesQuery.data;
  const providerLabel =
    overviewQuery.data?.provider?.label ?? t('settings.sso.defaultProvider', 'Identity provider');
  const providerKind = overviewQuery.data?.provider?.kind ?? 'oidc';

  if (rolesQuery.isPending) {
    return (
      <SettingsPage
        path="/settings/people/sso"
        sub={{
          title: t('settings.sso.nav.roles', 'Roles'),
          description: t(
            'settings.sso.roles.pageDesc',
            'Match provider groups to Nebula roles automatically.',
          ),
          icon: 'shield',
        }}
      >
        <p className="py-8 text-center text-ui-sm text-foreground-subtle">
          {t('common.loading', 'Loading…')}
        </p>
      </SettingsPage>
    );
  }

  if (rolesQuery.isError || view === undefined) {
    return (
      <SettingsPage
        path="/settings/people/sso"
        sub={{
          title: t('settings.sso.nav.roles', 'Roles'),
          description: t(
            'settings.sso.roles.pageDesc',
            'Match provider groups to Nebula roles automatically.',
          ),
          icon: 'shield',
        }}
      >
        <Note tone="danger">{toMessage(rolesQuery.error)}</Note>
      </SettingsPage>
    );
  }

  const base = draftFromRolesView(view);
  const current = draft ?? base;
  const isDirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(base);
  const defaultRoleChoices = current.rules.map((rule) => rule.role).filter(isEligibleDefaultRole);
  const rolesWithGroups = current.rules.filter((rule) => rule.groups.length > 0);
  const showOrderControls = rolesWithGroups.length >= 2;
  const firstMapped = rolesWithGroups[0];
  const secondMapped = rolesWithGroups[1];

  /**
   * Moves a role row one slot up or down to change overlap precedence.
   *
   * @param index - Current row index.
   * @param delta - `-1` to raise priority, `1` to lower priority.
   */
  const moveRule = (index: number, delta: -1 | 1): void => {
    const active = draft ?? base;
    const target = index + delta;
    const currentItem = active.rules[index];
    const swapItem = active.rules[target];

    if (currentItem === undefined || swapItem === undefined) {
      return;
    }

    const nextRules = [...active.rules];

    nextRules[index] = swapItem;
    nextRules[target] = currentItem;
    setDraft({ ...active, rules: nextRules });
    setSaveError(null);
  };

  /**
   * Replaces the groups assigned to a single role row.
   *
   * @param roleId - Target role id.
   * @param nextGroups - Updated group names.
   */
  const setRoleGroups = (roleId: string, nextGroups: string[]): void => {
    const active = draft ?? base;

    setDraft({
      ...active,
      rules: active.rules.map((rule) =>
        rule.role.id === roleId ? { ...rule, groups: nextGroups } : rule,
      ),
    });
    setSaveError(null);
  };

  /** Flattens the ordered draft into `PUT /sso/roles` mappings and saves behind re-auth. */
  const handleSave = (): void => {
    setSaveError(null);

    const mappings = current.rules.flatMap((rule, sortOrder) =>
      rule.groups.map((groupName) => ({
        groupName,
        roleId: rule.role.id,
        sortOrder,
      })),
    );

    void confirm
      .run(
        async (confirmPassword) => {
          const updated = await updateSsoRoles({
            defaultRoleId: current.defaultRoleId,
            mappings,
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          });

          queryClient.setQueryData(SETTINGS_QUERY_KEYS.ssoRoles, updated);
          await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso });
          setDraft(null);
          toast.success({
            title: t('settings.sso.roles.saved', 'Role mappings saved'),
          });
        },
        {
          title: t('settings.sso.roles.confirmTitle', 'Save role mappings'),
          description: t(
            'settings.sso.roles.confirmDesc',
            'Enter your owner password to update automatic SSO role assignments.',
          ),
        },
      )
      .catch((failure: unknown) => {
        setSaveError(toMessage(failure));
      });
  };

  return (
    <SettingsPage
      path="/settings/people/sso"
      sub={{
        title: t('settings.sso.nav.roles', 'Roles'),
        description: t('settings.sso.roles.sub', 'Match {{provider}} groups to Nebula roles.', {
          provider: providerLabel,
        }),
        icon: 'shield',
      }}
    >
      <SettingsSection label={t('settings.sso.roles.defaultSection', 'Fallback')}>
        <SettingsRow
          leading={
            <IconWell size={36} tone="primary">
              <AppIcon id="shield" size={17} />
            </IconWell>
          }
          title={t('settings.sso.roles.defaultRoleTitle', 'Default role')}
          note={t(
            'settings.sso.roles.defaultRoleNote',
            'Assigned to anyone whose groups do not match a row below. Admin, Owner, and Service cannot be selected.',
          )}
          control={
            <SelectField
              label={t('settings.sso.roles.defaultRoleTitle', 'Default role')}
              isLabelHidden
              value={current.defaultRoleId}
              onChange={(defaultRoleId) => {
                const active = draft ?? base;

                setDraft({ ...active, defaultRoleId });
                setSaveError(null);
              }}
              options={defaultRoleChoices.map((role) => ({
                value: role.id,
                label: role.name,
              }))}
              className="min-w-44"
            />
          }
        />
      </SettingsSection>

      <SettingsSection
        label={t('settings.sso.roles.assignmentsSection', 'Group assignments')}
        isBare
      >
        <SettingsCard>
          <div className="-mx-4 hidden border-b border-border bg-canvas/25 px-4 py-2.5 sm:grid sm:grid-cols-[260px_minmax(0,1fr)_68px] sm:items-center sm:gap-3.5">
            <GroupLabel>{t('settings.sso.roles.colRole', 'Nebula role')}</GroupLabel>
            <GroupLabel>
              {t('settings.sso.roles.colGroups', '{{provider}} groups', {
                provider: providerLabel,
              })}
            </GroupLabel>
            <GroupLabel className="text-right">
              {showOrderControls ? t('settings.sso.roles.colOverlap', 'Overlap') : ''}
            </GroupLabel>
          </div>

          {current.rules.map((rule, index) => {
            const isDefault = rule.role.id === current.defaultRoleId;
            const iconId = roleIconById.get(rule.role.id) ?? null;
            const roleIcon = iconId === null ? undefined : catalogueIcons.get(iconId);
            const mappedElsewhere = current.rules
              .filter((other) => other.role.id !== rule.role.id)
              .flatMap((other) =>
                other.groups.map((name) => ({ name, roleName: other.role.name })),
              );

            return (
              <div
                key={rule.role.id}
                className="group/row flex flex-wrap items-center gap-3 border-t border-border py-3.5 first:border-t-0 sm:grid sm:grid-cols-[260px_minmax(0,1fr)_68px] sm:items-center sm:gap-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <RoleChip icon={roleIcon} isLit={rule.groups.length > 0} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-1.5 text-ui font-medium text-foreground">
                      <span className="truncate">{rule.role.name}</span>
                      {isDefault ? (
                        <Chip tone="primary" size="small">
                          {t('settings.sso.roles.defaultPill', 'Default')}
                        </Chip>
                      ) : null}
                      <RoleKindTag isBuiltin={rule.role.isBuiltin} />
                    </span>
                  </div>
                </div>

                <div className="min-w-0 grow">
                  <SsoGroupPicker
                    roleName={rule.role.name}
                    providerLabel={providerLabel}
                    providerKind={providerKind}
                    value={rule.groups}
                    knownGroups={view.knownGroups}
                    mappedElsewhere={mappedElsewhere}
                    disabled={confirm.isPending}
                    onChange={(nextGroups) => {
                      setRoleGroups(rule.role.id, nextGroups);
                    }}
                  />
                </div>

                <div className="flex shrink-0 items-center justify-end gap-1">
                  {showOrderControls ? (
                    <div
                      className={cn(
                        'flex items-center gap-1 transition-opacity',
                        'opacity-60 group-hover/row:opacity-100 focus-within:opacity-100',
                      )}
                    >
                      <IconButton
                        size="small"
                        label={t('settings.sso.roles.moveUp', 'Move {{role}} up', {
                          role: rule.role.name,
                        })}
                        disabled={index === 0 || confirm.isPending}
                        onClick={() => {
                          moveRule(index, -1);
                        }}
                      >
                        <AppIcon id="arrow-up" size={14} />
                      </IconButton>
                      <IconButton
                        size="small"
                        label={t('settings.sso.roles.moveDown', 'Move {{role}} down', {
                          role: rule.role.name,
                        })}
                        disabled={index === current.rules.length - 1 || confirm.isPending}
                        onClick={() => {
                          moveRule(index, 1);
                        }}
                      >
                        <AppIcon id="arrow-down" size={14} />
                      </IconButton>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}

          <SettingsNote isBleed icon={<AppIcon id="lock" size={14} />}>
            {firstMapped !== undefined && secondMapped !== undefined
              ? t(
                  'settings.sso.roles.footNoteOverlap',
                  'Higher row wins: someone in both {{firstGroup}} and {{secondGroup}} receives {{firstRole}}. Owner and Service are never assigned by SSO, and Admin cannot be the default.',
                  {
                    firstGroup: firstMapped.groups[0] ?? '',
                    secondGroup: secondMapped.groups[0] ?? '',
                    firstRole: firstMapped.role.name,
                  },
                )
              : t(
                  'settings.sso.roles.footNote',
                  'Higher row wins when a person belongs to multiple mapped groups. Owner and Service are never assigned by SSO, and Admin cannot be the default.',
                )}
          </SettingsNote>
        </SettingsCard>
      </SettingsSection>

      {saveError === null ? null : <FormMessage>{saveError}</FormMessage>}

      {isDirty ? (
        <SaveBar
          count={1}
          isBusy={confirm.isPending}
          onDiscard={() => {
            setDraft(null);
            setSaveError(null);
          }}
          onSave={handleSave}
        />
      ) : null}

      <PasswordConfirmModal {...confirm.modalProps} />
      <UnsavedGuard
        isDirty={isDirty}
        note={t(
          'settings.sso.unsaved.roles',
          'Your changes to roles from groups are not saved yet.',
        )}
      />
    </SettingsPage>
  );
}
