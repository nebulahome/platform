/**
 * The choice rule of the block panels, in one place (AT7): one choice from up to four options is a
 * `Segmented` in the block's lane colour, from five or more a `SelectField`; several choices from up
 * to four are `ChoiceChips`, from five or more a `PickerTrigger` opening a `PickerPanel` with no
 * search.
 */
import { useId, useRef, useState, type ReactNode } from 'react';

import {
  AppIcon,
  ChoiceChips,
  FieldShell,
  PickerPanel,
  PickerTrigger,
  Segmented,
  SelectField,
  type UiIconId,
} from '@nebulahome/ui';

/** How many options a row of buttons holds before a menu takes over. */
const ROW_LIMIT = 4;

/** One option. */
export type ChoiceOption = {
  readonly value: string;
  readonly label: string;

  /** Its glyph. */
  readonly icon?: UiIconId;

  /** A drawn mark in place of a glyph: a coloured dot. */
  readonly leading?: ReactNode;

  /** A line under it, in a menu. */
  readonly note?: string;

  /** The heading it sits under, in a menu. */
  readonly group?: string;
};

/** What one choice needs. */
export type OneOfProps = {
  readonly label: string;
  readonly isLabelHidden?: boolean;
  readonly options: readonly ChoiceOption[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: ReactNode;
  readonly disabled?: boolean;

  /** A menu whatever the count: a long list known to grow (a device's modes). */
  readonly isMenu?: boolean;
};

/**
 * The leading mark of an option in a menu.
 *
 * @param option - The option.
 * @returns Its glyph or mark.
 */
function leadingOf(option: ChoiceOption): ReactNode {
  return (
    option.leading ??
    (option.icon === undefined ? undefined : <AppIcon id={option.icon} size={16} />)
  );
}

/**
 * One choice of several.
 *
 * @param props - See {@link OneOfProps}.
 * @returns The control.
 */
export function OneOf(props: OneOfProps) {
  const { label, isLabelHidden = false, options, value, onChange, hint, disabled = false } = props;

  if (options.length > ROW_LIMIT || props.isMenu === true) {
    return (
      <SelectField
        label={label}
        isLabelHidden={isLabelHidden}
        tone="lane"
        // The face shows the chosen option's line too, as the board's dropdowns do.
        hasNote={options.some((option) => option.note !== undefined)}
        options={options.map((option) => ({
          value: option.value,
          label: option.label,
          ...(leadingOf(option) === undefined ? {} : { leading: leadingOf(option) }),
          ...(option.note === undefined ? {} : { note: option.note }),
          ...(option.group === undefined ? {} : { group: option.group }),
        }))}
        value={value}
        onChange={onChange}
        hint={hint}
        disabled={disabled}
      />
    );
  }

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint}>
      {() => (
        <Segmented
          label={label}
          isFilled
          size="compact"
          tone="lane"
          options={options.map((option) => ({
            value: option.value,
            label: option.label,
            ...(option.icon === undefined ? {} : { icon: option.icon }),
          }))}
          value={value}
          onChange={onChange}
          disabled={disabled}
        />
      )}
    </FieldShell>
  );
}

/** What several choices need. */
export type ManyOfProps = {
  readonly label: string;
  readonly options: readonly ChoiceOption[];
  readonly value: readonly string[];
  readonly onChange: (value: string[]) => void;
  readonly hint?: ReactNode;

  /** The face of the menu: what is chosen, in a few words. */
  readonly summary: (chosen: readonly ChoiceOption[]) => string;
};

/**
 * Several choices of a list.
 *
 * @param props - See {@link ManyOfProps}.
 * @returns The control.
 */
export function ManyOf(props: ManyOfProps) {
  const { label, options, value, onChange, hint, summary } = props;
  const listId = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const [isOpen, setOpen] = useState(false);

  if (options.length <= ROW_LIMIT) {
    return (
      <FieldShell label={label} hint={hint}>
        {() => (
          <ChoiceChips
            label={label}
            options={options.map((option) => ({
              value: option.value,
              label: option.label,
              ...(leadingOf(option) === undefined ? {} : { leading: leadingOf(option) }),
            }))}
            value={value}
            onChange={onChange}
          />
        )}
      </FieldShell>
    );
  }

  const chosen = options.filter((option) => value.includes(option.value));

  return (
    <FieldShell label={label} hint={hint}>
      {(ids) => (
        <div ref={anchor}>
          <PickerTrigger
            look="field"
            id={ids.id}
            listId={listId}
            isOpen={isOpen}
            onToggle={() => {
              setOpen(!isOpen);
            }}
            label={label}
            describedBy={ids.describedBy}
            value={summary(chosen)}
          />
          <PickerPanel
            anchor={anchor}
            isOpen={isOpen}
            onClose={() => {
              setOpen(false);
            }}
            listId={listId}
            label={label}
            hasSearch={false}
            sections={[
              {
                id: 'options',
                options: options.map((option) => ({
                  value: option.value,
                  label: option.label,
                  lead: leadingOf(option) ?? null,
                  note: option.note,
                })),
              },
            ]}
            selection={{ mode: 'multiple', values: new Set(value) }}
            onActivate={(option) => {
              onChange(
                value.includes(option.value)
                  ? value.filter((each) => each !== option.value)
                  : // Kept in the list's own order, not the order they were picked in.
                    options.flatMap((each) =>
                      each.value === option.value || value.includes(each.value) ? [each.value] : [],
                    ),
              );
            }}
          />
        </div>
      )}
    </FieldShell>
  );
}
