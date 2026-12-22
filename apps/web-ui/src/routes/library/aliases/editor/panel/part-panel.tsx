/**
 * The panel of a value: where it comes from, setting it now, what it accepts, how it is shown, and
 * what it does. Everything but "Set it now" is part of what Save writes.
 */
import { useTranslation } from 'react-i18next';

import {
  aliasCodeExpectation,
  aliasExpressionNames,
  aliasScalarFromState,
  ALIAS_RULES_BY_KIND,
  ALIAS_SOURCES,
  ALIAS_SOURCES_BY_KIND,
  ENTITY_ID_PATTERN,
  evaluateAliasExpression,
  fitReturn,
  functionTemplate,
  type AliasBinding,
  type AliasPartConfig,
  type AliasPartDef,
  type CheckedFunction,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  CanvasPanelHead,
  CanvasPanelSection,
  Menu,
  PanelRow,
  Segmented,
  SelectField,
  StatusDot,
  TextField,
  type SelectOption,
} from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { runDayTime } from '@/lib/format-time';
import { runOutcome } from '@/lib/run-outcome';
import { canSet } from '@/library/alias-command';
import { withPart, withSource, type AliasDraft } from '@/library/alias-draft';
import { partLabel, sourceLabel, typeLabel, typeOf } from '@/library/alias-model';
import { whenIcon } from '@/library/alias-starts';
import { RULE_LABELS, SOURCE_NOTES } from '@/library/alias-words';
import { paramsOf } from '@/library/entity-control';
import { NO_READING, readingOf } from '@/library/entity-reading';
import { useLive } from '@/live/live-store';
import { useAliasActions } from '@/routes/library/aliases/editor/alias-actions';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';
import { actionTitle, goesTo, partIcon } from '@/routes/library/aliases/editor/flow/flow-face';
import { startItems } from '@/routes/library/aliases/editor/flow/flow-menu';
import { sayCopied } from '@/routes/library/aliases/editor/flow/flow-view';
import { LaneTile } from '@/routes/library/aliases/editor/flow/lane-tile';
import { PartValue } from '@/routes/library/aliases/editor/flow/part-value';
import { PartControl } from '@/routes/library/aliases/editor/panel/part-control';
import { AddRow, PartSettings } from '@/routes/library/aliases/editor/panel/part-settings';
import { DecimalsField } from '@/routes/library/decimals-field';
import { EntityFormulaInput } from '@/routes/library/entity-formula-input';
import { domainIcon } from '@/routes/library/targets/target-words';

/** A formula to show in an empty field: code, never translated. */
const FORMULA_EXAMPLE = 'avg(sensor.kitchen, sensor.hall)';

/** How tall the list of sources gets: all five, each with its note. */
const SOURCES_HEIGHT = 330;

/** What each piece of the panel needs. */
type PartPanelProps = { readonly part: string };

/** The icon of each source. */
const SOURCE_ICONS = {
  stored: 'database',
  entity: 'link-2',
  entities: 'layers',
  formula: 'square-function',
  code: 'braces',
} as const;

/**
 * A value and its configuration, as they are being written.
 *
 * @param part - Its key.
 * @returns Both, or null once it is gone.
 */
function usePart(
  part: string,
): { readonly def: AliasPartDef; readonly config: AliasPartConfig } | null {
  const { defs } = useAliasScope();
  const config = useAlias((state) => state.draft.parts[part]);
  const def = defs.find((each) => each.key === part);

  return def === undefined || config === undefined ? null : { def, config };
}

/**
 * The panel's head: what the value is and what it says now.
 *
 * @param props - See {@link PartPanelProps}.
 * @returns The head.
 */
export function PartPanelHead(props: PartPanelProps) {
  const { t } = useTranslation();
  const { detail, valueOf, reading } = useAliasScope();
  const select = useAlias((state) => state.select);
  const found = usePart(props.part);

  if (found === null) {
    return null;
  }

  const { def } = found;

  return (
    <CanvasPanelHead
      glyph={
        <LaneTile>
          <AppIcon id={partIcon(def)} size={18} />
        </LaneTile>
      }
      kind={typeLabel(typeOf(detail.alias.behavesAs))}
      title={partLabel(def)}
      aside={
        def.kind === 'picture' || def.kind === 'press' ? undefined : (
          <PartValue def={def} value={valueOf(def)} reading={reading} className="max-w-40" />
        )
      }
      closeLabel={t('editor.panel.close', 'Close (Esc)')}
      onClose={() => {
        select(null);
      }}
    />
  );
}

/**
 * The panel's body.
 *
 * @param props - See {@link PartPanelProps}.
 * @returns The sections.
 */
export function PartPanelBody(props: PartPanelProps) {
  const { part } = props;
  const { t } = useTranslation();
  const { detail, defs, entity, canWrite, canCode, canControl, check } = useAliasScope();
  const edit = useAlias((state) => state.edit);
  const found = usePart(part);

  if (found === null) {
    return null;
  }

  const { def, config } = found;
  const saved = detail.alias.parts[part];
  // One that follows a text its device lets be written sends it on.
  const isWritableText =
    def.capability === 'sensor_text' &&
    saved?.from === 'entity' &&
    entity !== undefined &&
    paramsOf(entity, 'sensor_text')?.canSet === true;
  /**
   * Writes the value's configuration back.
   *
   * @param next - The configuration.
   * @param field - The field being typed in, whose changes are one step for Undo.
   */
  const change = (next: AliasPartConfig, field?: string): void => {
    edit(
      (draft) => withPart(draft, part, () => next),
      field === undefined ? {} : { coalesce: `${part}:${field}` },
    );
  };
  const sources = ALIAS_SOURCES_BY_KIND[def.kind];

  return (
    <>
      <fieldset disabled={!canWrite} className="contents">
        <CanvasPanelSection look="plain" title={t('aliasEditor.input.title', 'Input')}>
          {sources.length === 1 ? null : (
            <SelectField
              label={t('aliasEditor.input.title', 'Input')}
              isLabelHidden
              tone="lane"
              disabled={!canWrite}
              listMaxHeight={SOURCES_HEIGHT}
              // Code only where it may be written, or where it is what the value comes from.
              options={ALIAS_SOURCES.filter(
                (source) =>
                  sources.includes(source) &&
                  (source !== 'code' || canCode || config.from === 'code'),
              ).map((source): SelectOption => ({
                value: source,
                label: sourceLabel(source),
                note: text(SOURCE_NOTES[source]),
                leading: <AppIcon id={SOURCE_ICONS[source]} size={15} />,
              }))}
              value={config.from}
              onChange={(value) => {
                const source = ALIAS_SOURCES.find((each) => each === value);

                if (source === undefined || source === config.from) {
                  return;
                }

                if (source !== 'code') {
                  change(withSource(def, config, source));

                  return;
                }

                // One that is there and fits, else a new one with the template of the value.
                const fitting = check.functions.find(
                  (fn) => fn.name === def.key && unfit(fn, def, config) === null,
                );
                const name =
                  fitting?.name ??
                  freeName(
                    def.key,
                    check.functions.map((fn) => fn.name),
                  );

                edit((draft) =>
                  withFunction(
                    withPart(draft, part, () => withSource(def, config, 'code', name)),
                    fitting === undefined ? { name, def, config } : null,
                  ),
                );
              }}
            />
          )}
          <SourceFields def={def} config={config} onChange={change} />
        </CanvasPanelSection>
      </fieldset>
      {saved !== undefined &&
      canControl &&
      (canSet(def, saved) || isWritableText) &&
      detail.alias.isEnabled ? (
        <CanvasPanelSection
          look="plain"
          title={t('aliasEditor.now.title', 'Set it now')}
          aside={t('aliasEditor.now.note', 'Acts at once')}
        >
          <Card radius="inner" className="overflow-hidden">
            <PartControl key={part} def={def} config={saved} />
          </Card>
        </CanvasPanelSection>
      ) : null}
      <fieldset disabled={!canWrite} className="contents">
        <PartSettings key={part} def={def} config={config} onChange={change} />
        {defs[0]?.key === part ? <DisplayFields /> : null}
      </fieldset>
      {def.kind === 'picture' || def.kind === 'rooms' ? null : (
        <ActionRows def={def} config={config} />
      )}
    </>
  );
}

/**
 * The panel's foot: its address, and taking it out.
 *
 * @param props - See {@link PartPanelProps}.
 * @returns The foot.
 */
export function PartPanelFoot(props: PartPanelProps) {
  const { t } = useTranslation();
  const { detail, canWrite } = useAliasScope();
  const actions = useAliasActions();
  const found = usePart(props.part);

  if (found === null) {
    return null;
  }

  const { def } = found;
  const address = `${detail.alias.entityId}.${def.key}`;

  return (
    <>
      <Button
        variant="ghost"
        size="compact"
        title={address}
        onClick={() => {
          sayCopied(address, t);
        }}
      >
        <AppIcon id="copy" size={14} />
        {t('aliasEditor.menu.copyId', 'Copy ID')}
      </Button>
      <span className="grow" />
      {def.isRequired || !canWrite ? null : (
        <Button
          variant="danger"
          size="compact"
          title={t('automationTree.panel.removeKey', 'Remove (Del)')}
          onClick={() => {
            actions.removePart(def);
          }}
        >
          <AppIcon id="trash-2" size={14} />
          {t('automationTree.menu.remove', 'Remove')}
        </Button>
      )}
    </>
  );
}

/**
 * A name no function has yet.
 *
 * @param wanted - The name wanted.
 * @param taken - The ones there are.
 * @returns It, or it with a number.
 */
function freeName(wanted: string, taken: readonly string[]): string {
  let name = wanted;

  for (let number = 2; taken.includes(name); number += 1) {
    name = `${wanted}_${String(number)}`;
  }

  return name;
}

/**
 * The draft with a new function at the end of its code, from the template of what it gives.
 *
 * @param draft - The draft.
 * @param fresh - The function to write; none when it is there already.
 * @param fresh.name - Its name.
 * @param fresh.def - The value it gives.
 * @param fresh.config - The value's configuration.
 * @returns The draft.
 */
function withFunction(
  draft: AliasDraft,
  fresh: {
    readonly name: string;
    readonly def: AliasPartDef;
    readonly config: AliasPartConfig;
  } | null,
): AliasDraft {
  if (fresh === null) {
    return draft;
  }

  const body = functionTemplate(fresh.name, aliasCodeExpectation(fresh.def, fresh.config));

  return {
    ...draft,
    code: draft.code.trim() === '' ? body : `${draft.code.replace(/\n*$/u, '')}\n\n\n${body}`,
  };
}

/**
 * Why a function cannot give a value, if it cannot.
 *
 * @param fn - The function.
 * @param def - The value.
 * @param config - Its configuration.
 * @returns What is in the way: its arguments, or a value it returns; null when it fits.
 */
function unfit(
  fn: CheckedFunction,
  def: AliasPartDef,
  config: AliasPartConfig,
): { readonly takes: number } | { readonly returns: string } | null {
  if (fn.params.length > 0) {
    return { takes: fn.params.length };
  }

  const expectation = aliasCodeExpectation(def, config);
  const misfit = fn.literalReturns.find(
    (value) => value !== null && !fitReturn(value, expectation).ok,
  );

  return misfit === undefined ? null : { returns: JSON.stringify(misfit) };
}

/** What the fields of a source need. */
type SourceFieldsProps = {
  readonly def: AliasPartDef;
  readonly config: AliasPartConfig;
  readonly onChange: (config: AliasPartConfig, field?: string) => void;
};

/**
 * What the chosen source needs.
 *
 * @param props - See {@link SourceFieldsProps}.
 * @returns Its fields; none for a stored value.
 */
function SourceFields(props: SourceFieldsProps) {
  const { def, config, onChange } = props;
  const { t } = useTranslation();
  const { reading, house } = useAliasScope();

  switch (config.from) {
    case 'stored': {
      return null;
    }
    case 'entity':
    case 'entities': {
      return <DeviceRows {...props} config={config} />;
    }
    case 'formula': {
      const names = namesIn(config.formula);
      const answer = evaluateAliasExpression(
        config.formula,
        new Map(
          names.map((name): [string, AliasBinding] => [
            name,
            aliasScalarFromState(house.stateOf(name)) ?? null,
          ]),
        ),
      );

      return (
        <>
          <EntityFormulaInput
            label={sourceLabel('formula')}
            value={config.formula}
            placeholder={FORMULA_EXAMPLE}
            onChange={(formula) => {
              onChange({ ...config, formula }, 'formula');
            }}
          />
          {names.length === 0 ? null : (
            <Card radius="inner" className="overflow-hidden">
              {names.map((name) => (
                <DeviceRow key={name} id={name} />
              ))}
              {answer.ok ? (
                <PanelRow
                  size="panel"
                  title={t('aliasEditor.formula.gives', 'It gives')}
                  control={
                    <PartValue
                      def={def}
                      value={answer.value}
                      reading={reading}
                      className="max-w-full text-ui"
                    />
                  }
                />
              ) : null}
            </Card>
          )}
        </>
      );
    }
    case 'code': {
      return <FunctionField {...props} config={config} />;
    }
  }
}

/**
 * The entities a formula names.
 *
 * @param formula - The formula.
 * @returns Their ids, each once; none while it does not read.
 */
function namesIn(formula: string): string[] {
  try {
    return [
      ...new Set(
        aliasExpressionNames(formula).map((name) => name.split('.').slice(0, 2).join('.')),
      ),
    ].filter((name) => ENTITY_ID_PATTERN.test(name));
  } catch {
    return [];
  }
}

/**
 * One thing a value follows, with what it says now.
 *
 * @param props - The thing.
 * @param props.id - Its address.
 * @param props.onRemove - Takes it out; none where it cannot be.
 * @param props.onChange - Chooses another in its place.
 * @returns The row.
 */
function DeviceRow(props: {
  readonly id: string;
  readonly onRemove?: () => void;
  readonly onChange?: () => void;
}) {
  const { id, onRemove, onChange } = props;
  const { t } = useTranslation();
  const { house } = useAliasScope();
  const live = useLive((state) => state.readings[id]);
  const entity = house.entityOf(id);
  const says = entity === undefined ? null : readingOf(entity, live);
  const name = entity?.name ?? id;

  return (
    <PanelRow
      size="panel"
      icon={<AppIcon id={entity === undefined ? 'triangle-alert' : domainIcon(entity.domain)} />}
      title={<span className={entity === undefined ? 'font-mono text-ui-sm' : ''}>{name}</span>}
      note={
        entity === undefined && !house.isPending
          ? t('aliasEditor.issue.gone', 'Not in this house')
          : undefined
      }
      control={
        <>
          <span className="truncate text-ui-sm text-foreground-muted">
            {says === null
              ? ''
              : says.isAvailable
                ? says.text === NO_READING
                  ? ''
                  : says.text
                : t('aliasEditor.issue.silent', 'Not answering')}
          </span>
          {onChange === undefined ? null : (
            <Button variant="bare" size="compact" onClick={onChange}>
              {t('aliasEditor.input.change', 'Change')}
            </Button>
          )}
        </>
      }
      onRemove={onRemove}
      removeLabel={t('aliasEditor.input.takeOut', 'Take {{name}} out', { name })}
    />
  );
}

/**
 * The things a value follows: the one, or several with how they are taken together.
 *
 * @param props - See {@link SourceFieldsProps}.
 * @returns The rows.
 */
function DeviceRows(
  props: SourceFieldsProps & {
    readonly config: Extract<AliasPartConfig, { from: 'entity' | 'entities' }>;
  },
) {
  const { def, config, onChange } = props;
  const { t } = useTranslation();
  const { chooseInput } = useAliasActions();
  const rules = ALIAS_RULES_BY_KIND[def.kind];
  const ruleOptions = rules.map((rule) => ({ value: rule, label: text(RULE_LABELS[rule]) }));

  if (config.from === 'entity') {
    return (
      <Card radius="inner" className="overflow-hidden">
        {config.entity === '' ? (
          <AddRow
            onPress={() => {
              chooseInput(def);
            }}
          >
            {t('aliasEditor.input.choose', 'Choose a device')}
          </AddRow>
        ) : (
          <DeviceRow
            id={config.entity}
            onChange={() => {
              chooseInput(def);
            }}
          />
        )}
      </Card>
    );
  }

  return (
    <>
      <Card radius="inner" className="overflow-hidden">
        {config.entities.map((id) => (
          <DeviceRow
            key={id}
            id={id}
            onRemove={() => {
              onChange({ ...config, entities: config.entities.filter((each) => each !== id) });
            }}
          />
        ))}
        <AddRow
          onPress={() => {
            chooseInput(def);
          }}
        >
          {config.entities.length === 0
            ? t('aliasEditor.input.chooseSeveral', 'Choose devices')
            : t('aliasEditor.input.addOrChange', 'Add or change')}
        </AddRow>
      </Card>
      {rules.length < 2 ? null : (
        <div className="flex flex-col gap-1.5">
          <span className="text-ui-sm text-foreground-muted">
            {t('aliasEditor.input.together', 'Together they show')}
          </span>
          <Segmented
            label={t('aliasEditor.input.together', 'Together they show')}
            size="compact"
            tone="lane"
            isFilled
            options={ruleOptions}
            value={config.rule}
            onChange={(value) => {
              const rule = rules.find((each) => each === value);

              if (rule !== undefined) {
                onChange({ ...config, rule });
              }
            }}
          />
        </div>
      )}
    </>
  );
}

/**
 * The function a value comes from, and the way to the code.
 *
 * @param props - See {@link SourceFieldsProps}.
 * @returns The field.
 */
function FunctionField(
  props: SourceFieldsProps & { readonly config: Extract<AliasPartConfig, { from: 'code' }> },
) {
  const { def, config, onChange } = props;
  const { t } = useTranslation();
  const { check, canCode } = useAliasScope();
  const { openCode } = useAliasActions();
  const isThere = check.functions.some((fn) => fn.name === config.function);
  /**
   * What a function gives, or why it cannot give this value.
   *
   * @param fn - The function.
   * @returns The words.
   */
  const noteOf = (fn: CheckedFunction): string => {
    const reason = unfit(fn, def, config);

    if (reason !== null) {
      return 'takes' in reason
        ? t('aliasEditor.code.takes', {
            count: reason.takes,
            defaultValue_one: 'Takes {{count}} argument: another function calls it',
            defaultValue_other: 'Takes {{count}} arguments: another function calls it',
          })
        : t('aliasEditor.code.misfit', 'Returns {{value}}, which this is never', {
            value: reason.returns,
          });
    }

    const literals = fn.literalReturns.filter((value) => value !== null);

    return literals.length === 0
      ? t('aliasEditor.code.worksOut', 'Returns a worked-out value')
      : t('aliasEditor.code.returns', 'Returns {{list}}', {
          list:
            literals
              .slice(0, 3)
              .map((value) => JSON.stringify(value))
              .join(', ') + (literals.length > 3 ? '…' : ''),
        });
  };

  return (
    <>
      <SelectField
        label={t('aliasEditor.code.function', 'Function')}
        isLabelHidden
        tone="lane"
        disabled={!canCode}
        listMaxHeight={SOURCES_HEIGHT}
        placeholder={`${config.function}()`}
        // One that takes arguments, or gives what this never is, is not offered.
        options={check.functions
          .filter((fn) => fn.name === config.function || unfit(fn, def, config) === null)
          .map((fn) => ({ value: fn.name, label: `${fn.name}()`, note: noteOf(fn) }))}
        value={isThere ? config.function : ''}
        onChange={(name) => {
          onChange({ ...config, function: name });
        }}
        {...(isThere
          ? {}
          : {
              error: t('aliasEditor.code.missing', 'There is no {{name}}() in the code yet', {
                name: config.function,
              }),
            })}
      />
      <Button
        variant="ghost"
        size="compact"
        className="self-start"
        onClick={() => {
          openCode(config.function);
        }}
      >
        <AppIcon id="braces" size={14} />
        {t('aliasEditor.input.openCode', 'Open the code')}
      </Button>
    </>
  );
}

/**
 * How a reading is shown: what kind of thing it is, its unit, its decimals.
 *
 * @returns The section, or nothing for a type without one.
 */
function DisplayFields() {
  const { t } = useTranslation();
  const { detail } = useAliasScope();
  const type = typeOf(detail.alias.behavesAs);
  const display = useAlias((state) => state.draft.display);
  const edit = useAlias((state) => state.edit);

  if (type.display === undefined) {
    return null;
  }

  /**
   * Changes how it is shown.
   *
   * @param change - What changes.
   * @param field - The field typed in.
   */
  const set = (change: Partial<AliasDraft['display']>, field?: string): void => {
    edit(
      (draft) => ({ ...draft, display: { ...draft.display, ...change } }),
      field === undefined ? {} : { coalesce: `display:${field}` },
    );
  };
  /**
   * A field's text, or null for an empty one.
   *
   * @param typed - As typed.
   * @returns The text.
   */
  const orNull = (typed: string): string | null => (typed.trim() === '' ? null : typed.trim());

  return (
    <CanvasPanelSection look="plain" title={t('aliasEditor.display.title', 'How it is shown')}>
      <TextField
        label={t('library.aliasPage.shownAs', 'Shown as')}
        size="compact"
        placeholder={
          type.display === 'numeric'
            ? t('library.aliasPage.shownAsNumeric', 'temperature')
            : t('library.aliasPage.shownAsBinary', 'window')
        }
        value={display.deviceClass ?? ''}
        hint={t('library.aliasPage.shownAsHint', 'A device class, such as temperature or door')}
        onChange={(event) => {
          set({ deviceClass: orNull(event.target.value) }, 'class');
        }}
      />
      {type.display === 'numeric' ? (
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('library.aliasPage.unit', 'Unit')}
            size="compact"
            placeholder={t('library.aliasPage.unitExample', '°C')}
            value={display.unit ?? ''}
            onChange={(event) => {
              set({ unit: orNull(event.target.value) }, 'unit');
            }}
          />
          <DecimalsField
            label={t('library.aliasPage.decimals', 'Decimals')}
            size="compact"
            autoLabel={t('library.aliasPage.auto', 'Auto')}
            value={display.precision}
            onChange={(precision) => {
              set({ precision });
            }}
          />
        </div>
      ) : null}
    </CanvasPanelSection>
  );
}

/**
 * What a value does: its actions, each the way into its tree, and one more.
 *
 * @param props - The value.
 * @param props.def - Which.
 * @param props.config - Its configuration.
 * @returns The section.
 */
function ActionRows(props: { readonly def: AliasPartDef; readonly config: AliasPartConfig }) {
  const { def, config } = props;
  const { t } = useTranslation();
  const { house, reading, lastRun, canWrite } = useAliasScope();
  const draft = useAlias((state) => state.draft);
  const actions = useAliasActions();
  const devices = goesTo(config, { house });
  const list = config.actions ?? [];
  const isKept = list.some((action) => action.when.kind === 'command' && action.when.isInstead);

  return (
    <CanvasPanelSection
      look="plain"
      title={t('aliasEditor.actions.title', 'Actions')}
      note={
        devices === null || isKept || !canSet(def, config)
          ? undefined
          : t(
              'aliasEditor.actions.alwaysSent',
              'A command always goes to {{devices}}. Actions run as well.',
              { devices },
            )
      }
    >
      <Card radius="inner" className="overflow-hidden">
        {list.map((action) => {
          const last = lastRun(def.key, action.id);
          const outcome = last === undefined ? null : runOutcome(last.result);
          const title = actionTitle(def, action, { draft, reading });

          return (
            <button
              key={action.id}
              type="button"
              className="flex min-h-14 w-full items-center gap-3 border-t border-border px-3.5 text-left transition-colors first:border-t-0 hover:bg-foreground/3 focus-visible:shadow-focus focus-visible:outline-none"
              onClick={() => {
                actions.openAction(def.key, action.id);
              }}
            >
              <AppIcon
                id={whenIcon(def, action.when)}
                size={16}
                className={action.isEnabled === false ? 'text-foreground-subtle' : 'text-cyan'}
              />
              <span className="flex min-w-0 grow flex-col">
                <span className="truncate text-ui text-foreground">{title}</span>
                <span className="truncate text-caption text-foreground-subtle">
                  {action.isEnabled === false
                    ? t('automationTree.tags.disabled', 'Disabled')
                    : outcome === null || last === undefined
                      ? t('aliasEditor.actions.never', 'Never ran')
                      : `${outcome.word} ${runDayTime(last.at)}`}
                </span>
              </span>
              {outcome === null ? null : (
                <StatusDot tone={outcome.tone} title={outcome.label} isBare />
              )}
              <AppIcon id="chevron-right" size={15} className="text-foreground-subtle" />
            </button>
          );
        })}
        {canWrite ? (
          <Menu
            width="wide"
            align="start"
            items={startItems(actions.startsOf(def), (start) => {
              const id = actions.addAction(def, start);

              if (id !== null) {
                actions.openAction(def.key, id, true);
              }
            })}
            trigger={({ isOpen, toggle, buttonRef }) => (
              <button
                ref={buttonRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                className="flex min-h-11 w-full items-center gap-2.5 border-t border-border px-3.5 text-left text-ui text-foreground-muted transition-colors first:border-t-0 hover:bg-foreground/3 hover:text-foreground focus-visible:shadow-focus focus-visible:outline-none"
                onClick={toggle}
              >
                <AppIcon id="plus" size={15} className="text-primary" />
                {t('aliasEditor.addAction', 'Add an action')}
              </button>
            )}
          />
        ) : null}
        {list.length === 0 && !canWrite ? (
          <p className="px-3.5 py-3 text-ui text-foreground-subtle">
            {t('aliasEditor.actions.none', 'It does nothing yet.')}
          </p>
        ) : null}
      </Card>
    </CanvasPanelSection>
  );
}
