/**
 * Picks and displays the effective domain of a group target.
 *
 * Options are restricted to domains present among the accepted members, sorted by member count
 * descending and then by the binding {@link DOMAIN_ORDER}. When only one domain is present, the
 * field renders nothing because the rule selects that domain automatically.
 */
import { useTranslation } from 'react-i18next';

import type { EntityView } from '@nebulahome/contracts';

import { OneOf, type ChoiceOption } from '@/routes/library/automation-tree/panel/fields/one-of';
import { DOMAIN_ORDER, domainIcon, domainLabel } from '@/routes/library/targets/target-words';

/**
 * Binding tie-break index for a domain, placing unknown domains after all known ones.
 *
 * @param domain - Effective domain string.
 * @returns Tie-break position in {@link DOMAIN_ORDER}.
 */
function orderOf(domain: string): number {
  const index = DOMAIN_ORDER.indexOf(domain as (typeof DOMAIN_ORDER)[number]);

  return index === -1 ? DOMAIN_ORDER.length : index;
}

/**
 * Counts accepted members per effective domain and returns them ordered by count (desc), then
 * {@link DOMAIN_ORDER}, then alphabetically for unknown domains.
 *
 * @param members - Accepted member entities, before domain and exclude filtering.
 * @returns Ordered domain/count pairs.
 */
export function domainCounts(
  members: readonly EntityView[],
): readonly { readonly domain: string; readonly count: number }[] {
  const counts = new Map<string, number>();

  for (const member of members) {
    counts.set(member.domain, (counts.get(member.domain) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([domain, count]) => ({ domain, count }))
    .toSorted(
      (left, right) =>
        right.count - left.count ||
        orderOf(left.domain) - orderOf(right.domain) ||
        left.domain.localeCompare(right.domain),
    );
}

/**
 * Picks the domain to store for a group target: keeps `previousDomain` when it is still present
 * among the accepted members, otherwise picks the domain with the most members (ties by
 * {@link DOMAIN_ORDER}).
 *
 * @param members - Accepted member entities, before domain and exclude filtering.
 * @param previousDomain - Previously stored domain, if any.
 * @returns The selected domain, or `previousDomain` when there are no members.
 */
export function pickDefaultDomain(
  members: readonly EntityView[],
  previousDomain?: string,
): string | undefined {
  const ranked = domainCounts(members);

  if (ranked.length === 0) {
    return previousDomain;
  }

  if (previousDomain !== undefined && ranked.some((entry) => entry.domain === previousDomain)) {
    return previousDomain;
  }

  return ranked[0]?.domain;
}

/**
 * Builds {@link ChoiceOption} entries for the domains present among `members`.
 *
 * @param members - Accepted member entities, before domain and exclude filtering.
 * @returns Ordered options with icons and member counts.
 */
export function domainOptions(members: readonly EntityView[]): ChoiceOption[] {
  return domainCounts(members).map(({ domain, count }) => ({
    value: domain,
    label: domainLabel(domain),
    icon: domainIcon(domain),
    meta: String(count),
  }));
}

/** Props for {@link DomainField}. */
export type DomainFieldProps = {
  /** Accepted member entities, before domain and exclude filtering. */
  readonly members: readonly EntityView[];

  /** Currently selected domain. */
  readonly value: string | undefined;

  /** Called when the user selects a different domain. */
  readonly onChange: (domain: string) => void;

  /** Hides the visual label when rendered inside a titled panel section. */
  readonly isLabelHidden?: boolean;

  /** Domains something else already stands for, which are not offered. */
  readonly taken?: ReadonlySet<string>;

  /** A menu whatever the count, for a row with little room. */
  readonly isMenu?: boolean;
};

/**
 * Renders the Domain selector for a group target, hiding itself when at most one domain exists.
 *
 * @param props - See {@link DomainFieldProps}.
 * @returns The selector, or null when only one (or zero) domain is present.
 */
export function DomainField(props: DomainFieldProps) {
  const { t } = useTranslation();
  const { members, value, onChange, isLabelHidden = false, taken, isMenu = false } = props;
  const options = domainOptions(members).filter((option) => taken?.has(option.value) !== true);

  if (options.length <= 1) {
    return null;
  }

  return (
    <OneOf
      label={t('automationPanels.domain.title', 'Domain')}
      isLabelHidden={isLabelHidden}
      options={options}
      value={value ?? options[0]?.value ?? ''}
      onChange={onChange}
      isMenu={isMenu}
    />
  );
}
