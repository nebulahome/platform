/**
 * Multi-group picker for assigning identity-provider or directory groups to a Nebula role.
 *
 * Mirrors `routes/library/tag-field.tsx` using `@nebulahome/ui`'s `PickerPanel`, `Chip`, and
 * `IconWell`:
 * - Assigned groups appear as removable mono chips.
 * - Opening the `+ Add group` trigger shows provider-seen groups (`Seen in {provider}` or
 *   `From {provider}`) with member counts.
 * - Groups already mapped to another role appear disabled under `Already mapped`.
 * - Typing an unseen group exposes an inline `trailing` `"Add \"...\""` action supporting Enter.
 */
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoKnownGroup, SsoProviderKind } from '@nebulahome/contracts';
import { AppIcon, cn, GroupLabel, IconWell, PickerPanel, type PickerOption } from '@nebulahome/ui';

import { foldForSearch } from '@/lib/search-text';
import { normalizeGroupName } from '@/routes/settings/sso/sso-helpers';

/** Synthetic option value for the inline "Add ..." trailing row. */
const ADD_ACTION_VALUE = '+add-sso-group';

/** Describes a group already owned by a different role mapping row. */
export type MappedElsewhereEntry = {
  readonly name: string;
  readonly roleName: string;
};

/** Props accepted by {@link SsoGroupPicker}. */
export type SsoGroupPickerProps = {
  /** Role name announced to assistive tech on the picker trigger and listbox. */
  readonly roleName: string;

  /** Display name of the configured provider (e.g. `Casa SSO`). */
  readonly providerLabel: string;

  /** Provider kind (`oidc` shows "Seen in", `ldap` shows "From"). */
  readonly providerKind: SsoProviderKind;

  /** Groups currently assigned to this role. */
  readonly value: readonly string[];

  /** Known provider groups with member counts. */
  readonly knownGroups: readonly SsoKnownGroup[];

  /** Groups currently assigned to other roles (rendered disabled when matching). */
  readonly mappedElsewhere: readonly MappedElsewhereEntry[];

  /** Disables edits when saving or read-only. */
  readonly disabled?: boolean;

  /** Called whenever a group is added or removed on this role. */
  readonly onChange: (next: string[]) => void;
};

/**
 * Renders removable group chips plus the anchored searchable `PickerPanel`.
 *
 * @param props - See {@link SsoGroupPickerProps}.
 * @returns The group chips and picker trigger.
 */
export function SsoGroupPicker(props: SsoGroupPickerProps) {
  const { t } = useTranslation();
  const {
    roleName,
    providerLabel,
    providerKind,
    value,
    knownGroups,
    mappedElsewhere,
    disabled = false,
    onChange,
  } = props;

  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const memberCountByLower = new Map(
    knownGroups.map((group) => [group.name.toLowerCase(), group.memberCount]),
  );
  const assignedHereLower = new Set(value.map((name) => name.toLowerCase()));
  const mappedElsewhereLower = new Set(mappedElsewhere.map((entry) => entry.name.toLowerCase()));

  const trimmed = normalizeGroupName(query);
  const folded = foldForSearch(trimmed);

  const availableOptions: PickerOption[] = knownGroups
    .filter((group) => {
      const lower = group.name.toLowerCase();

      if (mappedElsewhereLower.has(lower)) {
        return false;
      }

      return folded === '' || foldForSearch(group.name).includes(folded);
    })
    .map((group) => ({
      value: group.name,
      label: group.name,
      lead: (
        <IconWell size={28} tone="neutral">
          <AppIcon id="users" size={14} />
        </IconWell>
      ),
      meta: t('settings.sso.memberCount', {
        count: group.memberCount,
        defaultValue_one: '{{count}} person',
        defaultValue_other: '{{count}} people',
      }),
    }));

  const blockedMatches = mappedElsewhere.filter(
    (entry) => folded !== '' && foldForSearch(entry.name).includes(folded),
  );

  const exactExists =
    trimmed !== '' &&
    (knownGroups.some((group) => group.name.toLowerCase() === trimmed.toLowerCase()) ||
      assignedHereLower.has(trimmed.toLowerCase()) ||
      mappedElsewhereLower.has(trimmed.toLowerCase()));

  /**
   * Removes a group chip from this role.
   *
   * @param groupName - Group to remove.
   */
  const removeGroup = (groupName: string): void => {
    onChange(value.filter((item) => item !== groupName));
  };

  /**
   * Adds or toggles a group on this role.
   *
   * @param groupName - Group name to toggle.
   */
  const toggleGroup = (groupName: string): void => {
    const lower = groupName.toLowerCase();

    if (assignedHereLower.has(lower)) {
      onChange(value.filter((item) => item.toLowerCase() !== lower));
    } else {
      onChange([...value, groupName]);
    }
  };

  /** Closes the picker and clears the search input. */
  const close = (): void => {
    setOpen(false);
    setQuery('');
  };

  const sectionHeading =
    providerKind === 'ldap'
      ? t('settings.sso.roles.fromProvider', 'From {{provider}}', { provider: providerLabel })
      : t('settings.sso.roles.seenInProvider', 'Seen in {{provider}}', {
          provider: providerLabel,
        });

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((groupName) => {
        const count = memberCountByLower.get(groupName.toLowerCase());

        return (
          <span
            key={groupName}
            className="inline-flex h-7 items-center gap-1.5 rounded-chip border border-primary/32 bg-primary-soft pr-1.5 pl-2 font-mono text-caption whitespace-nowrap text-foreground"
          >
            <span>{groupName}</span>
            {count === undefined ? null : (
              <span className="text-micro text-foreground-subtle tabular">{count}</span>
            )}
            <button
              type="button"
              disabled={disabled}
              aria-label={t('settings.sso.roles.removeGroup', 'Remove {{group}}', {
                group: groupName,
              })}
              onClick={() => {
                removeGroup(groupName);
              }}
              className="inline-flex size-4.5 items-center justify-center rounded-[5px] text-foreground-muted transition-colors hover:bg-danger/20 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50"
            >
              <AppIcon id="x" size={11} />
            </button>
          </span>
        );
      })}

      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-label={t('settings.sso.roles.addGroupForRole', 'Add group for {{role}}', {
          role: roleName,
        })}
        onClick={() => {
          setOpen(!isOpen);
        }}
        className={cn(
          'inline-flex h-7 items-center gap-1.5 rounded-chip border border-dashed border-border-strong px-2.5 text-caption font-medium text-foreground-muted transition-colors',
          'hover:border-solid hover:border-primary hover:bg-primary-soft hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
          'disabled:cursor-not-allowed disabled:opacity-50',
          isOpen && 'border-solid border-primary bg-primary-soft text-foreground',
        )}
      >
        <AppIcon id="plus" size={13} />
        {t('settings.sso.roles.addGroup', 'Add group')}
      </button>

      <PickerPanel
        anchor={triggerRef}
        isOpen={isOpen}
        onClose={close}
        listId={listId}
        width={300}
        label={t('settings.sso.roles.pickerLabel', 'Groups for {{role}}', { role: roleName })}
        query={query}
        onQueryChange={setQuery}
        searchLabel={t('settings.sso.roles.searchGroups', 'Search groups')}
        searchPlaceholder={t('settings.sso.roles.searchPlaceholder', 'Search groups...')}
        sections={
          availableOptions.length > 0
            ? [
                {
                  id: 'provider-groups',
                  heading: sectionHeading,
                  options: availableOptions,
                },
              ]
            : []
        }
        trailing={
          trimmed !== '' && !exactExists
            ? {
                value: ADD_ACTION_VALUE,
                label: t('settings.sso.roles.addCustom', 'Add "{{name}}"', { name: trimmed }),
                lead: (
                  <IconWell size={28} tone="primary">
                    <AppIcon id="plus" size={14} />
                  </IconWell>
                ),
                isAction: true,
              }
            : undefined
        }
        emptyText={t('settings.sso.roles.noGroupFound', 'No group called "{{name}}".', {
          name: trimmed,
        })}
        empty={
          <p className="text-caption text-foreground-subtle">
            {t(
              'settings.sso.roles.allMapped',
              'All groups from {{provider}} are already mapped. Type a group name to add one.',
              { provider: providerLabel },
            )}
          </p>
        }
        selection={{ mode: 'multiple', values: new Set(value) }}
        onActivate={(option) => {
          if (option.isAction === true) {
            if (trimmed !== '' && !assignedHereLower.has(trimmed.toLowerCase())) {
              onChange([...value, trimmed]);
            }
            close();

            return;
          }

          toggleGroup(option.value);
        }}
        footer={
          blockedMatches.length === 0 ? undefined : (
            <div className="flex flex-col gap-1 px-1 py-0.5">
              <GroupLabel className="px-1.5 pt-1 pb-0.5">
                {t('settings.sso.roles.alreadyMapped', 'Already mapped')}
              </GroupLabel>
              {blockedMatches.map((entry) => (
                <button
                  key={entry.name}
                  type="button"
                  disabled
                  className="flex min-h-8.5 w-full cursor-not-allowed items-center gap-2.5 rounded-chip px-1.5 py-1 text-left text-ui-sm text-foreground-subtle opacity-60"
                >
                  <IconWell size={28} tone="neutral">
                    <AppIcon id="users" size={14} />
                  </IconWell>
                  <span className="grow truncate font-mono">{entry.name}</span>{' '}
                  <span className="shrink-0 text-caption">{entry.roleName}</span>
                </button>
              ))}
            </div>
          )
        }
        onSearchKeyDown={(event) => {
          if (event.key === 'Escape') {
            triggerRef.current?.focus();
          }
        }}
      />
    </div>
  );
}
