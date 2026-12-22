/**
 * The panel of what starts an action: one choice, then only what that choice needs - the number it
 * crosses, the names it goes between, how long it must last - and, for a command, whether it still
 * goes to the devices the value follows.
 */
import { useTranslation } from 'react-i18next';

import {
  COMPARISON_OPERATORS,
  type AliasAction,
  type AliasActionWhen,
} from '@nebulahome/contracts';
import {
  AppIcon,
  BlockGlyph,
  Button,
  Card,
  CanvasPanelHead,
  CanvasPanelSection,
  PanelRow,
  SelectField,
  StatusDot,
  Switch,
  TextField,
  type SelectOption,
} from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { runDayTime } from '@/lib/format-time';
import { runOutcome } from '@/lib/run-outcome';
import { without } from '@/lib/without';
import { withAction } from '@/library/alias-draft';
import {
  COMPARISONS,
  namesOf,
  readOperator,
  startIdOf,
  whenIcon,
  whenWords,
  withStart,
  type AliasStart,
} from '@/library/alias-starts';
import { useOpenAction } from '@/routes/library/aliases/action/start-lanes';
import { useAliasActions } from '@/routes/library/aliases/editor/alias-actions';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';
import { goesTo } from '@/routes/library/aliases/editor/flow/flow-face';
import { NumberInput } from '@/routes/library/aliases/editor/panel/number-input';
import { AddRow } from '@/routes/library/aliases/editor/panel/part-settings';
import { DurationField } from '@/routes/library/duration-field';

/** How tall the list of starts gets. */
const STARTS_HEIGHT = 340;

/** How long a change must last when it is first asked to. */
const FIRST_HOLD_MS = 60_000;

/** The value From and To take for any. */
const ANY = '';

/**
 * The panel's head: what starts the action, whole.
 *
 * @returns The head.
 */
export function WhenPanelHead() {
  const { t } = useTranslation();
  const open = useOpenAction();
  const { reading } = useAliasScope();
  const select = useAlias((state) => state.select);
  const { parts, display } = useAlias((state) => state.draft);
  const config = parts[open?.def.key ?? ''];

  if (open === null || config === undefined) {
    return null;
  }

  const { def, action } = open;

  return (
    <CanvasPanelHead
      glyph={
        <BlockGlyph
          lane="when"
          size="large"
          glyph={<AppIcon id={whenIcon(def, action.when)} size={17} />}
        />
      }
      kind={t('automationTree.start.when', 'When')}
      title={whenWords(action.when, { def, config, display, reading })}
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
 * @returns The sections.
 */
export function WhenPanelBody() {
  const { t } = useTranslation();
  const open = useOpenAction();
  const { house, reading, canWrite, lastRun } = useAliasScope();
  const { startsOf } = useAliasActions();
  const { parts } = useAlias((state) => state.draft);
  const edit = useAlias((state) => state.edit);
  const config = parts[open?.def.key ?? ''];

  if (open === null || config === undefined) {
    return null;
  }

  const { def, action } = open;
  const { when } = action;
  const starts = startsOf(def);
  const chosen = startIdOf(def, when);
  const isListed = starts.some((start) => start.id === chosen);
  /**
   * Writes the action's When back.
   *
   * @param next - The When.
   * @param field - The field being typed in, whose changes are one step for Undo.
   */
  const change = (next: AliasActionWhen, field?: string): void => {
    edit(
      (draft) => withAction(draft, def.key, action.id, (each) => ({ ...each, when: next })),
      field === undefined ? {} : { coalesce: `when:${field}` },
    );
  };
  const groups = {
    set: t('aliasEditor.starts.someone', 'Someone sets it'),
    change: t('aliasEditor.starts.changes', 'Its value changes'),
  };
  const devices = goesTo(config, { house });
  const last = lastRun(def.key, action.id);
  const outcome = last === undefined ? null : runOutcome(last.result);

  return (
    <fieldset disabled={!canWrite} className="contents">
      <CanvasPanelSection
        look="plain"
        title={t('aliasEditor.when.title', 'It starts when')}
        note={
          when.kind === 'command'
            ? t(
                'aliasEditor.when.commandNote',
                'By you, a scene or an automation. It starts at once, even if the value is already that one.',
              )
            : t(
                'aliasEditor.when.changeNote',
                'Whatever the cause. It starts when the value is really another one.',
              )
        }
      >
        {isListed && starts.length === 1 ? (
          <span className="flex items-center gap-2.5 text-ui text-foreground">
            <AppIcon id={starts[0]?.icon ?? 'zap'} size={16} className="text-[var(--lane)]" />
            {starts[0]?.label}
          </span>
        ) : (
          <SelectField
            label={t('aliasEditor.when.title', 'It starts when')}
            isLabelHidden
            tone="lane"
            listMaxHeight={STARTS_HEIGHT}
            options={[
              ...starts.map((start): SelectOption => ({
                value: start.id,
                label: start.label,
                group: groups[start.group],
                leading: <AppIcon id={start.icon} size={15} />,
              })),
              // What a file holds and this list would not write: kept until another is picked.
              ...(isListed
                ? []
                : [
                    {
                      value: chosen,
                      label: whenWords(when, {
                        def,
                        config,
                        display: { deviceClass: null },
                        reading,
                      }),
                      group: groups[when.kind === 'command' ? 'set' : 'change'],
                      leading: <AppIcon id={whenIcon(def, when)} size={15} />,
                    },
                  ]),
            ]}
            value={chosen}
            onChange={(id) => {
              const start: AliasStart | undefined = starts.find((each) => each.id === id);

              if (start !== undefined && id !== chosen) {
                change(withStart(when, start));
              }
            }}
          />
        )}
        <WhenFields action={action} onChange={change} />
      </CanvasPanelSection>
      {when.kind === 'command' ? (
        <CanvasPanelSection
          look="plain"
          title={t('aliasEditor.when.command', 'The command itself')}
          note={
            devices !== null || def.kind === 'press'
              ? undefined
              : config.from === 'stored'
                ? t('aliasEditor.when.kept', 'The new value is kept, then the action runs.')
                : t(
                    'aliasEditor.when.workedOut',
                    'This value is worked out: a command does not change it, it only starts the action.',
                  )
          }
        >
          {devices === null ? null : (
            <Card radius="inner" className="overflow-hidden">
              <PanelRow
                size="panel"
                title={t('aliasEditor.when.sendToo', 'Send it to {{devices}} too', { devices })}
                note={t('aliasEditor.when.sendTooNote', 'Off: only this action runs')}
                control={
                  <Switch
                    label={t('aliasEditor.when.sendToo', 'Send it to {{devices}} too', {
                      devices,
                    })}
                    isOn={!when.isInstead}
                    onChange={(isSent) => {
                      change({ ...when, isInstead: !isSent });
                    }}
                  />
                }
              />
            </Card>
          )}
        </CanvasPanelSection>
      ) : null}
      <CanvasPanelSection
        look="plain"
        title={t('aliasEditor.when.lastRun', 'Last run')}
        note={t(
          'aliasEditor.when.limits',
          'A new start stops the one still running. Over 30 starts a minute are refused.',
        )}
      >
        <Card radius="inner" className="overflow-hidden">
          <PanelRow
            size="panel"
            title={
              last === undefined
                ? t('aliasEditor.actions.never', 'Never ran')
                : runDayTime(last.at, undefined, true)
            }
            {...(last?.error === null || last === undefined ? {} : { note: last.error })}
            control={
              outcome === null ? null : (
                <span className="flex items-center gap-2 text-ui-sm text-foreground-muted">
                  <StatusDot tone={outcome.tone} title={outcome.label} isBare />
                  {outcome.label}
                </span>
              )
            }
          />
        </Card>
      </CanvasPanelSection>
    </fieldset>
  );
}

/** What the fields under the choice need. */
type WhenFieldsProps = {
  readonly action: AliasAction;
  readonly onChange: (when: AliasActionWhen, field?: string) => void;
};

/**
 * What the start chosen needs, and nothing else.
 *
 * @param props - See {@link WhenFieldsProps}.
 * @returns The rows; none for a start that needs nothing.
 */
function WhenFields(props: WhenFieldsProps) {
  const { action, onChange } = props;
  const { t } = useTranslation();
  const open = useOpenAction();
  const { valueOf, reading } = useAliasScope();
  const { parts } = useAlias((state) => state.draft);
  const config = parts[open?.def.key ?? ''];

  if (open === null || config === undefined) {
    return null;
  }

  const { def } = open;
  const { when } = action;
  const isMireds = def.key === 'color_temp';
  const unit = isMireds ? 'K' : (def.unit ?? reading.unitOfMeasurement ?? undefined);
  /**
   * A number as it is typed and as it is kept: a white tone is typed in kelvin and kept in mireds.
   *
   * @param number - One.
   * @returns The other: the same sum both ways.
   */
  const turn = (number: number): number =>
    isMireds ? Math.round(1_000_000 / Math.max(1, number)) : number;

  if (when.kind === 'command') {
    if (def.kind !== 'number' || !/^(?:set_|seek$)/u.test(when.command)) {
      return null;
    }

    const { match, ...bare } = when;

    return (
      <Card radius="inner" className="overflow-hidden">
        {match === undefined ? (
          <AddRow
            onPress={() => {
              const now = valueOf(def);

              onChange({
                ...bare,
                match: { operator: 'gt', value: typeof now === 'number' ? Math.round(now) : 50 },
              });
            }}
          >
            {t('aliasEditor.when.onlySome', 'Only for some values')}
          </AddRow>
        ) : (
          <PanelRow
            size="panel"
            title={t('aliasEditor.when.only', 'Only')}
            control={
              <>
                <span className="w-32">
                  <SelectField
                    label={t('aliasEditor.when.comparison', 'Comparison')}
                    isLabelHidden
                    size="compact"
                    options={COMPARISON_OPERATORS.map((operator) => ({
                      value: operator,
                      label: text(COMPARISONS[operator]),
                    }))}
                    value={readOperator(def, match.operator)}
                    onChange={(value) => {
                      const operator = COMPARISON_OPERATORS.find((each) => each === value);

                      if (operator !== undefined) {
                        onChange({
                          ...bare,
                          match: { ...match, operator: readOperator(def, operator) },
                        });
                      }
                    }}
                  />
                </span>
                <NumberInput
                  label={t('aliasEditor.when.number', 'Number')}
                  value={turn(match.value)}
                  suffix={unit}
                  onChange={(value) => {
                    if (value !== undefined) {
                      onChange({ ...bare, match: { ...match, value: turn(value) } }, 'match');
                    }
                  }}
                />
              </>
            }
            onRemove={() => {
              onChange(bare);
            }}
            removeLabel={t('aliasEditor.when.anyValue', 'For any value')}
          />
        )}
      </Card>
    );
  }

  const { change } = when;
  const names = namesOf(def, config);
  const isAny = startIdOf(def, when) === 'any';

  if (isAny) {
    return null;
  }

  return (
    <Card radius="inner" className="overflow-hidden">
      {change.kind === 'numeric' ? (
        <PanelRow
          size="panel"
          title={t('aliasEditor.when.number', 'Number')}
          control={
            <NumberInput
              label={t('aliasEditor.when.number', 'Number')}
              value={turn(change.value)}
              suffix={unit}
              onChange={(value) => {
                if (value !== undefined) {
                  onChange({ ...when, change: { ...change, value: turn(value) } }, 'value');
                }
              }}
            />
          }
        />
      ) : names !== null ? (
        (['from', 'to'] as const).map((end) => {
          const label =
            end === 'from' ? t('aliasEditor.when.from', 'From') : t('aliasEditor.when.to', 'To');

          return (
            <PanelRow
              key={end}
              size="panel"
              title={label}
              control={
                <span className="w-44">
                  <SelectField
                    label={label}
                    isLabelHidden
                    size="compact"
                    options={[{ value: ANY, label: t('aliasEditor.when.any', 'Any') }, ...names]}
                    value={change[end] ?? ANY}
                    onChange={(value) => {
                      const next: typeof change =
                        value === ANY ? without(change, end) : { ...change, [end]: value };
                      const { forMs, ...bare } = when;

                      // Without a value to hold, there is nothing that can last.
                      onChange({
                        ...bare,
                        change: next,
                        ...(forMs === undefined || (next.to ?? null) === null ? {} : { forMs }),
                      });
                    }}
                  />
                </span>
              }
            />
          );
        })
      ) : def.kind === 'text' ? (
        <div className="p-2.5">
          <TextField
            label={t('aliasEditor.when.text', 'Text')}
            size="compact"
            value={change.to ?? ''}
            onChange={(event) => {
              onChange({ ...when, change: { ...change, to: event.target.value } }, 'to');
            }}
          />
        </div>
      ) : null}
      {change.kind === 'state' && (change.to ?? null) === null ? null : when.forMs === undefined ||
        when.forMs === null ? (
        <AddRow
          onPress={() => {
            onChange({ ...when, forMs: FIRST_HOLD_MS });
          }}
        >
          {t('aliasEditor.when.onlyLasting', 'Only if it lasts')}
        </AddRow>
      ) : (
        <PanelRow
          size="panel"
          title={t('aliasEditor.when.atLeast', 'For at least')}
          control={
            <span className="w-40">
              <DurationField
                label={t('aliasEditor.when.atLeast', 'For at least')}
                isLabelHidden
                size="compact"
                value={when.forMs}
                onChange={(forMs) => {
                  if (forMs !== null) {
                    onChange({ ...when, forMs }, 'for');
                  }
                }}
              />
            </span>
          }
          onRemove={() => {
            onChange(without(when, 'forMs'));
          }}
          removeLabel={t('aliasEditor.when.atOnce', 'As soon as it changes')}
        />
      )}
    </Card>
  );
}

/**
 * The panel's foot: taking the action out, which goes back to the alias.
 *
 * @returns The foot.
 */
export function WhenPanelFoot() {
  const { t } = useTranslation();
  const open = useOpenAction();
  const { removeAction } = useAliasActions();

  if (open === null) {
    return null;
  }

  return (
    <>
      <span className="grow" />
      <Button
        variant="danger"
        size="compact"
        onClick={() => {
          removeAction(open.def, open.action.id);
        }}
      >
        <AppIcon id="trash-2" size={14} />
        {t('aliasEditor.action.remove', 'Remove the action')}
      </Button>
    </>
  );
}
