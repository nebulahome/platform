/**
 * Selects whether an entity condition on a group must hold for every member or at least one.
 */
import { useTranslation } from 'react-i18next';

import { OneOf } from '@/routes/library/automation-tree/panel/fields/one-of';

/** How a group condition evaluates its members. */
export type TargetMembersMode = 'all' | 'any';

/** Props for {@link WhichOnesField}. */
export type WhichOnesFieldProps = {
  /** Current mode: `all` or `any`. */
  readonly value: TargetMembersMode;

  /** Called when the user switches mode. */
  readonly onChange: (value: TargetMembersMode) => void;

  /** Hides the visual label when rendered inside a titled panel section. */
  readonly isLabelHidden?: boolean;
};

/**
 * Renders the "Which ones" segmented field for a group entity condition.
 *
 * @param props - See {@link WhichOnesFieldProps}.
 * @returns The control.
 */
export function WhichOnesField(props: WhichOnesFieldProps) {
  const { t } = useTranslation();
  const { value, onChange, isLabelHidden = false } = props;

  return (
    <OneOf
      label={t('automationPanels.whichOnes.title', 'Which ones')}
      isLabelHidden={isLabelHidden}
      options={[
        { value: 'all', label: t('automationPanels.whichOnes.all', 'All of them') },
        { value: 'any', label: t('automationPanels.whichOnes.any', 'At least one') },
      ]}
      value={value}
      onChange={(next) => {
        onChange(next as TargetMembersMode);
      }}
    />
  );
}
