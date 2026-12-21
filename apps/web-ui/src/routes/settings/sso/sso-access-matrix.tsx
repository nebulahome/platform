/**
 * Reusable multi-group access policy matrix shared by `SSO > Access` and Wizard Step 4.
 *
 * Each row renders a group name, seen member count, and a toned `Segmented` control with
 * `Blocked` (danger), `Approve` (warning), and `Auto-create` (success). Supports inline group
 * addition so owners can pre-configure policies before a group appears in a login claim.
 */
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoAccessPolicy } from '@nebulahome/contracts';
import { AppIcon, Button, cn, Segmented, TextField } from '@nebulahome/ui';

import { SettingsCard, SettingsNote } from '@/routes/settings/settings-ui';
import { normalizeGroupName } from '@/routes/settings/sso/sso-helpers';

/** One row displayed in {@link SsoAccessMatrix}. */
export type AccessMatrixGroup = {
  readonly groupName: string;
  readonly policy: SsoAccessPolicy;
  readonly memberCount: number;
};

/** Props accepted by {@link SsoAccessMatrix}. */
export type SsoAccessMatrixProps = {
  readonly groups: readonly AccessMatrixGroup[];
  readonly onPolicyChange: (groupName: string, policy: SsoAccessPolicy) => void;
  readonly onAddGroup: (groupName: string) => void;
  readonly isAdding: boolean;
  readonly onAddingChange: (isAdding: boolean) => void;
  readonly footNote: string;
  readonly footTone?: 'warning' | undefined;
};

/**
 * Renders the group access policy matrix card with inline `+ Add group` support.
 *
 * @param props - See {@link SsoAccessMatrixProps}.
 * @returns The matrix card.
 */
export function SsoAccessMatrix(props: SsoAccessMatrixProps) {
  const { t } = useTranslation();
  const { groups, onPolicyChange, onAddGroup, isAdding, onAddingChange, footNote, footTone } =
    props;
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState<string | undefined>(undefined);

  /**
   * Validates and appends a newly typed group name.
   *
   * @param event - Form submit event.
   */
  const handleAddSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const cleaned = normalizeGroupName(newName);

    if (cleaned.length === 0) {
      setAddError(t('settings.sso.access.emptyGroup', 'Enter a group name.'));

      return;
    }

    if (groups.some((group) => group.groupName.toLowerCase() === cleaned.toLowerCase())) {
      setAddError(t('settings.sso.access.duplicateGroup', 'That group is already listed.'));

      return;
    }

    onAddGroup(cleaned);
    setNewName('');
    setAddError(undefined);
    onAddingChange(false);
  };

  /** Closes the inline add row and resets its input. */
  const cancelAdd = (): void => {
    setNewName('');
    setAddError(undefined);
    onAddingChange(false);
  };

  return (
    <SettingsCard>
      {groups.length === 0 && !isAdding ? (
        <div className="py-6 text-center text-ui-sm text-foreground-subtle">
          {t(
            'settings.sso.access.noGroups',
            'No groups configured yet. Add a group name to allow sign-ins.',
          )}
        </div>
      ) : (
        groups.map((group) => (
          <div
            key={group.groupName}
            className={cn(
              'flex flex-wrap items-center justify-between gap-3 border-t border-border py-3.5 first:border-t-0',
              group.policy === 'blocked' && 'opacity-75',
            )}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <span className="inline-flex h-6 w-fit max-w-full items-center gap-1.5 rounded-chip border border-border bg-surface-raised px-2 font-mono text-caption text-foreground">
                <AppIcon id="users" size={12} className="shrink-0 text-foreground-subtle" />
                <span className="truncate">{group.groupName}</span>
              </span>
              <span className="text-caption text-foreground-subtle">
                {t('settings.sso.memberCount', {
                  count: group.memberCount,
                  defaultValue_one: '{{count}} person',
                  defaultValue_other: '{{count}} people',
                })}
              </span>
            </div>

            <Segmented<SsoAccessPolicy>
              size="compact"
              label={t('settings.sso.access.policyFor', 'Access policy for {{group}}', {
                group: group.groupName,
              })}
              value={group.policy}
              onChange={(next) => {
                onPolicyChange(group.groupName, next);
              }}
              options={[
                {
                  value: 'blocked',
                  label: t('settings.sso.access.blocked', 'Blocked'),
                  tone: 'danger',
                },
                {
                  value: 'approve',
                  label: t('settings.sso.access.approve', 'Approve'),
                  tone: 'warning',
                },
                {
                  value: 'auto',
                  label: t('settings.sso.access.autoCreate', 'Auto-create'),
                  tone: 'success',
                },
              ]}
            />
          </div>
        ))
      )}

      {isAdding ? (
        <form
          onSubmit={handleAddSubmit}
          className="-mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-well px-4 py-3.5"
        >
          <div className="min-w-48 grow basis-56">
            <TextField
              label={t('settings.sso.access.newGroupLabel', 'Group name')}
              isLabelHidden
              value={newName}
              onChange={(event) => {
                setNewName(event.target.value);
                setAddError(undefined);
              }}
              placeholder={t('settings.sso.access.newGroupPlaceholder', 'group-name')}
              error={addError}
              className="font-mono"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="bare" size="compact" onClick={cancelAdd}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="compact">
              {t('settings.sso.access.addConfirm', 'Add')}
            </Button>
          </div>
        </form>
      ) : null}

      <SettingsNote
        isBleed
        {...(footTone === undefined ? {} : { tone: footTone })}
        icon={<AppIcon id={footTone === 'warning' ? 'triangle-alert' : 'info'} size={14} />}
      >
        {footNote}
      </SettingsNote>
    </SettingsCard>
  );
}
