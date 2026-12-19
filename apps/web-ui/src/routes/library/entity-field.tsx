/**
 * A field that holds one entity, built directly on {@link TargetField} with `pick={PICK.entity}`.
 *
 * The chosen entity's current reading is always shown on the right.
 */
import { useTranslation } from 'react-i18next';

import type { EntityView } from '@nebulahome/contracts';

import { partialEntityId } from '@/library/automation-draft';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';

/** What the field needs. */
export type EntityFieldProps = {
  /** What this entity is for. */
  readonly label: string;

  /** Whether the label is read to a screen reader only. */
  readonly isLabelHidden?: boolean;

  /** The address chosen so far; empty for none. */
  readonly value: string;

  /** Called with the new address; empty when the field was cleared. */
  readonly onChange: (value: string, entity: EntityView | undefined) => void;

  /** Which entities may be chosen; every one unless said otherwise. */
  readonly accept?: ((entity: EntityView) => boolean) | undefined;

  /** Whether the field may be left empty, which offers to clear it. */
  readonly isOptional?: boolean;

  /** How tall; `medium` (38 px) by default, `compact` beside other compact fields. */
  readonly size?: 'compact' | 'medium';

  /** What the picker asks. */
  readonly pickerTitle?: string;

  /** A line under the field. */
  readonly hint?: string | undefined;

  /** What is wrong with the choice, when something is. */
  readonly error?: string | undefined;

  /** Whether it can be changed at all. */
  readonly disabled?: boolean;

  /** What an optional field reads while empty, with a radio-tower glyph: `"Any event entity"`. */
  readonly emptyLabel?: string;
};

/**
 * Renders an entity field.
 *
 * @param props - See {@link EntityFieldProps}.
 * @returns The field.
 */
export function EntityField(props: EntityFieldProps) {
  const { t } = useTranslation();
  const {
    label,
    isLabelHidden,
    value,
    onChange,
    accept,
    isOptional,
    size = 'medium',
    pickerTitle,
    hint,
    error,
    disabled,
    emptyLabel,
  } = props;

  return (
    <TargetField
      label={label}
      {...(isLabelHidden === undefined ? {} : { isLabelHidden })}
      pick={PICK.entity}
      value={value === '' ? null : { kind: 'entity', entityId: partialEntityId(value) }}
      onChange={(choice, members) => {
        onChange(choice?.kind === 'entity' ? choice.entityId : '', members[0]);
      }}
      accept={accept}
      {...(isOptional === undefined ? {} : { isOptional })}
      size={size}
      pickerTitle={pickerTitle ?? t('entityPicker.entityPicker.whichOne', 'Which one?')}
      hint={hint}
      error={error}
      {...(disabled === undefined ? {} : { disabled })}
      emptyLabel={emptyLabel}
    />
  );
}
