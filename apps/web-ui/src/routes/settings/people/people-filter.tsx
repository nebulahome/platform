/**
 * Filter button and popover sheet for `Settings > People > Users`.
 *
 * Follows the same `FilterSheet` + `StatusFacet` + side-by-side `SelectField` + `Segmented` +
 * `ShowOnly` structure used across Devices, Automations, and Integrations.
 */
import { useTranslation } from 'react-i18next';

import { cn, Facet, Segmented, SelectField, ShowOnly, StatusFacet } from '@nebulahome/ui';

import { defineMessage, text, type Message } from '@/i18n/messages';
import {
  OPEN_PEOPLE_FILTER,
  peopleNarrowingCount,
  PERSON_SOURCES,
  PERSON_STANDINGS,
  type PeopleFilter,
  type PersonSourceFilter,
  type PersonStanding,
} from '@/library/list-filters';
import { facetChoices, FilterSheet, type FacetOption } from '@/routes/library/filter-sheet';

/** Labels for each account standing shown in `StatusFacet` and active filter chips. */
const STANDING_LABELS: Readonly<Record<PersonStanding, Message>> = {
  active: defineMessage('settings.people.active', 'Active'),
  reverify: defineMessage('people.status.reverify', 'Re-verify needed'),
  disabled: defineMessage('people.filter.cantSignIn', 'Can’t sign in'),
};

/** Status dot colours for each account standing. */
const STANDING_DOTS: Readonly<Record<PersonStanding, string>> = {
  active: 'bg-success',
  reverify: 'bg-warning',
  disabled: 'bg-foreground-subtle',
};

/** Labels for each sign-in method choice in the Sign-in dropdown and chips. */
const SOURCE_LABELS: Readonly<Record<Exclude<PersonSourceFilter, ''>, Message>> = {
  sso: defineMessage('people.filter.sourceSsoOnly', 'SSO only'),
  both: defineMessage('people.filter.sourceHybrid', 'SSO + Password'),
  local: defineMessage('people.filter.local', 'Local only'),
};

/** Props accepted by {@link PeopleFilterButton}. */
export type PeopleFilterButtonProps = {
  readonly filter: PeopleFilter;

  /** Available role options (`value` is role key, `label` is localized role name). */
  readonly roles: readonly FacetOption[];

  /** Counts of people in each standing bucket. */
  readonly statusCounts: Readonly<Record<PersonStanding, number>>;

  /** Whether SSO is enabled or at least one user has an SSO identity. */
  readonly hasSso: boolean;

  /** Total number of accounts before filtering. */
  readonly totalCount: number;

  /** Number of accounts currently shown after filtering. */
  readonly shownCount: number;

  /** Called with the updated filter whenever any facet changes. */
  readonly onChange: (filter: PeopleFilter) => void;
};

/**
 * Renders the collapsible `Filter` button and its anchored facet sheet for `Users`.
 *
 * @param props - See {@link PeopleFilterButtonProps}.
 * @returns The filter button and sheet.
 */
export function PeopleFilterButton(props: PeopleFilterButtonProps) {
  const { t } = useTranslation();
  const { filter, roles, statusCounts, hasSso, totalCount, shownCount, onChange } = props;

  const visibleStandings = PERSON_STANDINGS.filter(
    (standing) =>
      standing !== 'reverify' ||
      hasSso ||
      statusCounts.reverify > 0 ||
      filter.statuses.includes('reverify'),
  );
  const showSourceFacet = hasSso || filter.source !== '';

  /**
   * Toggles one standing checkbox in `StatusFacet`.
   *
   * @param standing - Standing bucket to toggle.
   * @param isChecked - Next checked state.
   */
  const toggleStanding = (standing: PersonStanding, isChecked: boolean): void => {
    onChange({
      ...filter,
      statuses: isChecked
        ? PERSON_STANDINGS.filter((each) => each === standing || filter.statuses.includes(each))
        : filter.statuses.filter((each) => each !== standing),
    });
  };

  /**
   * Reads a raw dropdown value back as a typed {@link PersonSourceFilter}.
   *
   * @param value - Value from `SelectField`.
   * @returns Valid source filter or empty string for any.
   */
  const toSource = (value: string): PersonSourceFilter =>
    PERSON_SOURCES.find((each) => each === value) ?? '';

  return (
    <FilterSheet
      label={t('settings.people.narrow', 'Narrow the people')}
      count={peopleNarrowingCount(filter)}
      summary={t('people.filter.shownOfTotal', '{{shown}} of {{total}} shown', {
        shown: shownCount,
        total: totalCount,
      })}
      onClear={() => {
        onChange({ ...OPEN_PEOPLE_FILTER, search: filter.search });
      }}
    >
      <StatusFacet
        choices={visibleStandings.map((standing) => ({
          value: standing,
          label: text(STANDING_LABELS[standing]),
          dot: STANDING_DOTS[standing],
          count: statusCounts[standing],
        }))}
        chosen={filter.statuses}
        onToggle={toggleStanding}
      />

      <div className="grid auto-cols-fr grid-flow-col border-t border-border">
        <Facet
          title={t('settings.people.role', 'Role')}
          className={cn('border-t-0', showSourceFacet && 'pr-1.5')}
        >
          <SelectField
            label={t('settings.people.role', 'Role')}
            isLabelHidden
            size="compact"
            options={facetChoices(
              roles,
              filter.role,
              t('settings.people.anyRole', 'Any role'),
              true,
            )}
            value={filter.role}
            onChange={(role) => {
              onChange({ ...filter, role });
            }}
          />
        </Facet>

        {showSourceFacet ? (
          <Facet title={t('people.detail.signInSection', 'Sign-in')} className="border-t-0 pl-1.5">
            <SelectField
              label={t('people.detail.signInSection', 'Sign-in')}
              isLabelHidden
              size="compact"
              options={[
                { value: '', label: t('people.filter.anySource', 'Any method') },
                { value: 'sso', label: text(SOURCE_LABELS.sso) },
                { value: 'both', label: text(SOURCE_LABELS.both) },
                { value: 'local', label: text(SOURCE_LABELS.local) },
              ]}
              value={filter.source}
              onChange={(value) => {
                onChange({ ...filter, source: toSource(value) });
              }}
            />
          </Facet>
        ) : null}
      </div>

      <Facet title={t('settings.people.twoFactorTitle', 'Two-factor')}>
        <Segmented
          label={t('settings.people.twoFactorTitle', 'Two-factor')}
          size="compact"
          className="self-start"
          options={[
            { value: '', label: t('common.any', 'Any') },
            { value: 'on', label: t('people.detail.enabledPill', 'Enabled') },
            { value: 'off', label: t('common.off', 'Off') },
          ]}
          value={filter.twoFactor}
          onChange={(twoFactor) => {
            onChange({ ...filter, twoFactor });
          }}
        />
      </Facet>

      <Facet title={t('people.filter.showOnly', 'Show only')}>
        <div className="flex flex-col gap-3">
          <ShowOnly
            icon="pause"
            iconClassName="text-warning"
            label={t('people.status.pausedAutomations', 'Paused automations')}
            isOn={filter.hasPausedAutomations}
            onChange={(hasPausedAutomations) => {
              onChange({ ...filter, hasPausedAutomations });
            }}
          />
          <ShowOnly
            icon="clock"
            label={t('people.status.neverSignedIn', 'Never signed in')}
            isOn={filter.neverSignedIn}
            onChange={(neverSignedIn) => {
              onChange({ ...filter, neverSignedIn });
            }}
          />
        </div>
      </Facet>
    </FilterSheet>
  );
}
