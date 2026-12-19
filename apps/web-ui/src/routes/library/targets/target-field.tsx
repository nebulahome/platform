/**
 * A form field that holds any {@link Target} (one entity, several entities, a room, a floor, the
 * house, or a tag) and opens {@link TargetPicker} to change it.
 *
 * When `pick` allows only explicit entities and the registry has no entities (or cannot be read),
 * the field falls back to a text field so rules can still be drafted before devices are adopted.
 */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  MAX_TARGET_ENTITIES,
  type EntityView,
  type Target,
  type TargetChoice,
} from '@nebulahome/contracts';
import {
  AppIcon,
  cn,
  controlFace,
  FieldShell,
  IconButton,
  PickerTrigger,
  TextField,
} from '@nebulahome/ui';

import { partialEntityId } from '@/library/automation-draft';
import { isEntityOnlyPick, type PickKind } from '@/routes/library/targets/pick';
import { buildTargetFace } from '@/routes/library/targets/target-face';
import { TargetPicker } from '@/routes/library/targets/target-picker';
import {
  useEntityOnlyDirectory,
  useTargetDirectory,
  type TargetDirectory,
} from '@/routes/library/targets/use-target-directory';

/** What a target field needs. */
export type TargetFieldProps = {
  /** What this target is for. */
  readonly label: string;

  /** Whether the label is only announced to screen readers. */
  readonly isLabelHidden?: boolean;

  /** Which kinds of target may be chosen. */
  readonly pick: readonly PickKind[];

  /** Current target value, or null when empty. */
  readonly value: Target | null;

  /** Called when the user confirms a choice, clears the field, or types in fallback mode. */
  readonly onChange: (choice: TargetChoice | null, members: readonly EntityView[]) => void;

  /** Optional predicate narrowing which entities may be chosen or counted. */
  readonly accept?: ((entity: EntityView) => boolean) | undefined;

  /** Field height: `medium` (38 px, default) or `compact` (30 px) for dense rows. */
  readonly size?: 'compact' | 'medium';

  /** Allows clearing the value through a clear icon button. */
  readonly isOptional?: boolean;

  /** Placeholder text with a radio-tower glyph when empty (for example `"Any event entity"`). */
  readonly emptyLabel?: string | undefined;

  /** Custom title for the picker dialog. */
  readonly pickerTitle?: string | undefined;

  /** Custom confirm button label for the picker dialog. */
  readonly confirmLabel?: ((count: number) => string) | undefined;

  /** Maximum number of explicit entities allowed when picking multiple entities. */
  readonly maxEntities?: number;

  /** Helper text shown beneath the field. */
  readonly hint?: string | undefined;

  /** Validation message shown beneath the field. */
  readonly error?: string | undefined;

  /** Whether the field is disabled. */
  readonly disabled?: boolean;
};

/** Internal renderer receiving an already-loaded directory. */
type TargetFieldViewProps = TargetFieldProps & {
  readonly directory: TargetDirectory;
};

/**
 * Renders the field with the provided directory.
 *
 * @param props - See {@link TargetFieldViewProps}.
 * @returns The rendered field and picker dialog.
 */
function TargetFieldView(props: TargetFieldViewProps) {
  const { t } = useTranslation();
  const {
    label,
    isLabelHidden = false,
    pick,
    value,
    onChange,
    accept,
    size = 'medium',
    isOptional = false,
    emptyLabel,
    pickerTitle,
    confirmLabel,
    maxEntities = MAX_TARGET_ENTITIES,
    hint,
    error,
    disabled = false,
    directory,
  } = props;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isPicking, setPicking] = useState(false);
  const [origin, setOrigin] = useState<HTMLElement | null>(null);

  if (isEntityOnlyPick(pick) && !directory.isPending && directory.entities.length === 0) {
    return (
      <TextField
        label={label}
        isLabelHidden={isLabelHidden}
        value={value?.kind === 'entity' ? value.entityId : ''}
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
          const typed = event.target.value;
          onChange(typed === '' ? null : { kind: 'entity', entityId: partialEntityId(typed) }, []);
        }}
      />
    );
  }

  const face = buildTargetFace({
    value,
    pick,
    directory,
    accept,
    emptyLabel,
    size,
    t,
  });
  const hasClear = isOptional && value !== null;

  /** Opens the picker anchored to the trigger button. */
  const openPicker = (): void => {
    setOrigin(triggerRef.current);
    setPicking(true);
  };

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint} error={error}>
      {(ids) => {
        const isInvalid = ids.isInvalid || face.isInvalid;

        return (
          <div
            className={cn(
              'relative',
              hasClear &&
                size === 'medium' &&
                '[&>button:first-child]:pr-9 [&>button:first-child>svg:last-child]:hidden',
            )}
          >
            {size === 'compact' ? (
              <button
                ref={triggerRef}
                id={ids.id}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={isPicking}
                aria-describedby={ids.describedBy}
                disabled={disabled}
                title={face.title}
                onClick={openPicker}
                className={cn(
                  controlFace({ size: 'compact', isInvalid }),
                  'press flex w-full items-center gap-2 text-left',
                  hasClear && 'pr-9',
                )}
              >
                <span
                  key={face.valueKey}
                  className="flex min-w-0 grow animate-picker-swap items-center gap-2"
                >
                  {face.lead}
                  <span
                    className={cn(
                      face.isValueKept ? 'shrink-0' : 'truncate',
                      face.isPlaceholder ? 'font-normal text-foreground-muted' : 'font-medium',
                      face.isValueMono && 'font-mono text-mono-ui',
                    )}
                  >
                    {face.value}
                  </span>
                </span>
                {face.trailing === undefined ? null : (
                  <span className="shrink-0 text-ui-sm text-foreground-muted tabular-nums">
                    {face.trailing}
                  </span>
                )}
                {hasClear ? null : (
                  <AppIcon
                    id="chevron-down"
                    size={14}
                    className="shrink-0 text-foreground-subtle"
                  />
                )}
              </button>
            ) : (
              <PickerTrigger
                ref={triggerRef}
                id={ids.id}
                look="field"
                size="medium"
                popup="dialog"
                isOpen={isPicking}
                onToggle={openPicker}
                label={label}
                describedBy={ids.describedBy}
                disabled={disabled}
                title={face.title}
                isInvalid={isInvalid}
                lead={face.lead}
                value={face.value}
                valueKey={face.valueKey}
                isValueKept={face.isValueKept}
                isValueMono={face.isValueMono}
                note={face.note}
                trailing={face.trailing}
                isPlaceholder={face.isPlaceholder}
              />
            )}

            {hasClear ? (
              <IconButton
                size="small"
                label={t('library.entityField.clearLabel', 'Clear {{label}}', { label })}
                disabled={disabled}
                className="absolute top-1/2 right-1 -translate-y-1/2"
                onClick={() => {
                  onChange(null, []);
                }}
              >
                <AppIcon id="x" size={13} />
              </IconButton>
            ) : null}

            <TargetPicker
              isOpen={isPicking}
              onClose={() => {
                setPicking(false);
              }}
              {...(pickerTitle === undefined ? {} : { title: pickerTitle })}
              {...(confirmLabel === undefined ? {} : { confirmLabel })}
              pick={pick}
              value={value}
              accept={accept}
              maxEntities={maxEntities}
              origin={origin}
              onChoose={(choice, members) => {
                setPicking(false);
                onChange(choice, members);
              }}
            />
          </div>
        );
      }}
    </FieldShell>
  );
}

/**
 * Loads tags alongside entities when the field allows or displays tags.
 *
 * @param props - See {@link TargetFieldProps}.
 * @returns The field backed by {@link useTargetDirectory}.
 */
function TargetFieldWithTags(props: TargetFieldProps) {
  const isIconsWanted = props.value !== null && props.size !== 'compact';
  const directory = useTargetDirectory(isIconsWanted || props.value?.kind === 'entity');

  return <TargetFieldView {...props} directory={directory} />;
}

/**
 * Loads entities, devices, and areas without requesting tags.
 *
 * @param props - See {@link TargetFieldProps}.
 * @returns The field backed by {@link useEntityOnlyDirectory}.
 */
function TargetFieldWithoutTags(props: TargetFieldProps) {
  const needsEntityIcon = props.value?.kind === 'entity';
  const needsAreaIcon = props.value?.kind === 'area' && props.size !== 'compact';
  const directory = useEntityOnlyDirectory(needsEntityIcon || needsAreaIcon, needsAreaIcon);

  return <TargetFieldView {...props} directory={directory} />;
}

/**
 * Renders a target field.
 *
 * @param props - See {@link TargetFieldProps}.
 * @returns The field.
 */
export function TargetField(props: TargetFieldProps) {
  const needsTags = props.pick.includes('tag') || props.value?.kind === 'tag';

  return needsTags ? <TargetFieldWithTags {...props} /> : <TargetFieldWithoutTags {...props} />;
}
