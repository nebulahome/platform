/**
 * What a value of the alias accepts, whatever it comes from: its range, its choices, how a number
 * is set, whether a switch is believed, a lock's code, a fan's speeds, how a place is known.
 */
import { useTranslation } from 'react-i18next';

import {
  LOCATION_SOURCES,
  NUMBER_MODES,
  type AliasPartConfig,
  type AliasPartDef,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Card,
  CanvasPanelSection,
  IconButton,
  PanelRow,
  Segmented,
  SelectField,
  Stepper,
  Switch,
  TextField,
  ToggleChip,
} from '@nebulahome/ui';

import { stateWord } from '@/library/entity-reading';
import { NumberInput } from '@/routes/library/aliases/editor/panel/number-input';

/** The most digits a lock's code has, and speeds a fan. */
const MAX_DIGITS = 16;
const MAX_SPEEDS = 100;

/** What the settings need. */
export type PartSettingsProps = {
  readonly def: AliasPartDef;
  readonly config: AliasPartConfig;

  /** Writes it back; `field` names one being typed in, whose changes are one step for Undo. */
  readonly onChange: (config: AliasPartConfig, field?: string) => void;
};

/**
 * Mireds as kelvin, or kelvin as mireds: the same sum both ways.
 *
 * @param value - The temperature, or undefined.
 * @returns The other unit, rounded; undefined for none or zero.
 */
function turned(value: number | undefined): number | undefined {
  return value === undefined || value <= 0 ? undefined : Math.round(1_000_000 / value);
}

/**
 * A list of names, without the empty ones.
 *
 * @param typed - As typed, between commas.
 * @returns The names.
 */
function listOf(typed: string): string[] {
  return typed
    .split(',')
    .map((each) => each.trim())
    .filter((each) => each !== '');
}

/**
 * Renders the settings.
 *
 * @param props - See {@link PartSettingsProps}.
 * @returns The section, or nothing for a value with none.
 */
export function PartSettings(props: PartSettingsProps) {
  const { def, config, onChange } = props;
  const { t } = useTranslation();
  const has = new Set(def.settings);
  const isRanged = def.kind === 'number' && has.has('range');
  const isOffered = def.kind === 'enum' && (has.has('offered') || def.isOffered === true);

  if (!isRanged && !isOffered && has.size === 0) {
    return null;
  }

  const isMireds = def.key === 'color_temp';

  return (
    <CanvasPanelSection look="plain" title={t('aliasEditor.accepts.title', 'What it accepts')}>
      <Card radius="inner" className="overflow-hidden">
        {isRanged ? (
          <PanelRow
            size="panel"
            title={t('aliasEditor.accepts.range', 'Range')}
            control={
              <>
                <NumberInput
                  label={t('aliasEditor.accepts.lowest', 'Lowest')}
                  value={isMireds ? turned(config.max) : config.min}
                  suffix={isMireds ? 'K' : def.unit}
                  onChange={(value) => {
                    onChange(
                      isMireds ? { ...config, max: turned(value) } : { ...config, min: value },
                      'min',
                    );
                  }}
                />
                <span className="text-foreground-subtle">–</span>
                <NumberInput
                  label={t('aliasEditor.accepts.highest', 'Highest')}
                  value={isMireds ? turned(config.min) : config.max}
                  suffix={isMireds ? 'K' : def.unit}
                  onChange={(value) => {
                    onChange(
                      isMireds ? { ...config, min: turned(value) } : { ...config, max: value },
                      'max',
                    );
                  }}
                />
              </>
            }
          />
        ) : null}
        {isRanged && !isMireds ? (
          <PanelRow
            size="panel"
            title={t('aliasEditor.accepts.step', 'Step')}
            control={
              <NumberInput
                label={t('aliasEditor.accepts.step', 'Step')}
                value={config.step}
                onChange={(step) => {
                  onChange(
                    { ...config, step: step !== undefined && step > 0 ? step : undefined },
                    'step',
                  );
                }}
              />
            }
          />
        ) : null}
        {has.has('numberMode') ? (
          <PanelRow
            size="panel"
            title={t('aliasEditor.accepts.setWith', 'Set with')}
            control={
              <Segmented
                label={t('aliasEditor.accepts.setWith', 'Set with')}
                size="compact"
                options={NUMBER_MODES.map((mode) => ({ value: mode, label: stateWord(mode) }))}
                value={config.numberMode ?? 'auto'}
                onChange={(numberMode) => {
                  onChange({ ...config, numberMode });
                }}
              />
            }
          />
        ) : null}
        {isOffered && config.options === undefined ? (
          def.values === undefined ? (
            <div className="p-2.5">
              <TextField
                label={t('aliasEditor.accepts.choices', 'Choices')}
                size="compact"
                placeholder={t('aliasEditor.accepts.choicesExample', 'Quiet, Boost')}
                defaultValue={(config.offered ?? []).join(', ')}
                hint={t('aliasEditor.accepts.choicesHint', 'Names, separated by commas.')}
                onChange={(event) => {
                  onChange({ ...config, offered: listOf(event.target.value) }, 'offered');
                }}
              />
            </div>
          ) : (
            <PanelRow size="panel" title={t('aliasEditor.accepts.offers', 'It offers')}>
              <span className="flex flex-wrap gap-1.5">
                {def.values.map((value) => {
                  const offered = config.offered ?? def.values ?? [];
                  const isIn = offered.includes(value);

                  return (
                    <ToggleChip
                      key={value}
                      isOn={isIn}
                      label={stateWord(value)}
                      onToggle={() => {
                        onChange({
                          ...config,
                          offered: (def.values ?? []).filter((each) =>
                            each === value ? !isIn : offered.includes(each),
                          ),
                        });
                      }}
                    />
                  );
                })}
              </span>
            </PanelRow>
          )
        ) : null}
        {has.has('options') ? <OptionRows {...props} /> : null}
        {has.has('assumed') ? (
          <PanelRow
            size="panel"
            title={t('aliasEditor.accepts.assumed', 'Only remembers the last command')}
            note={t('aliasEditor.accepts.assumedNote', 'For devices that never report back.')}
            control={
              <Switch
                label={t('aliasEditor.accepts.assumed', 'Only remembers the last command')}
                isOn={config.assumed === true}
                onChange={(assumed) => {
                  onChange({ ...config, assumed });
                }}
              />
            }
          />
        ) : null}
        {has.has('code') ? (
          <PanelRow
            size="panel"
            title={t('aliasEditor.accepts.code', 'Asks for a code')}
            control={
              <Switch
                label={t('aliasEditor.accepts.code', 'Asks for a code')}
                isOn={config.code?.required === true}
                onChange={(required) => {
                  onChange({ ...config, code: { ...config.code, required } });
                }}
              />
            }
          />
        ) : null}
        {has.has('code') && config.code?.required === true ? (
          <PanelRow
            size="panel"
            title={t('aliasEditor.accepts.digits', 'Digits')}
            control={
              <Stepper
                size="field"
                isLabelHidden
                label={t('aliasEditor.accepts.digits', 'Digits')}
                min={1}
                max={MAX_DIGITS}
                step={1}
                value={config.code.length ?? 4}
                format={String}
                onChange={(length) => {
                  onChange({ ...config, code: { required: true, length } }, 'digits');
                }}
              />
            }
          />
        ) : null}
        {has.has('speeds') ? (
          <PanelRow
            size="panel"
            title={t('aliasEditor.accepts.speeds', 'Speeds')}
            control={
              <Stepper
                size="field"
                isLabelHidden
                label={t('aliasEditor.accepts.speeds', 'Speeds')}
                min={0}
                max={MAX_SPEEDS}
                step={1}
                value={config.speeds ?? 0}
                format={(speeds) =>
                  speeds === 0 ? t('aliasEditor.accepts.anySpeed', 'Any') : String(speeds)
                }
                onChange={(speeds) => {
                  onChange({ ...config, speeds }, 'speeds');
                }}
              />
            }
          />
        ) : null}
        {has.has('locationSource') ? (
          <PanelRow
            size="panel"
            title={t('aliasEditor.accepts.knownBy', 'Known by')}
            control={
              <span className="w-40">
                <SelectField
                  label={t('aliasEditor.accepts.knownBy', 'Known by')}
                  isLabelHidden
                  size="compact"
                  options={LOCATION_SOURCES.map((source) => ({
                    value: source,
                    label: stateWord(source),
                  }))}
                  value={config.locationSource ?? 'gps'}
                  onChange={(value) => {
                    const locationSource = LOCATION_SOURCES.find((each) => each === value);

                    if (locationSource !== undefined) {
                      onChange({ ...config, locationSource });
                    }
                  }}
                />
              </span>
            }
          />
        ) : null}
      </Card>
    </CanvasPanelSection>
  );
}

/**
 * A select's options, one a row: its words can change, what automations know it by does not.
 *
 * @param props - See {@link PartSettingsProps}.
 * @returns The rows, and one to add another.
 */
function OptionRows(props: PartSettingsProps) {
  const { config, onChange } = props;
  const { t } = useTranslation();
  const options = config.options ?? [];

  return (
    <>
      {options.map((option, index) => (
        <div
          key={option.value}
          className="flex items-center gap-1.5 border-t border-border p-2 first:border-t-0"
        >
          <span className="grow">
            <TextField
              label={t('aliasEditor.accepts.choice', 'Choice {{number}}', { number: index + 1 })}
              isLabelHidden
              size="compact"
              value={option.label}
              onChange={(event) => {
                onChange(
                  {
                    ...config,
                    options: options.with(index, { ...option, label: event.target.value }),
                  },
                  `option.${option.value}`,
                );
              }}
            />
          </span>
          <IconButton
            label={t('aliasEditor.accepts.removeChoice', 'Remove {{name}}', {
              name: option.label,
            })}
            size="small"
            disabled={options.length === 1}
            onClick={() => {
              onChange({ ...config, options: options.toSpliced(index, 1) });
            }}
          >
            <AppIcon id="x" size={13} />
          </IconButton>
        </div>
      ))}
      <AddRow
        onPress={() => {
          const taken = new Set(options.map((option) => option.value));
          let number = options.length + 1;

          while (taken.has(`option_${String(number)}`)) {
            number += 1;
          }

          onChange({
            ...config,
            options: [
              ...options,
              {
                value: `option_${String(number)}`,
                label: t('aliasEditor.accepts.choice', 'Choice {{number}}', { number }),
              },
            ],
          });
        }}
      >
        {t('aliasEditor.accepts.addChoice', 'Add a choice')}
      </AddRow>
    </>
  );
}

/**
 * The last row of a box, that adds one more.
 *
 * @param props - Its words and what it does.
 * @param props.children - Its words.
 * @param props.onPress - Adds one.
 * @returns The row.
 */
export function AddRow(props: { readonly children: string; readonly onPress: () => void }) {
  return (
    <button
      type="button"
      className="flex min-h-11 w-full items-center gap-2.5 border-t border-border px-3.5 text-left text-ui text-foreground-muted transition-colors first:border-t-0 hover:bg-foreground/3 hover:text-foreground focus-visible:shadow-focus focus-visible:outline-none"
      onClick={props.onPress}
    >
      <AppIcon id="plus" size={15} className="text-primary" />
      {props.children}
    </button>
  );
}
