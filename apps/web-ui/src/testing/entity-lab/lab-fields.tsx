/**
 * The labs' controls for an entity: its capabilities as switches, and each capability's params and
 * state as fields picked by what their schema holds. Shared by the entity lab and the automation
 * blocks lab (development only).
 */
import type { ReactNode } from 'react';

import { DOMAIN_CAPABILITIES } from '@nebulahome/contracts';
import { AppIcon, cn, Switch } from '@nebulahome/ui';

import {
  withCapability,
  withOneOf,
  type LabRow,
  type LabValues,
} from '@/testing/entity-lab/lab-model';
import { firstValue, sampleItem } from '@/testing/entity-lab/sample';
import { capabilityFields, type SchemaField } from '@/testing/entity-lab/schema-fields';
/** A small input's look. */
export const INPUT =
  'h-7.5 min-w-0 rounded-chip border border-border-strong bg-surface-raised px-2 text-caption text-foreground transition-colors hover:border-foreground-subtle focus:border-primary focus:outline-none';

/** What a field's control needs. */
type FieldControlProps = {
  readonly field: SchemaField;
  readonly value: unknown;
  readonly onChange: (value: unknown) => void;
};

/**
 * One field's control, picked by what its schema says it holds.
 *
 * @param props - See {@link FieldControlProps}.
 * @returns The control.
 */
function FieldControl(props: FieldControlProps) {
  const { field, value, onChange } = props;
  const kind = field.kind;

  switch (kind.type) {
    case 'boolean': {
      return <Switch label={field.key} size="small" isOn={value === true} onChange={onChange} />;
    }
    case 'enum': {
      return (
        <select
          className={INPUT}
          value={String(value)}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        >
          {kind.values.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    }
    case 'number': {
      const number = typeof value === 'number' ? value : 0;
      const hasRange = kind.min !== undefined && kind.max !== undefined;

      return (
        <span className="flex min-w-0 items-center gap-2">
          {hasRange ? (
            <input
              type="range"
              min={kind.min}
              max={kind.max}
              step={kind.isInt ? 1 : ((kind.max ?? 1) - (kind.min ?? 0)) / 200}
              value={number}
              onChange={(event) => {
                onChange(Number(event.target.value));
              }}
              className="w-24 accent-primary"
            />
          ) : null}
          <input
            type="number"
            className={cn(INPUT, 'w-18 text-right tabular')}
            value={Number(number.toFixed(3))}
            onChange={(event) => {
              onChange(Number(event.target.value));
            }}
          />
        </span>
      );
    }
    case 'string': {
      return (
        <input
          className={cn(INPUT, 'w-40')}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      );
    }
    case 'enum-list': {
      const chosen = Array.isArray(value) ? (value as string[]) : [];

      return (
        <span className="flex flex-wrap justify-end gap-1">
          {kind.values.map((option) => {
            const isOn = chosen.includes(option);

            return (
              <button
                key={option}
                type="button"
                onClick={() => {
                  onChange(
                    isOn
                      ? chosen.filter((each) => each !== option)
                      : kind.values.filter((each) => each === option || chosen.includes(each)),
                  );
                }}
                className={cn(
                  'press h-6 cursor-pointer rounded-pill border px-2 font-mono text-[11px] transition-colors',
                  isOn
                    ? 'border-primary/50 bg-primary/12 text-primary'
                    : 'border-border-strong text-foreground-subtle hover:text-foreground',
                )}
              >
                {option}
              </button>
            );
          })}
        </span>
      );
    }
    case 'list': {
      const list = Array.isArray(value) ? (value as unknown[]) : [];
      /**
       * Grows or shrinks the list, keeping the members it has.
       *
       * @param length - How many it should hold.
       */
      const resize = (length: number): void => {
        const size = Math.min(kind.maxItems, Math.max(0, length));

        onChange(
          [...Array.from({ length: size }).keys()].map(
            (index) => list[index] ?? sampleItem(kind.item, index),
          ),
        );
      };

      return (
        <span className="flex items-center rounded-chip border border-border-strong bg-surface-raised">
          <button
            type="button"
            aria-label={`Fewer ${field.key}`}
            className="press flex size-7 cursor-pointer items-center justify-center text-foreground-muted hover:text-foreground"
            onClick={() => {
              resize(list.length - 1);
            }}
          >
            <AppIcon id="minus" size={13} />
          </button>
          <span className="w-7 text-center font-mono text-caption tabular">{list.length}</span>
          <button
            type="button"
            aria-label={`More ${field.key}`}
            className="press flex size-7 cursor-pointer items-center justify-center text-foreground-muted hover:text-foreground"
            onClick={() => {
              resize(list.length + 1);
            }}
          >
            <AppIcon id="plus" size={13} />
          </button>
        </span>
      );
    }
    case 'json': {
      return (
        <input
          // Read again whenever the value changes from elsewhere: a command answered.
          key={JSON.stringify(value ?? {})}
          className={cn(INPUT, 'w-40 font-mono')}
          defaultValue={JSON.stringify(value ?? {})}
          onBlur={(event) => {
            try {
              onChange(JSON.parse(event.target.value));
            } catch {
              // Left as it was until it reads.
            }
          }}
        />
      );
    }
  }
}

/** What a group of fields needs. */
type FieldGroupProps = {
  readonly title: string;
  readonly fields: readonly SchemaField[];
  readonly values: LabValues;
  readonly onChange: (values: LabValues) => void;
};

/**
 * A capability's params or state: one line per field, with a box for whether an optional one is
 * there and a "null" chip for a nullable one.
 *
 * @param props - See {@link FieldGroupProps}.
 * @returns The group, or nothing for a schema without fields.
 */
export function FieldGroup(props: FieldGroupProps) {
  const { title, fields, values, onChange } = props;

  if (fields.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col">
      <span className="pb-1 font-mono text-[10px] tracking-[0.08em] text-foreground-subtle uppercase">
        {title}
      </span>
      {fields.map((field) => {
        const value = values[field.key];
        const isPresent = value !== undefined;
        const isOptional = !field.isRequired && !field.hasDefault;
        /**
         * Sets this field.
         *
         * @param next - Its value; undefined leaves it out.
         */
        const set = (next: unknown): void => {
          const others = Object.entries(values).filter(([key]) => key !== field.key);

          onChange(
            Object.fromEntries(next === undefined ? others : [...others, [field.key, next]]),
          );
        };

        return (
          <div
            key={field.key}
            className="flex min-h-9 items-center justify-between gap-3 border-t border-border/60 py-1"
          >
            <label className="flex min-w-0 items-center gap-2">
              {isOptional ? (
                <input
                  type="checkbox"
                  className="size-3.5 shrink-0 accent-primary"
                  checked={isPresent}
                  onChange={(event) => {
                    set(event.target.checked ? firstValue(field) : undefined);
                  }}
                />
              ) : (
                <span
                  title={field.isRequired ? 'Required' : 'Has a default'}
                  className={cn(
                    'mx-1 size-1.5 shrink-0 rounded-full',
                    field.isRequired ? 'bg-primary' : 'bg-foreground-subtle',
                  )}
                />
              )}
              <span
                className={cn(
                  'truncate font-mono text-caption',
                  isPresent ? 'text-foreground' : 'text-foreground-subtle',
                )}
              >
                {field.key}
              </span>
            </label>
            {isPresent ? (
              <span className="flex min-w-0 items-center gap-2">
                {field.isNullable ? (
                  <button
                    type="button"
                    onClick={() => {
                      set(value === null ? (firstValue(field) ?? 'Sample') : null);
                    }}
                    className={cn(
                      'press h-6 cursor-pointer rounded-pill border px-2 font-mono text-[10px] transition-colors',
                      value === null
                        ? 'border-primary/50 bg-primary/12 text-primary'
                        : 'border-border-strong text-foreground-subtle hover:text-foreground',
                    )}
                  >
                    null
                  </button>
                ) : null}
                {value === null ? null : (
                  <FieldControl field={field} value={value} onChange={set} />
                )}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** What a card of the left column needs. */
type PanelProps = {
  readonly title: string;
  readonly aside?: string | undefined;
  readonly children: ReactNode;
};

/**
 * A card of the left column: its name in small capitals, then its lines.
 *
 * @param props - See {@link PanelProps}.
 * @returns The card.
 */
export function Panel(props: PanelProps) {
  return (
    <section className="flex flex-col gap-2 rounded-panel border border-border bg-surface p-4 shadow-edge">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-label tracking-[0.08em] text-foreground-muted uppercase">
          {props.title}
        </span>
        {props.aside === undefined ? null : (
          <span className="font-mono text-[10px] text-foreground-subtle">{props.aside}</span>
        )}
      </div>
      {props.children}
    </section>
  );
}

/** What the capability controls need. */
type LabCapabilitiesProps = {
  readonly row: LabRow;
  readonly onChange: (row: LabRow) => void;
};

/**
 * A row's capabilities as switches, then each declared one's params and state.
 *
 * @param props - See {@link LabCapabilitiesProps}.
 * @returns The controls.
 */
export function LabCapabilities(props: LabCapabilitiesProps) {
  const { row, onChange } = props;
  const { oneOf, may } = DOMAIN_CAPABILITIES[row.domain];

  return (
    <>
      {' '}
      <Panel title="Capabilities" aside={`${String(row.capabilities.length)} on`}>
        {[...oneOf, ...may].map((capability) => {
          const isOn = row.capabilities.includes(capability);
          const isOneOf = oneOf.includes(capability);

          return (
            <label
              key={capability}
              className="flex h-9 items-center justify-between gap-2 border-t border-border/60"
            >
              <span className="flex items-center gap-2 font-mono text-caption">
                {capability}
                <span
                  className={cn(
                    'rounded-chip border px-1.5 py-px text-[9px] tracking-[0.06em] uppercase',
                    isOneOf
                      ? 'border-primary/45 text-primary'
                      : 'border-foreground-muted/40 text-foreground-muted',
                  )}
                >
                  {isOneOf ? (oneOf.length > 1 ? 'One of' : 'Required') : 'Optional'}
                </span>
              </span>
              {isOneOf && oneOf.length === 1 ? (
                <Switch label={capability} size="small" isOn disabled onChange={() => undefined} />
              ) : isOneOf ? (
                <input
                  type="radio"
                  className="size-4 accent-primary"
                  checked={isOn}
                  onChange={() => {
                    onChange(withOneOf(row, capability));
                  }}
                />
              ) : (
                <Switch
                  label={capability}
                  size="small"
                  isOn={isOn}
                  onChange={(next) => {
                    onChange(withCapability(row, capability, next));
                  }}
                />
              )}
            </label>
          );
        })}
      </Panel>
      {row.capabilities.map((capability) => {
        const fields = capabilityFields(capability);

        return (
          <details
            key={capability}
            open
            className="group rounded-panel border border-border bg-surface shadow-edge"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4 font-mono text-caption text-foreground">
              {capability}
              <AppIcon
                id="chevron-down"
                size={15}
                className="text-foreground-subtle transition-transform group-open:rotate-180"
              />
            </summary>
            <div className="flex flex-col gap-3 px-4 pb-4">
              <FieldGroup
                title="Params"
                fields={fields.params}
                values={row.params[capability] ?? {}}
                onChange={(values) => {
                  onChange({ ...row, params: { ...row.params, [capability]: values } });
                }}
              />
              <FieldGroup
                title="State"
                fields={fields.state}
                values={row.state[capability] ?? {}}
                onChange={(values) => {
                  onChange({ ...row, state: { ...row.state, [capability]: values } });
                }}
              />
            </div>
          </details>
        );
      })}
    </>
  );
}
