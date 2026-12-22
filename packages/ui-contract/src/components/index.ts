/**
 * The part of the interface's design system both SDKs' interfaces may draw with, lent at run time
 * like React. A convenience, never a constraint: an extension may draw anything, with any CSS.
 */
import { createElement, type ReactElement } from 'react';

import { hostMember, UI_COMPONENTS_MODULE, UI_CONTRACT_BASE } from '../host.js';

import type {
  BadgeProps,
  ButtonProps,
  CalendarProps,
  CardHeadingProps,
  CheckboxProps,
  ClassValue,
  ComponentsHost,
  DateFieldProps,
  DeviceFieldProps,
  EntityFieldProps,
  EntityPickerProps,
  FigureProps,
  HintProps,
  IconButtonProps,
  IconFieldProps,
  IconProps,
  LoadingProps,
  ModalProps,
  NameIconFieldProps,
  PanelNoteProps,
  PanelProps,
  PanelRowProps,
  ProgressBarProps,
  RadioGroupProps,
  SegmentedProps,
  SelectFieldProps,
  SliderProps,
  StatusDotProps,
  StepperProps,
  SwitchProps,
  TagChipProps,
  TextFieldProps,
  TooltipProps,
} from './types.js';

export type * from './types.js';

/**
 * The interface's implementation of one component.
 *
 * @param name - The component.
 * @param since - The contract version that added it; the first, when not said.
 * @returns The implementation.
 */
function lent<TName extends keyof ComponentsHost>(
  name: TName,
  since: string = UI_CONTRACT_BASE,
): ComponentsHost[TName] {
  return hostMember<ComponentsHost, TName>(UI_COMPONENTS_MODULE, name, since);
}

/**
 * An action.
 *
 * @param props - A native button's attributes, a variant and a size.
 * @returns The button.
 */
export function Button(props: ButtonProps): ReactElement {
  return createElement(lent('Button'), props);
}

/**
 * An action with an icon and no text.
 *
 * @param props - What it does, its glyph, its variant and size.
 * @returns The button.
 */
export function IconButton(props: IconButtonProps): ReactElement {
  return createElement(lent('IconButton'), props);
}

/**
 * A catalogue icon.
 *
 * @param props - Its id and size.
 * @returns The icon.
 */
export function Icon(props: IconProps): ReactElement {
  return createElement(lent('Icon'), props);
}

/**
 * A short state.
 *
 * @param props - Its tone, size and text.
 * @returns The badge.
 */
export function Badge(props: BadgeProps): ReactElement {
  return createElement(lent('Badge'), props);
}

/**
 * A titled section.
 *
 * @param props - Its title, action and content.
 * @returns The panel.
 */
export function Panel(props: PanelProps): ReactElement {
  return createElement(lent('Panel'), props);
}

/**
 * A row of a panel.
 *
 * @param props - Its title, note and control.
 * @returns The row.
 */
export function PanelRow(props: PanelRowProps): ReactElement {
  return createElement(lent('PanelRow'), props);
}

/**
 * A note under a panel.
 *
 * @param props - What it says.
 * @returns The note.
 */
export function PanelNote(props: PanelNoteProps): ReactElement {
  return createElement(lent('PanelNote'), props);
}

/**
 * A card's two-line heading, as the dashboard's own cards draw it.
 *
 * @param props - Its title, subtitle and tail.
 * @returns The heading.
 */
export function CardHeading(props: CardHeadingProps): ReactElement {
  return createElement(lent('CardHeading'), props);
}

/**
 * A reading as a number and its unit.
 *
 * @param props - The number, its unit and size.
 * @returns The figure.
 */
export function Figure(props: FigureProps): ReactElement {
  return createElement(lent('Figure'), props);
}

/**
 * A state at a glance.
 *
 * @param props - Its tone and meaning.
 * @returns The dot.
 */
export function StatusDot(props: StatusDotProps): ReactElement {
  return createElement(lent('StatusDot'), props);
}

/**
 * How far something has come.
 *
 * @param props - The percentage and what it is.
 * @returns The bar.
 */
export function ProgressBar(props: ProgressBarProps): ReactElement {
  return createElement(lent('ProgressBar'), props);
}

/**
 * Content being read, for the first time: while a hook says `isLoading` and there is nothing to draw.
 *
 * @param props - Whose place it takes, and what is read when that is worth saying.
 * @returns The mark.
 */
export function Loading(props: LoadingProps): ReactElement {
  return createElement(lent('Loading', '2.3'), props);
}

/**
 * An explanation behind a small `i`.
 *
 * @param props - The explanation.
 * @returns The hint.
 */
export function Hint(props: HintProps): ReactElement {
  return createElement(lent('Hint'), props);
}

/**
 * A labelled text input.
 *
 * @param props - An input's attributes, its label and what it says under it.
 * @returns The field.
 */
export function TextField(props: TextFieldProps): ReactElement {
  return createElement(lent('TextField'), props);
}

/**
 * A labelled choice from a list.
 *
 * @param props - Its label, options and value.
 * @returns The field.
 */
export function SelectField(props: SelectFieldProps): ReactElement {
  return createElement(lent('SelectField'), props);
}

/**
 * On or off.
 *
 * @param props - Its label and state.
 * @returns The switch.
 */
export function Switch(props: SwitchProps): ReactElement {
  return createElement(lent('Switch'), props);
}

/**
 * One of a few, side by side.
 *
 * @param props - Its label, options and value.
 * @returns The control.
 */
export function Segmented<TValue extends string>(props: SegmentedProps<TValue>): ReactElement {
  return createElement(lent('Segmented'), {
    ...props,
    /**
     * Hands the choice on, as the value it is.
     *
     * @param value - The choice.
     */
    onChange: (value: string) => {
      const chosen = props.options.find((option) => option.value === value);

      if (chosen !== undefined) {
        props.onChange(chosen.value);
      }
    },
  });
}

/**
 * A value in a range.
 *
 * @param props - Its label, range, value and how it is written.
 * @returns The slider.
 */
export function Slider(props: SliderProps): ReactElement {
  return createElement(lent('Slider'), props);
}

/**
 * A value by steps.
 *
 * @param props - Its label, range, step and how it is written.
 * @returns The stepper.
 */
export function Stepper(props: StepperProps): ReactElement {
  return createElement(lent('Stepper'), props);
}

/**
 * A coloured tag.
 *
 * @param props - Its colour and text.
 * @returns The tag.
 */
export function TagChip(props: TagChipProps): ReactElement {
  return createElement(lent('TagChip'), props);
}

/**
 * A dialog, drawn inside the extension's scope.
 *
 * @param props - Whether it is open, its title, content and buttons.
 * @returns The dialog.
 */
export function Modal(props: ModalProps): ReactElement {
  return createElement(lent('Modal'), props);
}

/**
 * One icon of the catalogue, chosen with the interface's icon picker: a button with the icon,
 * opening a searchable grid of the catalogue under it.
 *
 * @param props - Its label and the icon's id.
 * @returns The field.
 */
export function IconField(props: IconFieldProps): ReactElement {
  return createElement(lent('IconField'), props);
}

/**
 * One entity of the house, chosen with the interface's entity picker: a field showing the
 * entity, opening the picker when pressed.
 *
 * @param props - Its label, the entity's address and the domains it may be chosen from.
 * @returns The field.
 */
export function EntityField(props: EntityFieldProps): ReactElement {
  return createElement(lent('EntityField'), props);
}

/**
 * The interface's entity picker, for one entity or several: a dialog that finds them by floor,
 * room and device, or by typing.
 *
 * @param props - Whether it is open, what is chosen, and what may be.
 * @returns The dialog.
 */
export function EntityPicker(props: EntityPickerProps): ReactElement {
  return createElement(lent('EntityPicker'), props);
}

/**
 * One device of the house, chosen from those its filters let through: a field showing the device,
 * listing the others when pressed.
 *
 * @param props - Its label, the device's id, and the vendor, drivers and models it may be chosen
 *   from.
 * @returns The field.
 */
export function DeviceField(props: DeviceFieldProps): ReactElement {
  return createElement(lent('DeviceField'), props);
}

/**
 * A box ticked on a form that is saved, or confirmed, later - where a `Switch` is an action that
 * happens now.
 *
 * @param props - Its label, whether it is ticked, and what ticking it does.
 * @returns The labelled box.
 */
export function Checkbox(props: CheckboxProps): ReactElement {
  return createElement(lent('Checkbox'), props);
}

/**
 * One choice of a few, each with a line saying what it means.
 *
 * @param props - Its label, options and value.
 * @returns The group.
 */
export function RadioGroup<TValue extends string>(props: RadioGroupProps<TValue>): ReactElement {
  return createElement(lent('RadioGroup'), {
    ...props,
    /**
     * Hands the choice on, as the value it is.
     *
     * @param value - The choice.
     */
    onChange: (value: string) => {
      const chosen = props.options.find((option) => option.value === value);

      if (chosen !== undefined) {
        props.onChange(chosen.value);
      }
    },
  });
}

/**
 * A line of words over a control while it is hovered or focused.
 *
 * @param props - What it says, which side it opens towards, and the control it hangs off.
 * @returns The control, and the bubble while it shows.
 */
export function Tooltip(props: TooltipProps): ReactElement {
  return createElement(lent('Tooltip'), props);
}

/**
 * A month of days to pick one day from, as a plain `2026-06-21` - or, with `mode="range"`, a run
 * of days, at most `maxDays` long.
 *
 * @param props - What is picked, and the first and last day that may be.
 * @returns The calendar.
 */
export function Calendar(props: CalendarProps): ReactElement {
  return createElement(lent('Calendar'), props);
}

/**
 * One day, or with `mode="range"` a run of days, chosen from a calendar: a field saying it in
 * words, opening the calendar under it.
 *
 * @param props - Its label, what is picked, and the first and last day that may be.
 * @returns The field.
 */
export function DateField(props: DateFieldProps): ReactElement {
  return createElement(lent('DateField'), props);
}

/**
 * A name with its icon beside it, under one label: the interface's icon button and picker, and
 * the name's input.
 *
 * @param props - The name, the icon's id, and what changes each.
 * @returns The field.
 */
export function NameIconField(props: NameIconFieldProps): ReactElement {
  return createElement(lent('NameIconField'), props);
}

/**
 * Joins class names, resolving Tailwind conflicts: the later class wins.
 *
 * @param classes - Classes, conditions, lists of them.
 * @returns The class names.
 */
export function cn(...classes: readonly ClassValue[]): string {
  return lent('cn')(...classes);
}
