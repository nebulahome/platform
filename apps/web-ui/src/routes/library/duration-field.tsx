/**
 * A field that holds a duration, written as a person writes one: "2 min", "1 h 30 min", "90".
 *
 * Shows the value in its own words; while it is being typed in, holds what is typed, and takes it
 * when the field is left or Enter is pressed. Something that is not a duration is said so, and
 * the value stays what it was. With presets, a chevron at its right end opens the common ones.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, cn, controlFace, FieldShell, IconButton, Menu, TextField } from '@nebulahome/ui';

import { formatDuration, parseDuration } from '@/lib/duration';

/** What the field needs. */
export type DurationFieldProps = {
  readonly label: string;

  /** The duration, in milliseconds; null for none. */
  readonly value: number | null;

  /** Called with the new duration; null when the field was emptied and may be. */
  readonly onChange: (value: number | null) => void;

  /** Whether it may be left empty, which means none. */
  readonly isOptional?: boolean;

  /** The longest it may be. */
  readonly maxMs?: number;

  /** A line under it. */
  readonly hint?: string;

  /** The common durations, chosen from a menu at the field's end; `null` is None, when optional. */
  readonly presets?: readonly (number | null)[];
};

/**
 * Renders a duration field.
 *
 * @param props - See {@link DurationFieldProps}.
 * @returns The field.
 */
export function DurationField(props: DurationFieldProps) {
  const { t } = useTranslation();

  const { label, value, onChange, isOptional = false, maxMs, hint, presets } = props;
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);

  /** Takes what was typed, when it is a duration. */
  const commit = (): void => {
    if (typed === null) {
      return;
    }

    const text = typed.trim();

    setTyped(null);

    if (text === '' && isOptional) {
      setError(undefined);
      onChange(null);

      return;
    }

    const parsed = parseDuration(text);

    if (parsed === null) {
      setError(t('automation.durationField.writeItAs30', 'Write it as 30 s, 2 min or 1 h 30 min.'));

      return;
    }

    if (maxMs !== undefined && parsed > maxMs) {
      setError(
        t('automation.durationField.atMostMaxms', 'At most {{maxMs}}.', {
          maxMs: formatDuration(maxMs),
        }),
      );

      return;
    }

    setError(undefined);
    onChange(parsed);
  };

  const shown = typed ?? (value === null ? '' : formatDuration(value));

  if (presets !== undefined) {
    return (
      <FieldShell label={label} hint={hint} error={error}>
        {(ids) => (
          <span className="relative flex">
            <input
              id={ids.id}
              aria-invalid={ids.isInvalid}
              aria-describedby={ids.describedBy}
              className={cn(
                controlFace({ size: 'compact', isInvalid: ids.isInvalid }),
                'pr-12 font-mono',
              )}
              value={shown}
              placeholder={isOptional ? t('automation.durationField.n0S', '0 s') : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  commit();
                }
              }}
            />
            <Menu
              align="end"
              className="absolute inset-y-0 right-0 flex"
              items={presets
                .filter((preset) => preset !== null || isOptional)
                .map((preset) => ({
                  label:
                    preset === null
                      ? t('automation.durationField.none', 'None')
                      : formatDuration(preset),
                  isChosen: preset === value,
                  /** Takes the preset as the duration. */
                  onSelect: () => {
                    setTyped(null);
                    setError(undefined);
                    onChange(preset);
                  },
                }))}
              trigger={(state) => (
                <span className="flex items-center border-l border-border">
                  <IconButton
                    ref={state.buttonRef}
                    label={t('automation.durationField.common', 'Common durations')}
                    aria-expanded={state.isOpen}
                    className="mx-1 w-8"
                    onClick={state.toggle}
                  >
                    <AppIcon
                      id="chevron-down"
                      size={14}
                      className={cn(
                        'transition-transform',
                        state.isOpen ? 'rotate-180' : undefined,
                      )}
                    />
                  </IconButton>
                </span>
              )}
            />
          </span>
        )}
      </FieldShell>
    );
  }

  return (
    <TextField
      label={label}
      size="compact"
      className="font-mono"
      value={shown}
      placeholder={isOptional ? t('automation.durationField.n0S', '0 s') : undefined}
      error={error}
      hint={hint}
      onChange={(event) => {
        setTyped(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        }
      }}
    />
  );
}
