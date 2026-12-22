/**
 * The props of the design system's components an extension may draw with, and the object the
 * interface lends to implement them ({@link ComponentsHost}).
 *
 * Written out rather than taken from the design system, so the contract is what is here and not
 * whatever the interface's components happen to accept: a parity test checks that each of these
 * is accepted by the interface's own component.
 */
import type {
  ButtonHTMLAttributes,
  ComponentType,
  InputHTMLAttributes,
  ReactElement,
  ReactNode,
  SVGProps,
} from 'react';

import type { DeviceFieldFilter, EntityFieldFilter } from '../card.js';
import type { EntityId } from '../entities.js';
import type { EntityView } from '../hooks/types.js';

/** What a button does: the one thing a screen is for, anything else, or a destructive action. */
export type ButtonVariant = 'primary' | 'ghost' | 'danger';

/** A button's size. */
export type ButtonSize = 'compact' | 'medium' | 'large';

/** A button: a native button's attributes, a variant and a size. */
export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;

  /** Draws a spinner and refuses presses while true. */
  readonly isBusy?: boolean;

  readonly children: ReactNode;
};

/** A button with an icon and no text, named by `label`. */
export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  readonly variant?: 'bare' | 'danger';
  readonly size?: 'small' | 'medium' | 'large';

  /** What pressing it does, for a screen reader and the tooltip. */
  readonly label: string;

  /** The glyph: an `Icon`. */
  readonly children: ReactNode;
};

/** A catalogue icon, by the ids `icon` fields take. */
export type IconProps = Omit<SVGProps<SVGSVGElement>, 'id' | 'width' | 'height' | 'viewBox'> & {
  readonly id: string;

  /** In pixels; 20 when not said. */
  readonly size?: number;
};

/** What a badge means. */
export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

/** A short state. */
export type BadgeProps = {
  readonly tone?: BadgeTone;
  readonly size?: 'small' | 'medium';
  readonly icon?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
};

/** A titled section. */
export type PanelProps = {
  readonly title: string;

  /** `flat` for a panel inside another. */
  readonly elevation?: 'raised' | 'flat';

  /** What sits in the title's row: a button. */
  readonly action?: ReactNode;

  readonly children: ReactNode;
  readonly className?: string;
};

/** A row of a panel: a title, a note under it, a control opposite. */
export type PanelRowProps = {
  readonly title: ReactNode;
  readonly note?: ReactNode;
  readonly control?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
};

/** A note under a panel. */
export type PanelNoteProps = {
  readonly children: ReactNode;
};

/** A card's two-line heading. */
export type CardHeadingProps = {
  readonly title: string;
  readonly subtitle?: string | null | undefined;

  /** What sits opposite: a switch, a badge. */
  readonly tail?: ReactNode;

  /** Draws the title quieter, for something that cannot be read. */
  readonly isMuted?: boolean;
};

/** A reading as a number and its unit. */
export type FigureProps = {
  /** The number, already written. */
  readonly value: string;

  readonly unit?: string | null | undefined;
  readonly size?: 'large' | 'medium' | 'small';

  /** A colour for the number, when what it measures has one. */
  readonly color?: string | undefined;
};

/** A state at a glance. */
export type StatusDotProps = {
  readonly tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent';

  /** What it means, for the tooltip and a screen reader. */
  readonly title: string;

  /** Pulses while something is being done. */
  readonly isBusy?: boolean;
};

/** How far something has come. */
export type ProgressBarProps = {
  /** 0 to 100; null pulses the whole bar. */
  readonly percent: number | null;

  /** What it is, for a screen reader. */
  readonly label: string;
};

/** Content being read: the Nebula mark, turning in the place the content will take. */
export type LoadingProps = {
  /** Whose place it takes: a page's content, a panel's (a card, a tab, a dialog's body) or a line's. */
  readonly size?: 'page' | 'panel' | 'line';

  /** What is being read, when that is worth knowing; without it only a screen reader is told. */
  readonly label?: string;

  /** The height the content will have, when it is known. */
  readonly className?: string;
};

/** An explanation behind a small `i`. */
export type HintProps = {
  readonly text: string;
  readonly className?: string;
};

/** A labelled text input: an input's attributes, a label, and what it says under it. */
export type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'size'> & {
  readonly label: string;
  readonly isLabelHidden?: boolean;
  readonly size?: 'compact' | 'medium' | 'large';
  readonly error?: string | undefined;
  readonly warning?: string | undefined;
  readonly hint?: ReactNode;
};

/** One choice of a select or a segmented control. */
export type ControlOption<TValue extends string = string> = {
  readonly value: TValue;
  readonly label: string;
};

/** One choice of a select. */
export type SelectOption = ControlOption & {
  /**
   * Drawn before the name, in the list and on the button once chosen: a currency's symbol, a
   * swatch. Decorative: the name still says what the choice is.
   */
  readonly leading?: ReactNode;
};

/** A labelled choice from a list. */
export type SelectFieldProps = {
  readonly label: string;
  readonly isLabelHidden?: boolean;
  readonly options: readonly SelectOption[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly disabled?: boolean;
  readonly size?: 'compact' | 'medium' | 'large';
  readonly error?: string | undefined;
  readonly hint?: ReactNode;
  readonly className?: string;
};

/** On or off. */
export type SwitchProps = {
  readonly label: string;
  readonly isOn: boolean;
  readonly onChange: (isOn: boolean) => void;
  readonly size?: 'small' | 'medium';
  readonly disabled?: boolean;
  readonly isBusy?: boolean;
  readonly className?: string;
};

/** One of a few, side by side. */
export type SegmentedProps<TValue extends string = string> = {
  readonly label: string;
  readonly options: readonly ControlOption<TValue>[];
  readonly value: TValue;
  readonly onChange: (value: TValue) => void;
  readonly size?: 'compact' | 'medium';
  readonly disabled?: boolean;
  readonly className?: string;
};

/** A value in a range. */
export type SliderProps = {
  readonly label: string;
  readonly isLabelHidden?: boolean;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;

  /** The value, written: `40 %`. */
  readonly display: string;

  readonly onChange: (value: number) => void;

  /** Once the knob is let go. */
  readonly onCommit?: ((value: number) => void) | undefined;

  readonly fill?: 'accent' | 'warm';
  readonly disabled?: boolean;
  readonly className?: string;
};

/** A value by steps. */
export type StepperProps = {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;

  /**
   * Writes a value.
   *
   * @param value - The value.
   * @returns It, written.
   */
  readonly format: (value: number) => string;

  readonly onChange: (value: number) => void;
  readonly disabled?: boolean;
  readonly className?: string;
};

/** A colour of the tag palette. */
export type TagColor =
  | 'red'
  | 'orange'
  | 'amber'
  | 'yellow'
  | 'lime'
  | 'green'
  | 'teal'
  | 'cyan'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'pink';

/** A coloured tag. */
export type TagChipProps = {
  readonly color: TagColor;
  readonly children: string;
  readonly size?: 'small' | 'medium';

  /** Shows a remove button that calls this. */
  readonly onRemove?: (() => void) | undefined;

  readonly className?: string;
};

/** A dialog, drawn inside the extension's scope. */
export type ModalProps = {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly description?: ReactNode;
  readonly size?: 'small' | 'medium' | 'large';
  readonly closesOnBackdrop?: boolean;
  readonly children: ReactNode;

  /** Its buttons. */
  readonly footer?: ReactNode;
};

/** One icon of the catalogue, chosen from the interface's icon picker. */
export type IconFieldProps = {
  readonly label: string;
  readonly isLabelHidden?: boolean;

  /** The icon's id, or null for none yet. */
  readonly value: string | null;

  /** Called with the id of the icon picked. */
  readonly onChange: (id: string) => void;

  readonly hint?: ReactNode;
  readonly error?: string | undefined;
};

/** One entity of the house, chosen from the interface's entity picker. */
export type EntityFieldProps = EntityFieldFilter & {
  readonly label: string;
  readonly isLabelHidden?: boolean;

  /** The entity's address, or empty for none yet. */
  readonly value: EntityId;

  /** Called with the address chosen; empty when the field was cleared. */
  readonly onChange: (entityId: EntityId) => void;

  /**
   * Only entities this says yes to are offered, on top of `domains` and `capabilities`: a power
   * sensor in W, say.
   */
  readonly accept?: ((entity: EntityView) => boolean) | undefined;

  /** Whether it may be left empty, which offers to clear it. */
  readonly isOptional?: boolean;

  /** Field height: `'medium'` (38 px, default) or `'compact'` (30 px). */
  readonly size?: 'compact' | 'medium';

  /** What the picker asks: "Which light?". */
  readonly pickerTitle?: string;

  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly disabled?: boolean;
};

/**
 * The interface's entity picker on its own: a dialog that finds entities by floor, room and
 * device, or by typing.
 */
export type EntityPickerProps = EntityFieldFilter & {
  readonly isOpen: boolean;
  readonly onClose: () => void;

  /** What the dialog asks; "Which one?" when not said. */
  readonly title?: string;

  /** The addresses already chosen, drawn as chosen when it opens. */
  readonly value?: readonly EntityId[];

  /** Only entities this says yes to are offered, on top of `domains` and `capabilities`. */
  readonly accept?: ((entity: EntityView) => boolean) | undefined;

  /** Whether several may be chosen at once. */
  readonly isMultiple?: boolean;

  /** Called with the addresses chosen, once the choice is confirmed. */
  readonly onChoose: (entityIds: readonly EntityId[]) => void;
};

/**
 * One device of the house, chosen from the devices that pass its filters: what a card's `device`
 * option is asked with.
 */
export type DeviceFieldProps = DeviceFieldFilter & {
  readonly label: string;
  readonly isLabelHidden?: boolean;

  /** The device's id, or empty for none yet. */
  readonly value: string;

  /** Called with the id chosen; empty when the field was cleared. */
  readonly onChange: (deviceId: string) => void;

  /** Whether it may be left empty, which offers to clear it. */
  readonly isOptional?: boolean;

  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly disabled?: boolean;
};

/** A box ticked on a form that is saved, or confirmed, later. */
export type CheckboxProps = {
  /** What ticking it says. */
  readonly label: ReactNode;

  /** A line under the label: what it costs or means. */
  readonly note?: ReactNode;

  readonly isChecked: boolean;

  /** Whether it stands for a group partly ticked: drawn with a dash. */
  readonly isMixed?: boolean;

  /** On the right: how many ticking it would show. */
  readonly count?: ReactNode;

  readonly onChange: (isChecked: boolean) => void;

  /** `warning`: ticking it accepts something that asks for care. */
  readonly tone?: 'primary' | 'warning';

  readonly disabled?: boolean;
  readonly className?: string;
};

/** One choice of a radio group. */
export type RadioOption<TValue extends string = string> = {
  readonly value: TValue;
  readonly label: ReactNode;

  /** A line under it: what it means. */
  readonly note?: ReactNode;
};

/** One choice of a few, each with a line saying what it means. */
export type RadioGroupProps<TValue extends string = string> = {
  readonly label: string;
  readonly isLabelHidden?: boolean;
  readonly options: readonly RadioOption<TValue>[];
  readonly value: TValue;
  readonly onChange: (value: TValue) => void;
  readonly className?: string;
};

/** A line of words over a control while it is hovered or focused. */
export type TooltipProps = {
  readonly text: string;

  /** Which side it opens towards; over the control when not said, under it without room above. */
  readonly side?: 'top' | 'bottom';

  /**
   * The control it hangs off: one element that takes `aria-describedby`, and has a name of its
   * own - a tooltip adds to a name, it is never the name.
   */
  readonly children: ReactElement<{ 'aria-describedby'?: string | undefined }>;

  /** Extra classes for the bubble. */
  readonly className?: string;
};

/** A run of days, both ends included, as `2026-06-21`: `from` is never after `to`. */
export type DayRange = { readonly from: string; readonly to: string };

/** What one day, or a run of days, is picked with. */
export type DayPick =
  | {
      /** One day; the default. */
      readonly mode?: 'single';

      /** The day picked, `2026-06-21`, or null for none yet. */
      readonly value: string | null;

      /** Called with the day picked, `2026-06-21`. */
      readonly onChange: (day: string) => void;
    }
  | {
      /**
       * A run of days. The first day pressed is where it starts, and stays so: each press after it
       * moves the other end, and pressing it again lets it go. A date field stays open meanwhile.
       */
      readonly mode: 'range';

      /** The run picked, or null for none yet. */
      readonly value: DayRange | null;

      /** Called with the run at every press, or null once its starting day is let go. */
      readonly onChange: (range: DayRange | null) => void;

      /** The most days the run may hold, both ends counted; any when not said. */
      readonly maxDays?: number | undefined;
    };

/** A month of days to pick one day, or a run of days, from. */
export type CalendarProps = DayPick & {
  /** The first day that may be picked. */
  readonly min?: string | undefined;

  /** The last day that may be picked. */
  readonly max?: string | undefined;

  readonly className?: string;
};

/** One day, or a run of days, chosen from a calendar the field opens under it. */
export type DateFieldProps = DayPick & {
  readonly label: string;
  readonly isLabelHidden?: boolean;

  /** The first day that may be picked. */
  readonly min?: string | undefined;

  /** The last day that may be picked. */
  readonly max?: string | undefined;

  readonly size?: 'compact' | 'medium' | 'large';
  readonly disabled?: boolean;
  readonly hint?: ReactNode;
  readonly error?: string | undefined;
};

/**
 * A name with its icon beside it, under one label: the 44 px icon button that opens the
 * interface's icon picker, and the name's input.
 */
export type NameIconFieldProps = {
  /** What the field is for; "Name" when not said. */
  readonly label?: string;

  /** The name as it stands. */
  readonly value: string;

  /** Called with the name as typed. */
  readonly onChange: (value: string) => void;

  /** The icon's id, or null for none yet. */
  readonly icon: string | null;

  /** Called with the id of the icon picked. */
  readonly onIconChange: (id: string) => void;

  readonly hint?: ReactNode;
  readonly error?: string | undefined;

  /** Whether the name may not be left blank. */
  readonly required?: boolean;
};

/** What `cn` joins: classes, conditions, lists of them. */
export type ClassValue =
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | readonly ClassValue[]
  | Readonly<Record<string, unknown>>;

/** What the interface lends to implement `/components`. */
export type ComponentsHost = {
  readonly Button: ComponentType<ButtonProps>;
  readonly IconButton: ComponentType<IconButtonProps>;
  readonly Icon: ComponentType<IconProps>;
  readonly Badge: ComponentType<BadgeProps>;
  readonly Panel: ComponentType<PanelProps>;
  readonly PanelRow: ComponentType<PanelRowProps>;
  readonly PanelNote: ComponentType<PanelNoteProps>;
  readonly CardHeading: ComponentType<CardHeadingProps>;
  readonly Figure: ComponentType<FigureProps>;
  readonly StatusDot: ComponentType<StatusDotProps>;
  readonly ProgressBar: ComponentType<ProgressBarProps>;
  readonly Loading: ComponentType<LoadingProps>;
  readonly Hint: ComponentType<HintProps>;
  readonly TextField: ComponentType<TextFieldProps>;
  readonly SelectField: ComponentType<SelectFieldProps>;
  readonly Switch: ComponentType<SwitchProps>;
  readonly Segmented: ComponentType<SegmentedProps>;
  readonly Slider: ComponentType<SliderProps>;
  readonly Stepper: ComponentType<StepperProps>;
  readonly TagChip: ComponentType<TagChipProps>;
  readonly Modal: ComponentType<ModalProps>;
  readonly IconField: ComponentType<IconFieldProps>;
  readonly EntityField: ComponentType<EntityFieldProps>;
  readonly EntityPicker: ComponentType<EntityPickerProps>;
  readonly DeviceField: ComponentType<DeviceFieldProps>;
  readonly Checkbox: ComponentType<CheckboxProps>;
  readonly RadioGroup: ComponentType<RadioGroupProps>;
  readonly Tooltip: ComponentType<TooltipProps>;
  readonly Calendar: ComponentType<CalendarProps>;
  readonly DateField: ComponentType<DateFieldProps>;
  readonly NameIconField: ComponentType<NameIconFieldProps>;

  readonly cn: (...classes: readonly ClassValue[]) => string;
};
