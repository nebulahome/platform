/**
 * Selects how a multi-entity Set entity block or scene handles a partial failure (`partial` or
 * `rollback`), showing the chosen option's explanation underneath.
 */
import { useTranslation } from 'react-i18next';

import type { OnFailure } from '@nebulahome/contracts';
import { FieldShell, Segmented } from '@nebulahome/ui';

/** Props for {@link OnFailureField}. */
export type OnFailureFieldProps = {
  /** Current partial-failure behaviour. */
  readonly value: OnFailure;

  /** Called when the user switches mode. */
  readonly onChange: (value: OnFailure) => void;

  /** Hides the visual label when rendered inside a titled panel section. */
  readonly isLabelHidden?: boolean;
};

/**
 * Renders the shared "On partial failure" segmented field with its contextual caption.
 *
 * @param props - See {@link OnFailureFieldProps}.
 * @returns The field.
 */
export function OnFailureField(props: OnFailureFieldProps) {
  const { t } = useTranslation();
  const { value, onChange, isLabelHidden = false } = props;
  const label = t('onFailure.title', 'On partial failure');
  const note =
    value === 'rollback'
      ? t(
          'onFailure.rollbackNote',
          'Roll back: when one entity refuses, the others go back to how they were.',
        )
      : t('onFailure.partialNote', 'Leave partial: what could be set stays set.');

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={note}>
      {() => (
        <Segmented
          label={label}
          isFilled
          size="compact"
          options={[
            { value: 'partial', label: t('onFailure.partial', 'Leave partial') },
            { value: 'rollback', label: t('onFailure.rollback', 'Roll back') },
          ]}
          value={value}
          onChange={onChange}
        />
      )}
    </FieldShell>
  );
}
