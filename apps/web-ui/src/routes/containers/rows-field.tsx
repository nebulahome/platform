/**
 * A part of a form that is a list of rows to add to and take from: the ports of a container, its
 * folders, its variables. The heading and its note, the button that adds one, and the rows, each
 * with what takes it away. The labels stand over the first row only.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, cn, IconButton, Section } from '@nebulahome/ui';

import { rowKey } from '@/containers/install-form';

/** What the list needs. */
export type RowsFieldProps<T extends { readonly key: string }> = {
  readonly title: string;

  /** A line under the heading: what the rows mean, or what having none does. */
  readonly note?: string | undefined;

  readonly rows: readonly T[];

  /** Makes a new row, given its key. */
  readonly blank: (key: string) => NoInfer<T>;

  /** What the add and the remove buttons do: "Add port", "Remove the port". */
  readonly addLabel: string;
  readonly removeLabel: string;

  /** How many there may be. */
  readonly max?: number;

  /** The columns of a row's fields, before the button that removes it. */
  readonly columns: string;

  /** Called with the rows as they become. */
  readonly onChange: (rows: T[]) => void;

  /**
   * Draws a row's fields.
   *
   * @param row - The row.
   * @param index - Its place: its labels are hidden past the first, its errors found by it.
   * @param change - Changes some of its fields.
   */
  readonly children: (
    row: T,
    index: number,
    change: (fields: Partial<Omit<T, 'key'>>) => void,
  ) => ReactNode;
};

/**
 * Renders the list.
 *
 * @param props - See {@link RowsFieldProps}.
 * @returns The section.
 */
export function RowsField<T extends { readonly key: string }>(props: RowsFieldProps<T>) {
  const { t } = useTranslation();
  const {
    title,
    note,
    rows,
    blank,
    addLabel,
    removeLabel,
    max = Number.POSITIVE_INFINITY,
    columns,
    onChange,
    children,
  } = props;

  return (
    <Section
      title={title}
      {...(note === undefined ? {} : { note })}
      {...(rows.length >= max
        ? {}
        : {
            actions: (
              <Button
                variant="ghost"
                size="compact"
                aria-label={addLabel}
                onClick={() => {
                  onChange([...rows, blank(rowKey())]);
                }}
              >
                <AppIcon id="plus" size={14} />
                {t('common.add', 'Add')}
              </Button>
            ),
          })}
    >
      {rows.map((row, index) => (
        <div key={row.key} className="flex items-end gap-2">
          <div className={cn('grid min-w-0 grow items-end gap-2', columns)}>
            {children(row, index, (fields) => {
              onChange(rows.map((each) => (each.key === row.key ? { ...each, ...fields } : each)));
            })}
          </div>
          <IconButton
            label={removeLabel}
            size="medium"
            onClick={() => {
              onChange(rows.filter((each) => each.key !== row.key));
            }}
          >
            <AppIcon id="x" size={15} />
          </IconButton>
        </div>
      ))}
    </Section>
  );
}
