/**
 * The small pieces every body of the entity dialog is built from, as the Nebula canvas draws them:
 * the head with its round icon buttons, the search over a long list, the big value with its line
 * underneath, the wide switch, the spinner of a command on its way, the three figures under a
 * chart, the pill of windows and the labels spread under a bar or a chart.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, ChoiceCards, cn, GroupLabel, type UiIconId } from '@nebulahome/ui';

import { TONE_FILL, TONE_TEXT, type SheetTone } from '@/routes/library/entity/sheet/tones';

/** What a round icon button needs. */
export type SheetIconButtonProps = {
  /** Its glyph. */
  readonly icon: UiIconId;

  /** What it does, to a screen reader and on hover. */
  readonly label: string;

  /** Called when pressed. */
  readonly onClick?: () => void;

  /** For a toggle: whether it is pressed in. */
  readonly isPressed?: boolean;

  /** The glyph's size; 17 in the header. */
  readonly size?: number;
};

/**
 * A 36 px round button with a glyph: the header's History, Settings and Close.
 *
 * @param props - See {@link SheetIconButtonProps}.
 * @returns The button.
 */
export function SheetIconButton(props: SheetIconButtonProps) {
  const { icon, label, onClick, isPressed, size = 17 } = props;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={isPressed}
      className={cn(
        'press-scale inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full',
        'transition-colors duration-200 hover:bg-surface-raised hover:text-foreground',
        isPressed === true ? 'bg-surface-high text-foreground' : 'text-foreground-muted',
      )}
    >
      <AppIcon id={icon} size={size} />
    </button>
  );
}

/** What the head of the dialog needs. */
export type SheetHeadProps = {
  /** What stands first, before the mark: Back, in a list opened over the body. */
  readonly lead?: ReactNode;

  /** The tile with the glyph of what the dialog is about. */
  readonly mark: ReactNode;

  /** Its name. */
  readonly title: string;

  /** The line under the name. */
  readonly sub: ReactNode;

  /** The round buttons at its right: History, Settings, Close. */
  readonly actions: ReactNode;
};

/**
 * The head of the dialog and of a list opened in place of its body: the mark, the name with its
 * line, and the round buttons.
 *
 * @param props - See {@link SheetHeadProps}.
 * @returns The head.
 */
export function SheetHead(props: SheetHeadProps) {
  return (
    <div className="flex items-center gap-3 pt-5 pr-3.5 pb-4 pl-5">
      {props.lead}
      {props.mark}
      <div className="flex min-w-0 grow flex-col gap-0.75 select-text">
        <span className="truncate text-[17px] font-medium tracking-[-0.01em]">{props.title}</span>
        <span className="truncate text-ui-sm text-foreground-subtle">{props.sub}</span>
      </div>
      {props.actions}
    </div>
  );
}

/** What the search over a long list needs. */
export type SheetSearchProps = {
  /** What is typed. */
  readonly value: string;

  /** Called with what is typed. */
  readonly onChange: (value: string) => void;

  /** What it finds: "Find an option". */
  readonly placeholder: string;
};

/**
 * The search over a long list of options, in the dialog.
 *
 * @param props - See {@link SheetSearchProps}.
 * @returns The field.
 */
export function SheetSearch(props: SheetSearchProps) {
  return (
    <label className="flex h-10 items-center gap-2 rounded-tile border border-border-strong bg-surface-raised px-3 text-ui-sm text-foreground-subtle">
      <AppIcon id="search" size={15} />
      <input
        value={props.value}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
        placeholder={props.placeholder}
        className="min-w-0 grow bg-transparent text-foreground outline-none placeholder:text-foreground-subtle"
      />
    </label>
  );
}

/** What the head of a raised sheet needs. */
export type RaisedHeadProps = {
  /** What the sheet is: "Settings", "History". */
  readonly title: string;

  /** The line under it: the entity's name. */
  readonly sub: string;

  /** What stands before the close button: the history's windows. */
  readonly trail?: ReactNode;

  /** The close button's words, to a screen reader. */
  readonly closeLabel: string;

  /** Called to put the sheet away. */
  readonly onClose: () => void;
};

/**
 * The head of a sheet raised over the dialog's controls - the settings, the history: the handle
 * it is pulled down by, its name, and the button that lowers it. The handle and the head are
 * what a pull starts from (`data-sheet-grip`).
 *
 * @param props - See {@link RaisedHeadProps}.
 * @returns The head.
 */
export function RaisedHead(props: RaisedHeadProps) {
  return (
    <>
      <div
        data-sheet-grip
        aria-hidden="true"
        className="group flex h-4.5 shrink-0 cursor-grab touch-none items-end justify-center active:cursor-grabbing"
      >
        <span className="h-1 w-10 rounded-pill bg-border-strong transition-[width,background-color] duration-200 group-hover:w-12 group-hover:bg-foreground-subtle" />
      </div>
      <div
        data-sheet-grip
        className="flex shrink-0 cursor-grab touch-none items-center gap-2.5 pt-3 pr-3.5 pb-3.5 pl-5 active:cursor-grabbing"
      >
        <div className="flex min-w-0 grow flex-col gap-0.75">
          <span className="text-[17px] font-medium">{props.title}</span>
          <span className="truncate text-ui-sm text-foreground-subtle">{props.sub}</span>
        </div>
        {props.trail}
        <SheetIconButton icon="chevron-down" label={props.closeLabel} onClick={props.onClose} />
      </div>
    </>
  );
}

/** What the spinner of a command on its way needs. */
export type SendingSpinnerProps = {
  /** Its colour. */
  readonly tone: SheetTone;

  /** Its size; 22 beside a big value. */
  readonly size?: number;
};

/**
 * The spinner beside a value whose command has gone and has not been confirmed yet.
 *
 * @param props - See {@link SendingSpinnerProps}.
 * @returns The spinner.
 */
export function SendingSpinner(props: SendingSpinnerProps) {
  const { t } = useTranslation();

  return (
    <span
      role="status"
      aria-label={t('entity.sheet.sending', 'Sending')}
      className={cn('entity-spin inline-flex animate-fade-in', TONE_TEXT[props.tone])}
    >
      <AppIcon id="loader-circle" size={props.size ?? 22} />
    </span>
  );
}

/** What the big value at the top of a body needs. */
export type ValueHeadProps = {
  /** The value: "40%", "21.4", "Locked". */
  readonly value: ReactNode;

  /** Its unit, at half size after it: "°C". */
  readonly unit?: ReactNode;

  /** The line under it: "Since 21:48 · by Evening lights". */
  readonly line?: ReactNode;

  /** How big: 56 for a reading, 48 for a level, 28 for a word. */
  readonly size?: 'reading' | 'level' | 'word';

  /** Whether it is greyed: a value read from a device that no longer answers. */
  readonly isStale?: boolean;

  /** What stands at its right, level with its foot: the switch. */
  readonly trail?: ReactNode;
};

/**
 * The big value a body opens with, its line underneath, and what stands at its right.
 *
 * @param props - See {@link ValueHeadProps}.
 * @returns The head.
 */
export function ValueHead(props: ValueHeadProps) {
  const { value, unit, line, size = 'level', isStale = false, trail } = props;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {/* The switch stands level with the value, centred on it, not with the line under it. */}
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex items-baseline gap-1.5 select-text">
            <span
              // A new reading or word rises into place: keyed by what it reads, so each change plays
              // it. A level is left alone - it changes on every step of a drag.
              key={typeof value === 'string' && size !== 'level' ? value : undefined}
              className={cn(
                'leading-none font-medium tabular transition-colors duration-300',
                size !== 'level' && 'entity-tick',
                size === 'reading' && 'text-[56px] tracking-[-0.04em]',
                size === 'level' && 'text-[48px] tracking-[-0.04em]',
                size === 'word' && 'text-[28px] tracking-[-0.02em]',
                isStale ? 'text-foreground-subtle' : 'text-foreground',
              )}
            >
              {value}
            </span>
            {unit === undefined ? null : (
              <span
                className={cn(
                  'text-foreground-muted',
                  size === 'reading' ? 'text-[22px]' : 'text-[20px]',
                )}
              >
                {unit}
              </span>
            )}
          </span>
        </span>
        {trail}
      </div>
      {line === undefined ? null : (
        <span className="text-ui-sm text-foreground-subtle select-text">{line}</span>
      )}
    </div>
  );
}

/** What the wide switch needs. */
export type BigSwitchProps = {
  /** What it switches, to a screen reader. */
  readonly label: string;

  /** Whether it is on. */
  readonly isOn: boolean;

  /** Called with what it should become. */
  readonly onChange: (isOn: boolean) => void;

  /** Its colour when on. */
  readonly tone: SheetTone;

  /** Whether it cannot be used now. */
  readonly disabled?: boolean;

  /** Its size: 52 by 30 beside a big value, 40 by 24 on a row of settings. */
  readonly size?: 'large' | 'small';

  /** Whether a command is on its way: the knob turns into a spinner, so no word moves. */
  readonly isSending?: boolean;

  /** A colour of its own when on instead of the kind's: a lamp's, `hsl(…)`. */
  readonly color?: string;
};

/**
 * The wide switch beside a big value: 52 by 30, filled in the kind's colour when on.
 *
 * @param props - See {@link BigSwitchProps}.
 * @returns The switch.
 */
export function BigSwitch(props: BigSwitchProps) {
  const {
    label,
    isOn,
    onChange,
    tone,
    disabled = false,
    size = 'large',
    isSending = false,
    color,
  } = props;
  // A colour of its own is painted, rather than the kind's class.
  const isPainted = isOn && color !== undefined;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-label={label}
      aria-busy={isSending}
      disabled={disabled}
      onClick={() => {
        onChange(!isOn);
      }}
      className={cn(
        'press entity-tint relative shrink-0 cursor-pointer rounded-pill',
        size === 'large' ? 'h-7.5 w-13' : 'h-6 w-10',
        'disabled:cursor-not-allowed disabled:opacity-50',
        isOn ? !isPainted && TONE_FILL[tone] : 'bg-border-strong',
      )}
      // eslint-disable-next-line react/forbid-dom-props -- a lamp's switch takes the colour it shines in
      style={isPainted ? { backgroundColor: color } : undefined}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-0.75 rounded-full transition-[left,background-color,color] duration-400 ease-[cubic-bezier(0.2,0.8,0.2,1)]',
          'flex items-center justify-center',
          size === 'large' ? 'size-6' : 'size-4.5',
          isOn
            ? cn(
                'bg-canvas',
                size === 'large' ? 'left-6.25' : 'left-4.75',
                !isPainted && TONE_TEXT[tone],
              )
            : 'left-0.75 bg-foreground-muted text-canvas',
        )}
        // eslint-disable-next-line react/forbid-dom-props -- its spinner in the lamp's colour too
        style={isPainted ? { color: color } : undefined}
      >
        {isSending ? (
          <span className="entity-spin flex">
            <AppIcon id="loader-circle" size={size === 'large' ? 15 : 12} strokeWidth={2.4} />
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** One figure under a chart. */
export type StatTile = {
  /** What it is: "On for". */
  readonly label: string;

  /** Its value: "5 h 40 min". */
  readonly value: string;
};

/** What the row of figures needs. */
export type StatTilesProps = {
  /** The figures, three of them. */
  readonly stats: readonly StatTile[];

  /** Whether each figure is boxed (under a drawer's chart) or bare (inside a chart's box). */
  readonly isBoxed?: boolean;
};

/**
 * The three figures under a chart: "On for · Turned on · Last on", "Lowest · Average · Highest".
 *
 * @param props - See {@link StatTilesProps}.
 * @returns The row.
 */
export function StatTiles(props: StatTilesProps) {
  const { stats, isBoxed = false } = props;

  return (
    <div className="grid grid-cols-3 gap-2">
      {stats.map((stat) => (
        <div
          key={stat.label}
          className={cn(
            'flex min-w-0 flex-col gap-0.75',
            isBoxed && 'rounded-inner border border-border bg-well p-3',
          )}
        >
          <span className="truncate text-caption text-foreground-subtle">{stat.label}</span>
          <span
            key={stat.value}
            className="entity-tick truncate text-title font-medium tabular select-text"
          >
            {stat.value}
          </span>
        </div>
      ))}
    </div>
  );
}

/** One window of a range pill. */
export type RangeChoice<TValue extends string> = {
  readonly value: TValue;
  readonly label: string;
};

/** What the range pill needs. */
export type RangePillProps<TValue extends string> = {
  /** The windows. */
  readonly choices: readonly RangeChoice<TValue>[];

  /** The one chosen. */
  readonly value: TValue;

  /** Called with the window chosen. */
  readonly onChange: (value: TValue) => void;

  /** Its height: 24 inside a chart's box, 26 in a drawer's head. */
  readonly size?: 'small' | 'medium';

  /** What it sits on: the card's ground inside a chart's box, the well's in a drawer's head. */
  readonly ground?: 'surface' | 'well';
};

/**
 * The pill of windows a history is read over: 6h · 24h · 7d.
 *
 * @param props - See {@link RangePillProps}.
 * @returns The pill.
 */
export function RangePill<TValue extends string>(props: RangePillProps<TValue>) {
  const { t } = useTranslation();
  const { choices, value, onChange, size = 'small', ground = 'surface' } = props;

  return (
    <ChoiceCards
      label={t('entity.sheet.range', 'Range')}
      className={cn(
        'inline-flex shrink-0 flex-row gap-0.5 rounded-pill border border-border-strong p-0.75',
        ground === 'well' ? 'bg-well' : 'bg-surface',
      )}
    >
      {choices.map((choice) => {
        const isChosen = choice.value === value;

        return (
          <button
            key={choice.value}
            type="button"
            role="radio"
            aria-checked={isChosen}
            onClick={() => {
              onChange(choice.value);
            }}
            className={cn(
              'press cursor-pointer rounded-pill px-2.5 text-caption whitespace-nowrap transition-colors duration-200',
              size === 'small' ? 'h-6' : 'h-6.5',
              isChosen
                ? 'entity-pop bg-surface-high font-medium text-foreground'
                : 'text-foreground-muted hover:text-foreground',
            )}
          >
            {choice.label}
          </button>
        );
      })}
    </ChoiceCards>
  );
}

/** What the mono caption over a block needs. */
export type MonoLabelProps = {
  /** The words, shown in capitals. */
  readonly children: ReactNode;
};

/**
 * The interface's raised voice over a block: "HISTORY".
 *
 * @param props - See {@link MonoLabelProps}.
 * @returns The label.
 */
export function MonoLabel(props: MonoLabelProps) {
  return <GroupLabel>{props.children}</GroupLabel>;
}

/** What the labels under a bar or a chart need. */
export type EndLabelsProps = {
  /** The labels, left to right: a chart's times, a bar's ends. */
  readonly labels: readonly ReactNode[];
};

/**
 * The small labels spread under a bar or a chart: its ends ("Warm · Neutral · Cool", "0% · 100%")
 * or its times.
 *
 * @param props - See {@link EndLabelsProps}.
 * @returns The row.
 */
export function EndLabels(props: EndLabelsProps) {
  return (
    <div className="flex justify-between font-mono text-micro text-foreground-subtle">
      {props.labels.map((label, index) => (
        // Two labels may read the same on a short window, so the place keys them.
        // eslint-disable-next-line react/no-array-index-key -- the labels are positions on the axis
        <span key={index}>{label}</span>
      ))}
    </div>
  );
}
