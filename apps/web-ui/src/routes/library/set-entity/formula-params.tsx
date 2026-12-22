/**
 * The numbers of a command worked out by a formula as an alias's action runs, in place of a card's
 * own control: a card never sees a formula, which it would read as a number and write over.
 */
import { useTranslation } from 'react-i18next';

import { isParamFormula, type JsonObject } from '@nebulahome/contracts';

import { defineMessage, text, type Message } from '@/i18n/messages';
import { EntityFormulaInput } from '@/routes/library/entity-formula-input';

/** What the formulas of an action may read besides the house, and what one comes to now. */
export type FormulaScope = {
  readonly names: readonly string[];

  /** The answer with the values as they are now, in words; null when there is none. */
  readonly answer: (formula: string) => string | null;
};

/** What the numbers of a command with two are called. */
const FIELD_WORDS: Readonly<Record<string, Message>> = {
  hue: defineMessage('aliasEditor.formula.hue', 'Hue'),
  saturation: defineMessage('aliasEditor.formula.saturation', 'Saturation'),
  low: defineMessage('aliasEditor.formula.low', 'Low'),
  high: defineMessage('aliasEditor.formula.high', 'High'),
};

/**
 * The numbers of a command, plain or worked out: what a formula may stand for.
 *
 * @param params - The command body.
 * @returns Their names.
 */
export function numbersOf(params: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(params).filter(
    (key) => typeof params[key] === 'number' || isParamFormula(params[key]),
  );
}

/**
 * Whether a command has a number worked out by a formula.
 *
 * @param params - The command body.
 * @returns True when it has.
 */
export function isWorkedOut(params: Readonly<Record<string, unknown>>): boolean {
  return Object.values(params).some((value) => isParamFormula(value));
}

/**
 * A command with its numbers as formulas: each starts as the value set, the likeliest meaning, or
 * as the number it was where there is no such value.
 *
 * @param params - The command body.
 * @param names - What a formula may read.
 * @returns The body.
 */
export function withFormulas(
  params: Readonly<Record<string, unknown>>,
  names: readonly string[],
): JsonObject {
  const next: Record<string, unknown> = { ...params };

  for (const key of numbersOf(params)) {
    const value = next[key];

    if (typeof value === 'number') {
      const own = `value.${key}`;

      next[key] = {
        formula: names.includes(own) ? own : names.includes('value') ? 'value' : String(value),
      };
    }
  }

  return next as JsonObject;
}

/**
 * Renders a formula for each number of a command.
 *
 * @param props - The command, and where it goes.
 * @param props.label - What the command sets, when it has one number.
 * @param props.params - Its body.
 * @param props.scope - What a formula may read, and what it comes to.
 * @param props.onChange - Called with the body as it now stands, and the field typed in.
 * @returns The fields.
 */
export function FormulaParams(props: {
  readonly label: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly scope: FormulaScope;
  readonly onChange: (params: JsonObject, field: string) => void;
}) {
  const { label, params, scope, onChange } = props;
  const { t } = useTranslation();
  const fields = numbersOf(params);

  return (
    <div className="flex flex-col gap-3">
      {fields.map((field) => {
        const value = params[field];
        const formula = isParamFormula(value) ? value.formula : String(value);
        const words = FIELD_WORDS[field];
        const name = words === undefined ? label : text(words);
        const answer = scope.answer(formula);

        return (
          <div key={field} className="flex min-w-0 flex-col gap-1.5">
            {fields.length === 1 ? null : (
              <span className="text-ui-sm text-foreground-muted">{name}</span>
            )}
            <EntityFormulaInput
              label={name}
              value={formula}
              extraNames={scope.names}
              onChange={(next) => {
                onChange({ ...(params as JsonObject), [field]: { formula: next } }, field);
              }}
              aside={
                answer === null ? null : (
                  <span className="text-foreground-subtle">
                    {t('aliasEditor.formula.now', 'Now {{value}}', { value: answer })}
                  </span>
                )
              }
            />
          </div>
        );
      })}
    </div>
  );
}
