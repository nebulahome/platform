/**
 * A field that holds one entity, chosen from the house by floor, room and device.
 *
 * It looks like the other fields it sits among, and shows what it holds the way the boards do:
 * the entity's tile, its name and its address; the room is in its title. Pressing it opens the {@link EntityPicker}. A field
 * that may be left empty says so and offers to clear itself.
 *
 * A new installation has no entities at all - nothing has been adopted yet - and a picker with
 * nothing in it is a control that cannot be used; so when the registry is empty, or cannot be
 * read, the field becomes a text field, and somebody can still write the rule they are planning
 * for the light they are about to plug in. The two are the same field to whoever is filling it
 * in, which is why the switch lives here rather than at every call site.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { EntityView } from '@nebulahome/contracts';
import { AppIcon, cn, controlFace, FieldShell, IconButton, TextField } from '@nebulahome/ui';

import { capabilityStateOf } from '@/library/entity-control';
import { entityKindOf } from '@/library/entity-kind';
import { readingOf } from '@/library/entity-reading';
import { isActiveState } from '@/library/history-series';
import { EntityPicker } from '@/routes/library/entity-picker/entity-picker';
import { useEntityDirectory } from '@/routes/library/entity-picker/use-entity-directory';
import { EntityTile } from '@/routes/library/entity-tile';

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

  /** How tall; compact beside other compact fields. */
  readonly size?: 'compact' | 'medium';

  /** What the picker asks. */
  readonly pickerTitle?: string;

  /** A line under the field. */
  readonly hint?: string | undefined;

  /** What is wrong with the choice, when something is. */
  readonly error?: string | undefined;

  /** Whether it can be changed at all. */
  readonly disabled?: boolean;

  /** Whether the chosen entity's state now shows in a pill at the field's right. */
  readonly showsState?: boolean;

  /** What an optional field reads while empty, with a radio-tower glyph: "Any event entity". */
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
    isLabelHidden = false,
    value,
    onChange,
    accept,
    isOptional = false,
    size = 'compact',
    pickerTitle,
    hint,
    error,
    disabled = false,
    showsState = false,
    emptyLabel,
  } = props;
  const [isPicking, setPicking] = useState(false);
  const directory = useEntityDirectory(value !== '');
  const chosen = directory.entities.find((entity) => entity.entityId === value);

  if (!directory.isPending && directory.entities.length === 0) {
    return (
      <TextField
        label={label}
        isLabelHidden={isLabelHidden}
        value={value}
        size={size}
        placeholder={t('library.entityField.lightHallwayCeiling', 'light.hallway_ceiling')}
        disabled={disabled}
        error={error}
        hint={
          hint ??
          (directory.error === null
            ? t(
                'library.entityField.nothingAdoptedYetSo',
                'Nothing adopted yet, so this is typed rather than chosen.',
              )
            : t(
                'library.entityField.entitiesCouldNotBe',
                'The entities could not be read, so this is typed rather than chosen.',
              ))
        }
        onChange={(event) => {
          onChange(event.target.value, undefined);
        }}
      />
    );
  }

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint} error={error}>
      {(ids) => (
        <div className="relative">
          <button
            id={ids.id}
            type="button"
            aria-haspopup="dialog"
            aria-describedby={ids.describedBy}
            disabled={disabled}
            title={
              chosen === undefined
                ? value === ''
                  ? undefined
                  : value
                : [chosen.name, chosen.areaName, chosen.entityId].filter(Boolean).join(' · ')
            }
            onClick={() => {
              setPicking(true);
            }}
            className={cn(
              controlFace({ size, isInvalid: ids.isInvalid }),
              'press flex items-center gap-2 text-left',
              isOptional && value !== '' ? 'pr-9' : undefined,
            )}
          >
            {chosen === undefined && value === '' && isOptional && emptyLabel !== undefined ? (
              <>
                <AppIcon id="radio-tower" size={15} className="shrink-0 text-foreground-muted" />
                <span className="grow truncate text-foreground-muted">{emptyLabel}</span>
              </>
            ) : chosen === undefined ? (
              <span
                className={cn(
                  'grow truncate',
                  value === '' ? 'text-foreground-disabled' : 'font-mono text-foreground',
                )}
              >
                {value === ''
                  ? t('library.entityField.chooseAnEntity', 'Choose an entity…')
                  : value}
              </span>
            ) : (
              <>
                <EntityTile
                  size="tiny"
                  icon={chosen.icon === null ? undefined : directory.icons.get(chosen.icon)}
                  kind={entityKindOf(chosen)}
                  isActive={isActiveState(capabilityStateOf(chosen, directory.readings[value]))}
                  isAvailable={chosen.isAvailable}
                />
                <span className="min-w-29.5 grow truncate">
                  <span className="text-foreground">{chosen.name}</span>
                  <span className="ml-2 font-mono text-mono-caption text-foreground-subtle">
                    {chosen.entityId}
                  </span>
                </span>
                {showsState ? (
                  <span className="max-w-29.5 shrink truncate rounded-pill bg-surface px-2 py-0.75 font-mono text-[11.5px] text-foreground-muted ring-1 ring-border ring-inset">
                    {readingOf(chosen, directory.readings[value]).text}
                  </span>
                ) : null}
              </>
            )}
            {isOptional && value !== '' ? null : (
              <AppIcon id="chevron-down" size={14} className="shrink-0 text-foreground-subtle" />
            )}
          </button>
          {isOptional && value !== '' ? (
            <IconButton
              size="small"
              label={t('library.entityField.clearLabel', 'Clear {{label}}', { label })}
              disabled={disabled}
              className="absolute top-1/2 right-1 -translate-y-1/2"
              onClick={() => {
                onChange('', undefined);
              }}
            >
              <AppIcon id="x" size={13} />
            </IconButton>
          ) : null}
          <EntityPicker
            isOpen={isPicking}
            {...(pickerTitle === undefined ? {} : { title: pickerTitle })}
            value={value === '' ? [] : [value]}
            accept={accept}
            onClose={() => {
              setPicking(false);
            }}
            onChoose={(entities) => {
              const [entity] = entities;

              setPicking(false);

              if (entity !== undefined) {
                onChange(entity.entityId, entity);
              }
            }}
          />
        </div>
      )}
    </FieldShell>
  );
}
