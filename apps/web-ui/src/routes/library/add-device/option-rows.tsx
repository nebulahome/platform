/**
 * A driver's options in the Add device wizard (ROOT PLAN_INTEGRATIONS_V2.md D30).
 *
 * The platform decides where they go, the integration declares nothing: up to four plain options
 * fold into Details under "Device options"; more than four, or any marked `isAdvanced`, make the
 * last step, Options, with the advanced ones folded under "Advanced". Each option is a row: a
 * switch on the right, or a choice (segmented up to four values) or a number under its name. A
 * number under its `warnBelow` warns and does not block. Every option has a default, so the
 * device can be added without opening them.
 */
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { isFieldShown, type SetupField, type SetupGroup } from '@nebulahome/contracts';
import { AppIcon, cn, Collapse, Segmented, SelectField, Switch, TextField } from '@nebulahome/ui';

import type { DraftValue, SetupDraft } from '@/library/setup-values';
import { translatedFields } from '@/library/standard-field-words';
import { SetupForm } from '@/routes/library/setup-form';

/** The most plain options Details holds; more get their own step. */
const MOST_IN_DETAILS = 4;

/** Where a driver's options are asked. */
export type OptionsPlacement = 'none' | 'details' | 'step';

/**
 * Where a driver's options are asked: nowhere, folded in Details, or their own step.
 *
 * @param group - The driver's options; undefined while no driver is known.
 * @returns The placement.
 */
export function optionsPlacement(group: SetupGroup | undefined): OptionsPlacement {
  if (group === undefined || group.fields.length === 0) {
    return 'none';
  }

  if (group.fields.some((field) => field.isAdvanced === true)) {
    return 'step';
  }

  // A field shown only after another choice counts when the defaults show it.
  const defaults = Object.fromEntries(
    group.fields.flatMap((field) =>
      'default' in field && field.default !== undefined ? [[field.key, field.default]] : [],
    ),
  );
  const shown = group.fields.filter((field) => isFieldShown(group, field, defaults));

  return shown.length > MOST_IN_DETAILS ? 'step' : 'details';
}

/** What the rows need. */
export type OptionRowsProps = {
  readonly group: SetupGroup;
  readonly draft: SetupDraft;
  readonly errors: Readonly<Record<string, string>>;

  /**
   * Called when an option changes.
   *
   * @param key - The option.
   * @param value - What it now holds.
   */
  readonly onChange: (key: string, value: DraftValue) => void;

  /** The secrets already saved: a blank leaves them as they are. */
  readonly kept?: readonly string[] | undefined;
};

/** What one row needs. */
type RowProps = {
  readonly field: SetupField;
  readonly value: DraftValue | undefined;
  readonly error: string | undefined;
  readonly kept: readonly string[];
  readonly onChange: (value: DraftValue) => void;
};

/**
 * One option: its name and help, and its control on the right (a switch) or under them.
 *
 * @param props - See {@link RowProps}.
 * @returns The row.
 */
function OptionRow(props: RowProps) {
  const { t } = useTranslation();
  const { field, value, error } = props;
  const head = (
    <span className="flex min-w-0 grow flex-col gap-0.5">
      <span className="text-ui font-medium text-foreground">{field.label}</span>
      {field.help === undefined ? null : (
        <span className="text-ui-sm text-foreground-muted">{field.help}</span>
      )}
    </span>
  );

  if (field.type === 'boolean') {
    return (
      <div className="flex items-center gap-4 px-4 py-3.5">
        {head}
        <Switch label={field.label} isOn={value === true} onChange={props.onChange} />
      </div>
    );
  }

  let control;

  if (field.type === 'choice') {
    const current = typeof value === 'string' ? value : (field.default ?? '');

    control =
      field.choices.length <= 4 ? (
        <Segmented
          label={field.label}
          options={field.choices}
          value={current}
          onChange={props.onChange}
          className="self-start"
        />
      ) : (
        <SelectField
          label={field.label}
          isLabelHidden
          options={field.choices}
          value={current}
          onChange={props.onChange}
          className="max-w-xs"
        />
      );
  } else if (field.type === 'number') {
    const typed = typeof value === 'string' ? value : '';
    const number = Number(typed);
    const isLow =
      field.warnBelow !== undefined &&
      typed.trim() !== '' &&
      Number.isFinite(number) &&
      number < field.warnBelow;

    control = (
      <div className="w-52">
        <TextField
          label={field.label}
          isLabelHidden
          type="number"
          inputMode="decimal"
          value={typed}
          min={field.min}
          max={field.max}
          step={field.isInteger ? 1 : 'any'}
          {...(field.unit === undefined ? {} : { trail: field.unit })}
          error={error}
          warning={
            isLow
              ? (field.warning ??
                t('library.addDevice.lowerThanAdvised', 'Lower than advised: it loads the device.'))
              : undefined
          }
          className="font-mono"
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      </div>
    );
  } else {
    // Anything else an option may be (text, a list…) is the house form's.
    return (
      <div className="px-4 py-3.5">
        <SetupForm
          group={{ constants: {}, fields: [field] }}
          draft={{ [field.key]: value ?? '' }}
          errors={error === undefined ? {} : { [field.key]: error }}
          kept={props.kept}
          onChange={(fieldKey, next) => {
            props.onChange(next);
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 px-4 py-3.5">
      {head}
      {control}
    </div>
  );
}

/**
 * The options of a group that are shown with what is chosen, as rows in one card.
 *
 * @param props - The rows' group, the fields to draw, and what they hold.
 * @param props.fields - The fields to draw.
 * @param props.group - The whole group, for `shownWhen`.
 * @param props.draft - What they hold.
 * @param props.errors - What is wrong.
 * @param props.kept - The secrets already saved.
 * @param props.onChange - Called when one changes.
 * @returns The card, or null when none is shown.
 */
function RowCard(props: OptionRowsProps & { readonly fields: readonly SetupField[] }) {
  const shown = props.fields.filter((field) => isFieldShown(props.group, field, props.draft));

  if (shown.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col divide-y divide-border rounded-inner border border-border">
      {shown.map((field) => (
        <OptionRow
          key={field.key}
          field={field}
          value={props.draft[field.key]}
          error={props.errors[field.key]}
          kept={props.kept ?? []}
          onChange={(value) => {
            props.onChange(field.key, value);
          }}
        />
      ))}
    </div>
  );
}

/**
 * A folded part: a row that opens what it holds, with a line saying what is inside.
 *
 * @param props - Its title, its line, and what it holds.
 * @param props.title - "Device options", "Advanced".
 * @param props.summary - What is inside: the options' names.
 * @param props.isInitiallyOpen - Whether it starts open: one with an error in it does.
 * @param props.children - What it holds.
 * @returns The part.
 */
export function Folded(props: {
  readonly title: string;
  readonly summary: string;
  readonly isInitiallyOpen?: boolean;
  readonly children: ReactNode;
}) {
  const [isOpen, setOpen] = useState(props.isInitiallyOpen ?? false);
  const id = useId();

  return (
    <div className="flex flex-col rounded-inner border border-border">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => {
          setOpen((open) => !open);
        }}
        className="flex items-center gap-3 rounded-inner px-4 py-3 text-left focus-visible:-outline-offset-2"
      >
        <AppIcon
          id="chevron-right"
          size={15}
          className={cn(
            'shrink-0 text-foreground-muted transition-transform',
            isOpen && 'rotate-90',
          )}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-ui font-medium text-foreground">{props.title}</span>
          {isOpen ? null : (
            <span className="truncate text-ui-sm text-foreground-muted">{props.summary}</span>
          )}
        </span>
      </button>
      <Collapse isOpen={isOpen} id={id}>
        <div className="flex flex-col gap-3 px-3 pb-3">{props.children}</div>
      </Collapse>
    </div>
  );
}

/**
 * The options of a driver as rows, the advanced ones folded under "Advanced".
 *
 * @param props - See {@link OptionRowsProps}.
 * @returns The rows.
 */
export function OptionRows(props: OptionRowsProps) {
  const { t } = useTranslation();
  const fields = translatedFields(props.group.fields);
  const plain = fields.filter((field) => field.isAdvanced !== true);
  const advanced = fields.filter((field) => field.isAdvanced === true);
  const hasAdvancedError = advanced.some((field) => props.errors[field.key] !== undefined);

  return (
    <div className="flex flex-col gap-3">
      <RowCard {...props} fields={plain} />
      {advanced.length === 0 ? null : (
        <Folded
          title={t('library.addDevice.advanced', 'Advanced')}
          summary={t('library.addDevice.moreOptions', '{{total}} more: {{names}}', {
            total: advanced.length,
            names: advanced.map((field) => field.label.toLowerCase()).join(', '),
          })}
          isInitiallyOpen={hasAdvancedError}
        >
          <RowCard {...props} fields={advanced} />
        </Folded>
      )}
    </div>
  );
}
