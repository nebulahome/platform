/**
 * A name with its icon beside it: the two things a row is recognised by, under one label.
 *
 * Two controls of one height side by side - a 44px icon button and the name - so the icon reads
 * as part of the name without hiding inside its box. Pressing the icon opens the catalogue
 * picker as a popover under it; the field owns the picker so that no dialog has to. Every place
 * that names something with an icon (a device, an entity, an area, a scene, a tag, a dashboard, a
 * role) uses this one field.
 *
 * The button draws the icon and nothing else, so it says what it holds to a reader through its
 * text rather than its label: the label is what pressing it does, the text is the icon's name.
 *
 * It can be tinted in a tag colour (a room's, a tag's), and when the icon changes by itself - one
 * that follows the name as it is typed - the new glyph grows into place.
 */
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

import type { IconView, TagColor } from '@nebulahome/contracts';
import {
  AppIcon,
  CatalogueIcon,
  cn,
  controlFace,
  FieldShell,
  TAG_TINT_CLASSES,
  type UiIconId,
} from '@nebulahome/ui';

import { fetchIcons, LIBRARY_QUERY_KEYS } from '@/library/api';
import { IconPicker } from '@/routes/library/icon-picker';

/** The stronger ground of a tinted icon button under the pointer, spelled out for Tailwind. */
const TAG_HOVER_CLASSES: Record<TagColor, string> = {
  red: 'hover:bg-tag-red/22',
  orange: 'hover:bg-tag-orange/22',
  amber: 'hover:bg-tag-amber/22',
  yellow: 'hover:bg-tag-yellow/22',
  lime: 'hover:bg-tag-lime/22',
  green: 'hover:bg-tag-green/22',
  teal: 'hover:bg-tag-teal/22',
  cyan: 'hover:bg-tag-cyan/22',
  blue: 'hover:bg-tag-blue/22',
  indigo: 'hover:bg-tag-indigo/22',
  violet: 'hover:bg-tag-violet/22',
  pink: 'hover:bg-tag-pink/22',
};

/** What the field needs. */
export type NameIconFieldProps = {
  /** What the field is for; `Name` unless said otherwise. */
  readonly label?: string;

  /** The name as it stands. */
  readonly value: string;

  /** Called with the name as typed. */
  readonly onChange: (value: string) => void;

  /** The icon id, or null for none. */
  readonly icon: string | null;

  /** What the button draws while the icon is null: the kind's own, say. A blank square when not given. */
  readonly fallback?: UiIconId;

  /** Called with the icon picked from the catalogue. */
  readonly onIconChange: (icon: IconView) => void;

  /** A line under the control, for what the label cannot say. */
  readonly hint?: ReactNode;

  /** What sits right under the name, before the hint: names to pick from. */
  readonly below?: ReactNode;

  /** What is wrong with the name, when something is. */
  readonly error?: string | undefined;

  /** Whether the name may be blank. */
  readonly required?: boolean;

  /** What the name field shows while it is empty: the name it falls back to. */
  readonly placeholder?: string | undefined;

  /** A tag colour to tint the icon button in (a room's, a tag's) while the picker is shut. */
  readonly tagColor?: TagColor | null | undefined;

  /** The longest name the input takes. */
  readonly maxLength?: number | undefined;

  /** The name input, for a caller that moves focus back to it. */
  readonly inputRef?: Ref<HTMLInputElement> | undefined;

  /** Keys pressed in the name: Enter to submit, say. */
  readonly onKeyDown?: ((event: KeyboardEvent<HTMLInputElement>) => void) | undefined;
};

/** What the icon button needs. */
export type IconPickButtonProps = {
  /** The icon id, or null for none. */
  readonly icon: string | null;

  /** What it draws while the icon is null. A blank square when not given. */
  readonly fallback?: UiIconId | undefined;

  /** Called with the icon picked from the catalogue. */
  readonly onPick: (icon: IconView) => void;

  /** The field's hint and error, for a screen reader. */
  readonly describedBy?: string | undefined;

  /** What pressing it does, to a screen reader; "Change icon" when not said. */
  readonly label?: string | undefined;

  /** The id its field's label points at. */
  readonly id?: string | undefined;

  /** A tag colour to tint it in while the picker is shut. */
  readonly tagColor?: TagColor | null | undefined;
};

/**
 * The 44px icon button and the catalogue picker it opens: the icon half of a name-and-icon
 * field, and the whole of an icon field.
 *
 * @param props - See {@link IconPickButtonProps}.
 * @returns The button, and the picker it opens.
 */
export function IconPickButton(props: IconPickButtonProps) {
  const { t } = useTranslation();

  const { icon, fallback, onPick, describedBy, label, id, tagColor } = props;
  const [picked, setPicked] = useState<IconView | undefined>(undefined);
  const [isPicking, setPicking] = useState(false);

  // An icon that changed without being picked here (it follows a name) grows into place; the first
  // one and a picked one simply show.
  const [shownIcon, setShownIcon] = useState(icon);
  const [isSwapping, setSwapping] = useState(false);

  if (icon !== shownIcon) {
    setShownIcon(icon);
    setSwapping(icon !== picked?.id);
  }
  const button = useRef<HTMLButtonElement>(null);

  const read = useQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.icons, 'one', icon ?? ''],
    /**
     * Reads the icon the row has, to draw it on the button.
     *
     * @param context - What TanStack Query provides, including the cancellation signal.
     * @param context.signal - Cancels the request when the icon changes.
     * @returns The icon, or undefined when the catalogue does not have it.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      (await fetchIcons({ ids: [icon ?? ''] }, signal))[0],
    enabled: icon !== null && picked?.id !== icon,
  });
  const shown = icon === null ? undefined : picked?.id === icon ? picked : read.data;

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        aria-label={label ?? t('library.nameIconField.changeIcon', 'Change icon')}
        aria-haspopup="dialog"
        aria-expanded={isPicking}
        aria-describedby={describedBy}
        onClick={() => {
          setPicking(!isPicking);
        }}
        className={cn(
          'press-scale flex size-11 shrink-0 items-center justify-center rounded-tile border transition-colors duration-150',
          'focus-visible:shadow-focus focus-visible:outline-none',
          isPicking
            ? 'border-primary bg-primary/14 text-primary'
            : tagColor !== null && tagColor !== undefined
              ? cn(TAG_TINT_CLASSES[tagColor], TAG_HOVER_CLASSES[tagColor])
              : 'border-border-strong bg-surface-raised text-foreground hover:border-foreground-subtle/50 hover:bg-surface-high',
        )}
      >
        <span
          key={shown?.id ?? icon ?? ''}
          className={cn('flex', isSwapping && 'animate-icon-swap')}
        >
          {shown === undefined && icon === null && fallback !== undefined ? (
            <AppIcon id={fallback} size={18} />
          ) : shown === undefined ? (
            <span className="size-4.5 rounded-check bg-surface-high" aria-hidden="true" />
          ) : (
            <CatalogueIcon node={shown.node} frame={shown.frame} size={18} />
          )}
        </span>
        <span className="sr-only">
          {shown?.name ?? icon ?? t('library.nameIconField.none', 'None')}
        </span>
      </button>

      <IconPicker
        anchor={button}
        isOpen={isPicking}
        current={icon}
        onClose={() => {
          setPicking(false);
        }}
        onPick={(view) => {
          setPicked(view);
          setPicking(false);
          onPick(view);
        }}
      />
    </>
  );
}

/**
 * Renders the field.
 *
 * @param props - See {@link NameIconFieldProps}.
 * @returns The field, and the picker it opens.
 */
export function NameIconField(props: NameIconFieldProps) {
  const { t } = useTranslation();

  const {
    label = t('library.nameIconField.name', 'Name'),
    value,
    onChange,
    icon,
    fallback,
    onIconChange,
    hint,
    below,
    error,
    required = false,
    placeholder,
    tagColor,
    maxLength,
    inputRef,
    onKeyDown,
  } = props;

  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(ids) => (
        <>
          <div className="flex gap-2">
            <IconPickButton
              icon={icon}
              fallback={fallback}
              onPick={onIconChange}
              describedBy={ids.describedBy}
              tagColor={tagColor}
            />

            <input
              ref={inputRef}
              id={ids.id}
              type="text"
              value={value}
              placeholder={placeholder}
              required={required}
              maxLength={maxLength}
              onKeyDown={onKeyDown}
              aria-invalid={ids.isInvalid}
              aria-describedby={ids.describedBy}
              onChange={(event) => {
                onChange(event.target.value);
              }}
              className={cn(
                controlFace({ size: 'large', isInvalid: ids.isInvalid }),
                'min-w-0 grow',
              )}
            />
          </div>
          {below}
        </>
      )}
    </FieldShell>
  );
}
