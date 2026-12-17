/**
 * The fields of an action that does something (board N-Blocks-Actions). The blocks that hold
 * other blocks are drawn by the action list, and their checks by the condition list.
 *
 * **Set entity shows the fields of the command it is given**, so each kind of device gets its own
 * controls: a light's level is a warm slider, a colour a hue and a saturation - or a HEX code - a
 * white its temperature in kelvin, a thermostat its modes, a cover its position. The commands
 * offered are the chosen entity's own, read from the capabilities it declares
 * (`command-choices.ts`).
 *
 * Scenes and automations are picked from the ones there are, packages from the ones installed.
 * Notify is kept as written and says it cannot run yet. An HTTP request has fields of its own
 * (`automation/http-request-fields.tsx`).
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AutomationAction,
  CapabilityName,
  CommandStep,
  EntityView,
  JsonObject,
  JsonValue,
} from '@nebulahome/contracts';
import {
  CAPABILITIES,
  commandSchemaFor,
  isParamFormula,
  MAX_COMMANDS_PER_BLOCK,
} from '@nebulahome/contracts';
import {
  AppIcon,
  BlockAdd,
  ChoiceChips,
  IconButton,
  Note,
  PanelRow,
  Segmented,
  SelectField,
  Slider,
  Stepper,
  TextArea,
  TextField,
} from '@nebulahome/ui';

import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import { useRowIds } from '@/lib/block-ids';
import {
  choiceOf,
  choicesByCapability,
  commandChoicesFor,
  commandLabel,
  defaultParams,
  humanise,
  type CommandChoice,
  type CommandField,
} from '@/lib/command-choices';
import { WEEK_MS } from '@/lib/duration';
import { partialEntityId } from '@/library/automation-draft';
import {
  capabilityStateOf,
  hexToHs,
  hsColor,
  hsToHex,
  hueGradient,
  isCommandable,
  isPasswordText,
  kelvinRangeOf,
  kelvinToMireds,
  miredsToKelvin,
  paramsOf,
  saturationGradient,
  takesCommands,
  warmthGradient,
} from '@/library/entity-control';
import { capabilityLabel } from '@/library/entity-kind';
import { EntityFormulaInput } from '@/routes/library/aliases/entity-formula-input';
import { DurationField } from '@/routes/library/automation/duration-field';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { HttpRequestFields } from '@/routes/library/automation/http-request-fields';
import { useStepFormulas } from '@/routes/library/automation/step-formulas';
import { EntityField } from '@/routes/library/entity-field';

/** What the fields need. */
export type ActionFieldsProps = {
  /** The action being edited. */
  readonly action: AutomationAction;

  /** Called with the action as it now stands. */
  readonly onChange: (action: AutomationAction) => void;
};

/**
 * The capabilities an entity can be told something on.
 *
 * @param entity - The entity, or undefined while none is chosen.
 * @returns Its commandable capabilities; every commandable one when it is not known.
 */
function commandableCapabilities(entity: EntityView | undefined): CapabilityName[] {
  return entity === undefined
    ? CAPABILITIES.filter((capability) => commandSchemaFor(capability) !== null)
    : entity.capabilities
        .map((entry) => entry.capability)
        .filter((capability) => takesCommands(entity, capability));
}

/**
 * Renders the fields for one action.
 *
 * @param props - See {@link ActionFieldsProps}.
 * @returns The fields, or null for a block whose fields are drawn elsewhere.
 */
export function ActionFields(props: ActionFieldsProps) {
  const { t } = useTranslation();

  const { action, onChange } = props;
  const house = useEditorHouse();

  switch (action.type) {
    case 'command': {
      return <CommandFields action={action} onChange={onChange} />;
    }
    case 'scene': {
      return house.scenes.length === 0 ? (
        <TextField
          label={t('library.actionFields.scene', 'Scene')}
          size="compact"
          className="font-mono"
          placeholder={t('library.actionFields.evening', 'evening')}
          hint={t(
            'library.actionFields.itsKeyThereAre',
            'Its key. There are no scenes yet to choose from.',
          )}
          value={action.sceneKey}
          onChange={(event) => {
            onChange({ ...action, sceneKey: event.target.value });
          }}
        />
      ) : (
        <SelectField
          label={t('library.actionFields.scene', 'Scene')}
          size="compact"
          options={[
            ...(action.sceneKey === ''
              ? [{ value: '', label: t('library.actionFields.chooseAScene', 'Choose a scene…') }]
              : []),
            ...house.scenes.map((scene) => ({ value: scene.key, label: scene.name })),
            ...(action.sceneKey === '' ||
            house.scenes.some((scene) => scene.key === action.sceneKey)
              ? []
              : [
                  {
                    value: action.sceneKey,
                    label: t('library.actionFields.scenekeyNotFound', '{{sceneKey}} (not found)', {
                      sceneKey: action.sceneKey,
                    }),
                  },
                ]),
          ]}
          value={action.sceneKey}
          onChange={(sceneKey) => {
            onChange({ ...action, sceneKey });
          }}
        />
      );
    }
    case 'automation': {
      return (
        <SelectField
          label={t('library.actionFields.automation', 'Automation')}
          size="compact"
          hint={t(
            'library.actionFields.itStartsAndThis',
            'It starts, and this run carries on without waiting for it.',
          )}
          options={[
            ...(action.automationKey === ''
              ? [
                  {
                    value: '',
                    label: t('library.actionFields.chooseAnAutomation', 'Choose an automation…'),
                  },
                ]
              : []),
            ...house.automations.map((automation) => ({
              value: automation.key,
              label: `${automation.name} · ${automation.key}`,
            })),
            ...(action.automationKey === '' ||
            house.automations.some((automation) => automation.key === action.automationKey)
              ? []
              : [
                  {
                    value: action.automationKey,
                    label: t(
                      'library.actionFields.automationkeyNotFound',
                      '{{automationKey}} (not found)',
                      { automationKey: action.automationKey },
                    ),
                  },
                ]),
          ]}
          value={action.automationKey}
          onChange={(automationKey) => {
            onChange({ ...action, automationKey });
          }}
        />
      );
    }
    case 'wait_duration': {
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <DurationField
            label={t('library.actionFields.for', 'For')}
            maxMs={WEEK_MS}
            value={action.durationMs}
            onChange={(durationMs) => {
              onChange({ ...action, durationMs: durationMs ?? 0 });
            }}
          />
        </div>
      );
    }
    case 'notify': {
      return (
        <>
          <Note tone="warning">
            {t(
              'library.actionFields.notAvailableYetThere',
              'Not available yet: there is no notification service, so a run that reaches this block records it as failed.',
            )}
          </Note>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={t('library.actionFields.channel', 'Channel')}
              size="compact"
              placeholder={t('library.actionFields.telegram', 'telegram')}
              value={action.channel}
              onChange={(event) => {
                onChange({ ...action, channel: event.target.value });
              }}
            />
          </div>
          <TextArea
            label={t('library.actionFields.message', 'Message')}
            className="font-mono text-mono-ui"
            hint={t('library.actionFields.variablesBetween', 'Variables between {{ }}.')}
            value={action.message}
            onChange={(event) => {
              onChange({ ...action, message: event.target.value });
            }}
          />
        </>
      );
    }
    case 'package_service': {
      return <PackageServiceFields action={action} onChange={onChange} />;
    }
    case 'http_request': {
      return <HttpRequestFields action={action} onChange={onChange} />;
    }
    default: {
      return null;
    }
  }
}

/**
 * A number param an alias's action may work out as it runs: its value, or a formula over the
 * command's own values and entities.
 *
 * @param props - The param, its value and how to change it.
 * @param props.field - The param.
 * @param props.value - Its value: a number, or `{ formula }`.
 * @param props.names - What a formula may read besides entities.
 * @param props.control - The field for a plain value.
 * @param props.onChange - Called with the new value.
 * @returns The field and the Value / Formula switch under it.
 */
function FormulaParam(props: {
  readonly field: CommandField;
  readonly value: unknown;
  readonly names: readonly string[];
  readonly control: ReactNode;
  readonly onChange: (value: JsonValue) => void;
}) {
  const { t } = useTranslation();
  const { field, value, names, control, onChange } = props;
  const formula = isParamFormula(value) ? value.formula : null;
  const own = `command.${field.key}`;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {formula === null ? (
        control
      ) : (
        <>
          <span className="text-ui-sm text-foreground-muted">{field.label}</span>
          <EntityFormulaInput
            label={field.label}
            value={formula}
            extraNames={names}
            onChange={(next) => {
              onChange({ formula: next });
            }}
          />
        </>
      )}
      <Segmented
        label={t('library.actionFields.valueOrFormula', 'Value or formula')}
        size="compact"
        className="self-start"
        options={[
          { value: 'value', label: t('library.actionFields.value', 'Value') },
          { value: 'formula', label: t('library.actionFields.formula', 'Formula') },
        ]}
        value={formula === null ? 'value' : 'formula'}
        onChange={(mode) => {
          // A formula starts as the command's own value when it has one: the likeliest meaning.
          onChange(
            mode === 'formula'
              ? {
                  formula: names.includes(own)
                    ? own
                    : (names[0] ?? (typeof value === 'number' ? String(value) : '0')),
                }
              : (field.min ?? 0),
          );
        }}
      />
    </div>
  );
}

/**
 * One command of Set entity: what to tell the entity, and that command's own fields.
 *
 * @param props - The command and its change handler.
 * @param props.step - The command.
 * @param props.entity - The entity it goes to, when the house has it.
 * @param props.leading - What sits before the command in the first row: the entity field.
 * @param props.onChange - Called with the command as it now stands.
 * @returns The fields.
 */
function CommandStepFields(props: {
  readonly step: CommandStep;
  readonly entity: EntityView | undefined;
  readonly leading?: ReactNode;
  readonly onChange: (step: CommandStep) => void;
}) {
  const { t } = useTranslation();

  const { step, entity, leading, onChange: setStep } = props;
  const choices = commandChoicesFor(commandableCapabilities(entity));
  const chosen = choiceOf(choices, step.capability, step.params);
  const fields = chosen?.fields ?? [];
  const hue = typeof step.params['hue'] === 'number' ? step.params['hue'] : 0;
  const saturation = typeof step.params['saturation'] === 'number' ? step.params['saturation'] : 0;
  const hasColorFields =
    fields.some((field) => field.key === 'hue') &&
    fields.some((field) => field.key === 'saturation');
  const groups = choicesByCapability(choices);
  const siblings = groups.find((group) => group.capability === chosen?.capability)?.commands ?? [];
  const hasDo = siblings.length > 1;
  const formulaNames = useStepFormulas();

  /**
   * Switches to another command, with its fields at their defaults.
   *
   * @param choice - The command.
   */
  const choose = (choice: CommandChoice): void => {
    setStep({ capability: choice.capability, params: defaultParams(choice) });
  };

  /**
   * Sets one field of the command.
   *
   * @param key - Which.
   * @param value - Its value; undefined to leave it out.
   */
  const setField = (key: string, value: JsonValue | undefined): void => {
    const rest = Object.fromEntries(
      Object.entries(step.params).filter(([name]) => name !== key),
    ) as JsonObject;

    setStep({ ...step, params: value === undefined ? rest : { ...rest, [key]: value } });
  };

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {leading}
        <SelectField
          label={t('library.actionFields.command', 'Command')}
          size="compact"
          options={[
            ...(chosen === undefined
              ? [
                  {
                    value: '',
                    label: t('library.actionFields.chooseWhatToDo', 'Choose what to do…'),
                  },
                ]
              : []),
            ...groups.map((group) => {
              const name = commandCapabilityLabel(group.capability, entity?.domain);
              const [only] = group.commands;
              const shown =
                group.capability === chosen?.capability
                  ? chosen
                  : group.commands.length === 1
                    ? only
                    : undefined;

              // As the board writes it: "Brightness · set_level", "Cover · set_position" for a
              // command that sets something; "Power", "Lock" for one that only does.
              return {
                value: group.capability,
                label:
                  shown !== undefined &&
                  shown.command !== '' &&
                  shown.fields.some((field) => !field.isOptional)
                    ? `${name} · ${shown.command}`
                    : name,
              };
            }),
          ]}
          value={chosen?.capability ?? ''}
          onChange={(capability) => {
            const next = groups.find((group) => group.capability === capability)?.commands[0];

            if (next !== undefined) {
              choose(next);
            }
          }}
        />
      </div>

      {chosen?.capability === 'custom' ? (
        <CustomCommandFields
          params={step.params}
          onChange={(params) => {
            setStep({ ...step, params });
          }}
        />
      ) : null}

      {fields.length === 0 && !hasDo ? null : (
        <div className="grid gap-3 sm:grid-cols-2">
          {chosen !== undefined && hasDo ? (
            // The Do beside the command's first field, as the board lays them out; across the
            // block when the command has none.
            <DoField
              choices={siblings}
              chosen={chosen}
              isWide={fields.length === 0}
              onChange={choose}
            />
          ) : null}
          {fields.map((field) => {
            const control = (
              <CommandFieldControl
                key={field.key}
                field={field}
                value={step.params[field.key]}
                hue={hue}
                entity={entity}
                onChange={(value) => {
                  setField(field.key, value);
                }}
              />
            );

            return formulaNames !== null &&
              (field.kind === 'percent' || field.kind === 'number') ? (
              <FormulaParam
                key={field.key}
                field={field}
                value={step.params[field.key]}
                names={formulaNames}
                control={control}
                onChange={(value) => {
                  setField(field.key, value);
                }}
              />
            ) : (
              control
            );
          })}
          {hasColorFields ? (
            <HexField
              hue={hue}
              saturation={saturation}
              onChange={(next) => {
                setStep({ ...step, params: { ...step.params, ...next } });
              }}
            />
          ) : null}
        </div>
      )}
    </>
  );
}

/**
 * The fields of Set entity: the entity, then each command it is sent, in order, with a way to
 * add one more.
 *
 * @param props - The action and its change handler.
 * @param props.action - The command action.
 * @param props.onChange - Called with it as it now stands.
 * @returns The fields.
 */
function CommandFields(props: {
  readonly action: Extract<AutomationAction, { type: 'command' }>;
  readonly onChange: (action: AutomationAction) => void;
}) {
  const { t } = useTranslation();

  const { action, onChange } = props;
  const house = useEditorHouse();
  const entity = house.entityOf(action.entityId);
  const choices = commandChoicesFor(commandableCapabilities(entity));
  const isMany = action.commands.length > 1;
  const rows = useRowIds(action.commands.length);
  // The next command to offer: the first the entity takes that the block does not send yet.
  const unused = choices.find(
    (choice) =>
      !action.commands.some(
        (step) =>
          step.capability === choice.capability && step.params['command'] === choice.command,
      ),
  );

  /**
   * Writes one command back into the block, the others as they are.
   *
   * @param index - Which.
   * @param next - The command as it now stands.
   */
  const setStep = (index: number, next: CommandStep): void => {
    onChange({
      ...action,
      commands: action.commands.map((step, at) => (at === index ? next : step)),
    });
  };

  const entityField = (
    <EntityField
      label={t('library.actionFields.entity', 'Entity')}
      accept={isCommandable}
      value={action.entityId}
      onChange={(entityId, next) => {
        const nextChoices = commandChoicesFor(commandableCapabilities(next));
        const kept = action.commands.filter(
          (step) => choiceOf(nextChoices, step.capability, step.params) !== undefined,
        );
        const first = nextChoices[0];

        // A command the new entity does not take would be refused when the run reaches it:
        // those go, and with none left its first one is the likelier meaning.
        onChange({
          ...action,
          entityId: partialEntityId(entityId),
          ...(kept.length > 0 || first === undefined
            ? { commands: kept.length > 0 ? kept : action.commands }
            : { commands: [{ capability: first.capability, params: defaultParams(first) }] }),
        });
      }}
    />
  );

  return (
    <>
      {isMany ? entityField : null}
      {action.commands.map((step, index) => {
        const fields = (
          <CommandStepFields
            key={rows.keyOf(index)}
            step={step}
            entity={entity}
            leading={isMany ? undefined : entityField}
            onChange={(next) => {
              setStep(index, next);
            }}
          />
        );

        // Several commands: each under a row naming it, with its own remove.
        return isMany ? (
          <div key={rows.keyOf(index)} className="grid gap-3">
            <PanelRow
              title={commandCapabilityLabel(step.capability as CapabilityName, entity?.domain)}
              control={
                <IconButton
                  label={t('library.actionFields.removeCommand', 'Remove this command')}
                  variant="danger"
                  size="small"
                  onClick={() => {
                    rows.removed(index);
                    onChange({
                      ...action,
                      commands: action.commands.filter((unused, at) => at !== index),
                    });
                  }}
                >
                  <AppIcon id="x" size={13} />
                </IconButton>
              }
            />
            {fields}
          </div>
        ) : (
          fields
        );
      })}
      {unused === undefined || action.commands.length >= MAX_COMMANDS_PER_BLOCK ? null : (
        <BlockAdd
          onClick={() => {
            rows.added();
            onChange({
              ...action,
              commands: [
                ...action.commands,
                { capability: unused.capability, params: defaultParams(unused) },
              ],
            });
          }}
        >
          {t('library.actionFields.addCommand', 'Add a command')}
        </BlockAdd>
      )}
    </>
  );
}

/**
 * A colour written as a HEX code, beside its hue and saturation sliders: what a colour picker or
 * a design hands over. Brightness is the light's level, so `#800000` reads as the same red as
 * `#ff0000`.
 *
 * @param props - The colour and its change handler.
 * @param props.hue - The command's hue.
 * @param props.saturation - The command's saturation.
 * @param props.onChange - Called with the hue and saturation of a complete code.
 * @returns The field.
 */
function HexField(props: {
  readonly hue: number;
  readonly saturation: number;
  readonly onChange: (color: { hue: number; saturation: number }) => void;
}) {
  const { t } = useTranslation();

  const { hue, saturation, onChange } = props;
  const [typed, setTyped] = useState<string | null>(null);
  const hex = hsToHex(hue, saturation);
  const value = typed ?? hex;
  const isWrong = typed !== null && hexToHs(written(typed)) === null;

  return (
    <div className="flex items-start gap-2">
      <span
        aria-hidden="true"
        className="mt-6 size-7 shrink-0 rounded-field border border-border"
        // eslint-disable-next-line react/forbid-dom-props -- the colour typed, which is no token
        style={{ background: hsColor(hue, saturation) }}
      />
      <TextField
        label={t('library.actionFields.hex', 'HEX')}
        size="compact"
        className="font-mono"
        placeholder={t('library.actionFields.ff8800', '#ff8800')}
        spellCheck={false}
        autoComplete="off"
        value={value}
        error={
          isWrong
            ? t('library.actionFields.sixHexDigitsAs', 'Six hex digits, as #ff8800')
            : undefined
        }
        onChange={(event) => {
          const color = hexToHs(written(event.target.value));

          setTyped(event.target.value);

          if (color !== null) {
            onChange(color);
          }
        }}
        onBlur={() => {
          setTyped(null);
        }}
      />
    </div>
  );
}

/**
 * A HEX code as typed, with its # whether it was typed or not.
 *
 * @param text - What is in the field.
 * @returns The code, ready for {@link hexToHs}.
 */
function written(text: string): string {
  const trimmed = text.trim();

  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

/**
 * The Do of Set entity: which of the capability's commands, as the board's segmented row - Turn
 * on / Turn off / Toggle, Open / Close / Stop / Position / Tilt.
 *
 * @param props - The commands, the one chosen, and its change handler.
 * @param props.choices - The capability's commands.
 * @param props.chosen - The one the block sends.
 * @param props.isWide - Whether it is alone in its row, across the block.
 * @param props.onChange - Called with another.
 * @returns The field.
 */
function DoField(props: {
  readonly choices: readonly CommandChoice[];
  readonly chosen: CommandChoice;
  readonly isWide: boolean;
  readonly onChange: (choice: CommandChoice) => void;
}) {
  const { t } = useTranslation();

  const { choices, chosen, isWide, onChange } = props;
  const label = t('library.actionFields.do', 'Do');
  const options = choices.map((choice) => ({
    value: choice.command,
    label: doLabel(choice.command),
  }));

  /**
   * Picks a command by its name.
   *
   * @param command - The command.
   */
  const pick = (command: string): void => {
    const next = choices.find((choice) => choice.command === command);

    if (next !== undefined) {
      onChange(next);
    }
  };

  // One row as on the board; past what fits, the row scrolls rather than turning into a list.
  return (
    <div
      className={
        isWide ? 'flex min-w-0 flex-col gap-1.5 sm:col-span-2' : 'flex min-w-0 flex-col gap-1.5'
      }
    >
      <span className="text-caption font-medium text-foreground-muted">{label}</span>
      <div className="max-w-full overflow-x-auto">
        <Segmented
          label={label}
          size="compact"
          isFilled={isWide}
          options={options}
          value={chosen.command}
          onChange={pick}
        />
      </div>
    </div>
  );
}

/**
 * A command as the Do reads it: the verb alone, as the board writes it - "Position" for
 * `set_position`, "Volume" for `set_volume` - since the field already says what it sets.
 *
 * @param command - The command.
 * @returns How it reads.
 */
function doLabel(command: string): string {
  return command.startsWith('set_') ? commandLabel(command.slice(4)) : commandLabel(command);
}

/**
 * The fields of a command of a package's own entity type: its id and its arguments, as the
 * package's manifest lists them.
 *
 * @param props - The command body and its change handler.
 * @param props.params - The body: `{ command, args }`.
 * @param props.onChange - Called with it as it now stands.
 * @returns The fields.
 */
function CustomCommandFields(props: {
  readonly params: Readonly<Record<string, unknown>>;
  readonly onChange: (params: JsonObject) => void;
}) {
  const { t } = useTranslation();

  const { params, onChange } = props;
  const args = params['args'];

  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <TextField
        label={t('library.actionFields.commandId', 'Command')}
        size="compact"
        className="font-mono"
        placeholder={t('library.actionFields.commandIdExample', 'start_recording')}
        hint={t('library.actionFields.asItsPackageNames', 'As its package names it.')}
        value={typeof params['command'] === 'string' ? params['command'] : ''}
        onChange={(event) => {
          onChange({ ...(params as JsonObject), command: event.target.value });
        }}
      />
      <TextArea
        label={t('library.actionFields.arguments', 'Arguments')}
        className="font-mono text-mono-ui"
        hint={t('library.actionFields.jsonObjectOptional', 'A JSON object; empty for none.')}
        defaultValue={args === undefined ? '' : JSON.stringify(args, null, 2)}
        onBlur={(event) => {
          try {
            const parsed: unknown = JSON.parse(
              event.target.value === '' ? '{}' : event.target.value,
            );

            if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
              onChange({ ...(params as JsonObject), args: parsed as JsonObject });
            }
          } catch {
            // Left as typed: the save names what is wrong with it.
          }
        }}
      />
    </div>
  );
}

/** What the Command field calls each capability, as the board names them. */
const COMMAND_CAPABILITY_NAMES: Readonly<Partial<Record<CapabilityName, Message>>> = {
  on_off: defineMessage('library.actionFields.capability.power', 'Power'),
  color_hs: defineMessage('library.actionFields.capability.colour', 'Colour'),
  color_temp: defineMessage('library.actionFields.capability.white', 'White'),
  cover: defineMessage('library.actionFields.capability.cover', 'Cover'),
  lock: defineMessage('library.actionFields.capability.lock', 'Lock'),
  thermostat: defineMessage('library.actionFields.capability.thermostat', 'Thermostat'),
  media_player: defineMessage('library.actionFields.capability.media', 'Media'),
  select: defineMessage('library.actionFields.capability.select', 'Select'),
  vacuum: defineMessage('library.actionFields.capability.vacuum', 'Vacuum'),
  lawn_mower: defineMessage('library.actionFields.capability.mower', 'Mower'),
  camera: defineMessage('library.actionFields.capability.camera', 'Camera'),
  button: defineMessage('library.actionFields.capability.button', 'Button'),
  update: defineMessage('library.actionFields.capability.update', 'Update'),
  number: defineMessage('library.actionFields.capability.number', 'Number'),
  custom: defineMessage('library.actionFields.capability.custom', 'Custom'),
};

/**
 * A capability as the Command field names it: the board's words, a light's level its brightness.
 *
 * @param capability - The capability.
 * @param domain - The entity's domain.
 * @returns The name.
 */
function commandCapabilityLabel(capability: CapabilityName, domain: string | undefined): string {
  const named = COMMAND_CAPABILITY_NAMES[capability];

  return named === undefined ? capabilityLabel(capability, domain) : text(named);
}

/** The colour each amount is drawn in on the board. */
const FILL_OF: Readonly<Record<string, 'accent' | 'warm' | 'violet' | 'cyan'>> = {
  level: 'warm',
  volume: 'violet',
  position: 'cyan',
  tilt: 'cyan',
};

/**
 * The control for one field of a command, by what kind of value it is, and by what the device
 * says of it: a select's options, a robot's rooms; numbers in {@link NumberFieldControl}.
 *
 * @param props - The field, its value and its change handler.
 * @param props.field - The field.
 * @param props.value - Its value in the command body.
 * @param props.hue - The command's hue, for a saturation slider's groove.
 * @param props.entity - The entity, or undefined while none is chosen.
 * @param props.onChange - Called with the new value; undefined to leave it out.
 * @returns The control.
 */
function CommandFieldControl(props: {
  readonly field: CommandField;
  readonly value: unknown;
  readonly hue: number;
  readonly entity: EntityView | undefined;
  readonly onChange: (value: JsonValue | undefined) => void;
}) {
  const { t } = useTranslation();

  const { field, value, hue, entity, onChange } = props;

  switch (field.kind) {
    case 'percent': {
      const number = typeof value === 'number' ? value : 0;

      return (
        <Slider
          look="bar"
          label={field.key === 'position' ? t('library.actionFields.open', 'Open') : field.label}
          caption={field.label}
          min={0}
          max={100}
          value={number}
          display={`${String(Math.round(number))}%`}
          fill={FILL_OF[field.key] ?? 'accent'}
          gradient={field.key === 'saturation' ? saturationGradient(hue) : undefined}
          icon={field.key === 'level' ? <AppIcon id="sun" size={14} /> : undefined}
          onChange={(next) => {
            onChange(Math.round(next));
          }}
        />
      );
    }
    case 'number': {
      return <NumberFieldControl field={field} value={value} entity={entity} onChange={onChange} />;
    }
    case 'enum': {
      const supported =
        field.key === 'mode' && entity !== undefined
          ? paramsOf(entity, 'thermostat')?.supportedModes
          : undefined;
      const options =
        supported === undefined
          ? (field.options ?? [])
          : (field.options ?? []).filter((option) => supported.some((mode) => mode === option));

      return options.length <= 5 ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-foreground-muted">{field.label}</span>
          <Segmented
            label={field.label}
            size="compact"
            options={options.map((option) => ({ value: option, label: humanise(option) }))}
            value={typeof value === 'string' ? value : (options[0] ?? '')}
            onChange={onChange}
          />
        </div>
      ) : (
        <SelectField
          label={field.label}
          size="compact"
          options={options.map((option) => ({ value: option, label: humanise(option) }))}
          value={typeof value === 'string' ? value : (options[0] ?? '')}
          onChange={onChange}
        />
      );
    }
    case 'boolean': {
      return (
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-foreground-muted">{field.label}</span>
          <Segmented
            label={field.label}
            size="compact"
            options={
              field.key === 'isMuted'
                ? [
                    { value: 'off', label: t('common.no', 'No') },
                    { value: 'on', label: t('common.yes', 'Yes') },
                  ]
                : [
                    { value: 'on', label: t('common.on', 'On') },
                    { value: 'off', label: t('common.off', 'Off') },
                  ]
            }
            value={value === true ? 'on' : 'off'}
            onChange={(next) => {
              onChange(next === 'on');
            }}
          />
        </div>
      );
    }
    case 'list': {
      const rooms =
        entity === undefined ? [] : (capabilityStateOf(entity, undefined).vacuum?.rooms ?? []);
      const chosen = Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === 'string')
        : [];

      // A robot's rooms are picked from its map; without a map they are typed.
      if (field.key === 'rooms' && rooms.length > 0) {
        return (
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-caption font-medium text-foreground-muted">{field.label}</span>
            <ChoiceChips
              hasCheck
              label={field.label}
              options={rooms.map((room) => ({ value: room.id, label: room.name }))}
              value={chosen}
              onChange={onChange}
            />
          </div>
        );
      }

      return (
        <TextField
          label={field.label}
          size="compact"
          hint={t('library.actionFields.separatedByCommas', 'Separated by commas.')}
          value={chosen.join(', ')}
          onChange={(event) => {
            onChange(
              event.target.value
                .split(',')
                .map((entry) => entry.trim())
                .filter((entry) => entry !== ''),
            );
          }}
        />
      );
    }
    case 'text': {
      const options =
        field.key === 'option' && entity !== undefined
          ? (paramsOf(entity, 'select')?.options ?? [])
          : [];
      const current = typeof value === 'string' ? value : '';

      if (options.length > 0) {
        const choices = options.map((option) => ({ value: option.value, label: option.label }));

        return choices.length <= 5 ? (
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-caption font-medium text-foreground-muted">{field.label}</span>
            <Segmented
              label={field.label}
              size="compact"
              options={choices}
              value={current}
              onChange={onChange}
            />
          </div>
        ) : (
          <SelectField
            label={field.label}
            size="compact"
            options={[
              ...(choices.some((choice) => choice.value === current)
                ? []
                : [{ value: current, label: current === '' ? '…' : current }]),
              ...choices,
            ]}
            value={current}
            onChange={onChange}
          />
        );
      }

      return (
        <TextField
          label={
            field.isOptional
              ? t('library.actionFields.optionalField', '{{label}} (optional)', {
                  label: field.label,
                })
              : field.label
          }
          size="compact"
          // A lock's code, and a text the device keeps as a password, are secrets on the screen
          // as anywhere else.
          type={
            field.key === 'code' ||
            (field.key === 'value' && entity !== undefined && isPasswordText(entity))
              ? 'password'
              : 'text'
          }
          autoComplete="off"
          value={current}
          onChange={(event) => {
            onChange(
              event.target.value === '' && field.isOptional ? undefined : event.target.value,
            );
          }}
        />
      );
    }
  }
}

/**
 * A number of a command: a colour temperature or a hue as their scales, a thermostat's target as
 * a stepper within its range, a number setting as a bar within its limits, anything else typed.
 *
 * @param props - The field, its value, the entity and its change handler.
 * @param props.field - The field.
 * @param props.value - Its value in the command body.
 * @param props.entity - The entity, or undefined while none is chosen.
 * @param props.onChange - Called with the new value; undefined to leave it out.
 * @returns The control.
 */
function NumberFieldControl(props: {
  readonly field: CommandField;
  readonly value: unknown;
  readonly entity: EntityView | undefined;
  readonly onChange: (value: JsonValue | undefined) => void;
}) {
  const { field, value, entity, onChange } = props;
  const number = typeof value === 'number' ? value : undefined;

  if (field.key === 'mireds') {
    const kelvin = kelvinRangeOf(entity);
    const shown =
      number === undefined
        ? kelvin.min
        : Math.min(kelvin.max, Math.max(kelvin.min, miredsToKelvin(number)));

    return (
      <Slider
        look="bar"
        label={translate('library.actionFields.white', 'White')}
        caption={field.label}
        min={kelvin.min}
        max={kelvin.max}
        step={50}
        value={shown}
        display={`${String(shown)} K`}
        gradient={warmthGradient(kelvin.min, kelvin.max)}
        onChange={(next) => {
          onChange(kelvinToMireds(next));
        }}
      />
    );
  }

  if (field.key === 'hue') {
    return (
      <Slider
        look="bar"
        label={field.label}
        min={0}
        max={360}
        value={number ?? 0}
        display={`${String(Math.round(number ?? 0))}°`}
        gradient={hueGradient()}
        onChange={(next) => {
          onChange(Math.round(next));
        }}
      />
    );
  }

  if (field.key === 'temperature') {
    const range = entity === undefined ? null : paramsOf(entity, 'thermostat');
    const min = range?.minTemperature ?? 5;
    const max = range?.maxTemperature ?? 35;

    return (
      <Stepper
        size="field"
        label={field.label}
        min={min}
        max={max}
        step={range?.temperatureStep ?? 0.5}
        value={number ?? Math.min(max, Math.max(min, 21))}
        format={(next) => `${next.toFixed(1)} °C`}
        onChange={onChange}
      />
    );
  }

  const limits = field.key === 'value' && entity !== undefined ? paramsOf(entity, 'number') : null;

  if (limits !== null) {
    const shown = number ?? limits.min;
    const unit = entity?.unitOfMeasurement ?? null;

    return (
      <Slider
        look="bar"
        label={field.label}
        min={limits.min}
        max={limits.max}
        step={limits.step}
        value={shown}
        display={unit === null ? String(shown) : `${String(shown)} ${unit}`}
        onChange={onChange}
      />
    );
  }

  return (
    <TextField
      label={field.label}
      size="compact"
      type="number"
      className="font-mono"
      min={field.min}
      max={field.max}
      value={number === undefined ? '' : String(number)}
      onChange={(event) => {
        const typed = Number(event.target.value);

        onChange(
          event.target.value === '' && field.isOptional
            ? undefined
            : Number.isFinite(typed)
              ? typed
              : 0,
        );
      }}
    />
  );
}

/**
 * The fields of a package service: which package, which service, and what it is given.
 *
 * @param props - The action and its change handler.
 * @param props.action - The package service action.
 * @param props.onChange - Called with it as it now stands.
 * @returns The fields.
 */
function PackageServiceFields(props: {
  readonly action: Extract<AutomationAction, { type: 'package_service' }>;
  readonly onChange: (action: AutomationAction) => void;
}) {
  const { t } = useTranslation();

  const { action, onChange } = props;
  const house = useEditorHouse();
  const params = JSON.stringify(action.params, null, 2);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {house.packages.length === 0 ? (
          <TextField
            label={t('library.actionFields.package', 'Package')}
            size="compact"
            className="font-mono"
            placeholder={t('library.actionFields.nvr', 'nvr')}
            hint={t(
              'library.actionFields.noPackagesAreInstalled',
              'No packages are installed yet.',
            )}
            value={action.packageId}
            onChange={(event) => {
              onChange({ ...action, packageId: event.target.value });
            }}
          />
        ) : (
          <SelectField
            label={t('library.actionFields.package', 'Package')}
            size="compact"
            options={[
              ...(action.packageId === ''
                ? [
                    {
                      value: '',
                      label: t('library.actionFields.chooseAPackage', 'Choose a package…'),
                    },
                  ]
                : []),
              ...house.packages.map((entry) => ({ value: entry.id, label: entry.name })),
            ]}
            value={action.packageId}
            onChange={(packageId) => {
              onChange({ ...action, packageId });
            }}
          />
        )}
        <TextField
          label={t('library.actionFields.service', 'Service')}
          size="compact"
          className="font-mono"
          placeholder={t('library.actionFields.record', 'record')}
          hint={t('library.actionFields.nameThePackageGives', 'The name the package gives it.')}
          value={action.service}
          onChange={(event) => {
            onChange({ ...action, service: event.target.value });
          }}
        />
      </div>
      <TextArea
        label={t('library.actionFields.whatItIsGiven', 'What it is given')}
        className="font-mono text-mono-ui"
        hint={t(
          'library.actionFields.jsonObjectAsThe',
          "A JSON object, as the package's documentation describes it.",
        )}
        defaultValue={params}
        onBlur={(event) => {
          try {
            const parsed: unknown = JSON.parse(
              event.target.value === '' ? '{}' : event.target.value,
            );

            if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
              onChange({ ...action, params: parsed as JsonObject });
            }
          } catch {
            // Left as typed: the save names what is wrong with it.
          }
        }}
      />
    </>
  );
}
