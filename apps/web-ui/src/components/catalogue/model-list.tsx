/**
 * The devices an integration works with: a handful simply shown; the usual dozens, or hundreds, as
 * a list to look one's own up in, the first few and then all of them, which scroll inside it.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Card, markMatch, ROW_LIST_MORE, SearchField, Section } from '@nebulahome/ui';

import { collator } from '@/i18n/formatters';
import { matchesQuery, queryWords } from '@/lib/search-text';

/** Up to this many are shown as they are. */
const FEW = 12;

/** How many of more than that are shown at first. */
const FIRST = 10;

/** What the list needs. */
export type ModelListProps = {
  /** What each is called. */
  readonly models: readonly string[];
};

/**
 * Renders the models.
 *
 * @param props - See {@link ModelListProps}.
 * @returns The list, under its heading.
 */
export function ModelList(props: ModelListProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [isWhole, setWhole] = useState(false);
  // As a person counts: 2PM before 10.
  const order = collator({ numeric: true, sensitivity: 'base' });
  const models = [...new Set(props.models)].sort((one, other) => order.compare(one, other));

  if (models.length <= FEW) {
    return (
      <Section title={t('catalogue.worksWith', 'Works with')}>
        <ul className="flex flex-wrap gap-1.5">
          {models.map((model) => (
            <li
              key={model}
              className="rounded-chip border border-border bg-surface-raised px-2.5 py-1 text-ui-sm text-foreground-muted"
            >
              {model}
            </li>
          ))}
        </ul>
      </Section>
    );
  }

  const query = search.trim();
  const found = models.filter((model) => matchesQuery([model], query));
  const shown = query === '' && !isWhole ? found.slice(0, FIRST) : found;

  return (
    <Section
      title={t('catalogue.worksWithModels', {
        count: models.length,
        defaultValue_one: 'Works with {{count}} model',
        defaultValue_other: 'Works with {{count}} models',
      })}
    >
      <Card className="flex flex-col overflow-hidden">
        <div className="p-2">
          <SearchField
            look="box"
            size="medium"
            label={t('catalogue.findYourModel', 'Find your model')}
            placeholder={t('catalogue.findYourModel', 'Find your model')}
            value={search}
            onChange={setSearch}
            trail={
              query === ''
                ? undefined
                : t('catalogue.modelsFound', '{{found}} of {{total}}', {
                    found: String(found.length),
                    total: String(models.length),
                  })
            }
          />
        </div>
        {found.length === 0 ? (
          <p className="border-t border-border px-5 py-4 text-ui-sm text-foreground-muted">
            {t('catalogue.noModel', 'None of the {{total}} models is called “{{query}}”.', {
              total: String(models.length),
              query,
            })}
          </p>
        ) : (
          // Rows as tall as their names: a clipped name has no height of its own, and rows left to
          // share the list's would squeeze to fit it.
          <ul className="grid max-h-80 scrollbar-stable auto-rows-max gap-x-6 overflow-y-auto border-t border-border py-2 pr-[calc(1.25rem-var(--scrollbar-size))] pl-5 sm:grid-cols-2">
            {shown.map((model) => (
              <li
                key={model}
                title={model}
                className="truncate py-1.5 text-ui-sm text-foreground-muted"
              >
                {markMatch(model, queryWords(query), 'bg-transparent font-medium text-primary')}
              </li>
            ))}
          </ul>
        )}
        {query === '' ? (
          <button
            type="button"
            aria-expanded={isWhole}
            className={`${ROW_LIST_MORE} px-5`}
            onClick={() => {
              setWhole(!isWhole);
            }}
          >
            {isWhole
              ? t('catalogue.fewerModels', 'Show fewer')
              : t('catalogue.allModels', {
                  count: models.length,
                  defaultValue_one: 'The {{count}} model',
                  defaultValue_other: 'All {{count}} models',
                })}
            <AppIcon id={isWhole ? 'chevron-up' : 'chevron-down'} size={14} />
          </button>
        ) : null}
      </Card>
    </Section>
  );
}
