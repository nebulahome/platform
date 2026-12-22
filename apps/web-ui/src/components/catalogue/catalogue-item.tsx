/**
 * An item's own page inside an install dialog: on the left who it is and who publishes it, the one
 * thing to do, and its facts, which stay while the rest scrolls; on the right what it is, what it
 * works with and - before anything is downloaded - what installing it does. A container has its
 * settings there instead.
 *
 * On a phone the two are one column, and the action is the dialog's foot.
 */
import type { ReactNode } from 'react';

import type { CatalogueFact } from './catalogue-listing';

/** What the page needs. */
export type CatalogueItemProps = {
  /** The logo, or a monogram: 80px. */
  readonly logo: ReactNode;

  readonly name: string;

  /** Under the name: whether it is official, who publishes it. */
  readonly by: ReactNode;

  /** The one thing to do, and what is said of it. */
  readonly action: ReactNode;

  /** Whether the page draws the action itself, rather than the dialog's foot. */
  readonly isActionShown: boolean;

  readonly facts: readonly CatalogueFact[];

  /** What it is, in a paragraph. */
  readonly description: string | null;

  /** The rest: its models, what installing it does, its settings. */
  readonly children?: ReactNode;
};

/**
 * Renders an item's page.
 *
 * @param props - See {@link CatalogueItemProps}.
 * @returns The page.
 */
export function CatalogueItem(props: CatalogueItemProps) {
  const { logo, name, by, action, isActionShown, facts, description, children } = props;

  return (
    <div className="grid gap-x-7 gap-y-6 sm:grid-cols-[16rem_minmax(0,1fr)]">
      {/* As tall as what it holds, so it can stay in place beside a longer column. */}
      <div className="flex min-w-0 flex-col gap-5 sm:sticky sm:top-5.5 sm:self-start">
        <div className="flex flex-col gap-4 max-sm:flex-row max-sm:items-center">
          {logo}
          <div className="flex min-w-0 flex-col gap-1.5">
            <h3 className="text-display-sm font-semibold break-words text-foreground">{name}</h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ui-sm text-foreground-muted">
              {by}
            </div>
          </div>
        </div>

        {isActionShown ? action : null}

        {facts.length === 0 ? null : (
          <dl className="flex flex-col border-b border-border">
            {facts.map((fact) => (
              <div
                key={fact.label}
                className="flex min-h-11 items-center justify-between gap-3 border-t border-border py-2"
              >
                <dt className="text-ui-sm text-foreground-subtle">{fact.label}</dt>
                <dd className="flex min-w-0 flex-col items-end text-right">
                  <span className="flex items-center gap-1.5 text-ui-sm font-medium text-foreground tabular">
                    {fact.value}
                  </span>
                  {fact.note === undefined ? null : (
                    <span className="text-caption text-foreground-subtle">{fact.note}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {/* Its line runs from bar to bar: the body's own padding is cancelled, and kept inside. */}
      <div className="flex min-w-0 flex-col gap-7 sm:-my-5.5 sm:border-l sm:border-border sm:py-5.5 sm:pl-7">
        {description === null || description === '' ? null : (
          <p className="text-ui leading-relaxed text-foreground-muted">{description}</p>
        )}
        {children}
      </div>
    </div>
  );
}
