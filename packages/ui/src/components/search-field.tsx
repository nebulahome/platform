/**
 * The search box every list in the interface has, in one shape.
 *
 * It was the same `TextField` copied onto five pages, each with its own width and nothing to
 * clear it with but the browser's own cross - which Firefox does not draw. Now there is one: a
 * magnifier in front so it reads as a search before anything is typed, a cross once something
 * has been, and Escape to clear it from the keyboard. What a list matches on is the list's
 * business; how the box behaves is this one's.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../lib/cn.js';
import { controlFace } from '../lib/control-face.js';
import { PHONE_QUERY } from '../lib/phone-query.js';

import { AppIcon } from './app-icon.js';
import { FieldShell } from './field-shell.js';
import { IconButton } from './icon-button.js';

/** What the box needs. */
export type SearchFieldProps = {
  /** What is typed. */
  readonly value: string;

  /** Called with what is typed now. */
  readonly onChange: (value: string) => void;

  /** What the box searches, as a hint inside it: "Search devices, entities…". */
  readonly placeholder: string;

  /** What it is called to a screen reader; "Search" unless said otherwise. */
  readonly label?: string;

  /** Anything extra for the outer element, such as a width. */
  readonly className?: string;

  /** A short note at the end of the box: how many results. */
  readonly trail?: string | undefined;

  /**
   * A button inside the pill, at its end: the page's main action beside what it searches (the
   * calendar's New event). The pill is then drawn round both, and lights while the box is typed in.
   */
  readonly action?: ReactNode;

  /** pill: on the page's ground (today). box: a field inside a dialog or panel. */
  readonly look?: 'pill' | 'box';

  /** Size for `look="box"`: `large` (44 px, default) or `medium` (38 px). */
  readonly size?: 'large' | 'medium';

  /**
   * Sticks to the top of the dialog body it is in while the list under it scrolls, with a short fade
   * under it. Only inside a `Modal layout="card"` body (its padding is what the offsets cancel).
   */
  readonly isSticky?: boolean;

  /** Takes the focus when it appears, or when the dialog it is in opens; not on a phone. */
  readonly isAutoFocused?: boolean;
};

/**
 * Gives a box the focus as it appears.
 *
 * A dialog is on the page before it opens, and opening it moves the focus to its first control -
 * unless one carries the `autofocus` attribute, which React does not write. So the attribute is
 * for the opening, and `focus` for a box that appears in a dialog already open. Not on a phone,
 * where the keyboard would cover what there is to choose from.
 *
 * @param element - The box, as it is mounted.
 */
function focusOnceShown(element: HTMLInputElement | null): void {
  if (element === null || globalThis.matchMedia(PHONE_QUERY).matches) {
    return;
  }

  element.setAttribute('autofocus', '');
  element.focus({ preventScroll: true });
}

/**
 * Renders the search box.
 *
 * @param props - See {@link SearchFieldProps}.
 * @returns The box.
 */
export function SearchField(props: SearchFieldProps) {
  const { t } = useTranslation();

  const {
    value,
    onChange,
    placeholder,
    label = t('library.searchField.search', 'Search'),
    className,
    trail,
    action,
    look = 'pill',
    size = 'large',
    isSticky = false,
    isAutoFocused = false,
  } = props;
  const isBox = look === 'box';

  const field = (
    <FieldShell
      label={label}
      isLabelHidden
      className={cn(isBox ? 'w-full' : 'w-44 lg:w-72', className)}
    >
      {(ids) => {
        const box = (
          <div className="relative min-w-0 grow">
            <AppIcon
              id="search"
              size={isBox ? 16 : 14}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-foreground-subtle"
            />
            <input
              ref={isAutoFocused ? focusOnceShown : undefined}
              id={ids.id}
              type="search"
              value={value}
              placeholder={placeholder}
              autoComplete="off"
              aria-describedby={ids.describedBy}
              className={cn(
                controlFace({ size: 'compact' }),
                // A search is a pill on the page's own ground, as tall as the buttons beside it. The
                // browser's own cross is hidden: this box draws one that every browser shows.
                'h-control rounded-pill bg-surface pr-8 pl-8.5 text-ui [&::-webkit-search-cancel-button]:appearance-none',
                // In a dialog or a panel: a field's box, its edge lit on focus without a halo.
                isBox &&
                  (size === 'medium'
                    ? 'h-control-field rounded-field bg-surface-raised pl-9.5 focus-visible:shadow-none'
                    : 'h-11 rounded-tile bg-surface-raised pl-9.5 focus-visible:shadow-none'),
                trail !== undefined && 'pr-28',
                // Inside the pill drawn round it and its action: the pill has the border and the light.
                action !== undefined &&
                  'h-full border-0 bg-transparent focus-visible:border-0 focus-visible:shadow-none',
              )}
              onChange={(event) => {
                onChange(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && value !== '') {
                  // Clearing is what Escape does here; a dialog around the box keeps its own.
                  event.stopPropagation();
                  onChange('');
                }
              }}
            />
            {trail === undefined ? null : (
              <span
                aria-live="polite"
                className="pointer-events-none absolute top-1/2 right-9 -translate-y-1/2 text-caption text-foreground-subtle"
              >
                {trail}
              </span>
            )}
            {value === '' ? null : (
              <IconButton
                size="small"
                label={t('library.searchField.clearTheSearch', 'Clear the search')}
                className="absolute top-1/2 right-1.5 size-6 -translate-y-1/2"
                onClick={() => {
                  onChange('');
                }}
              >
                <AppIcon id="x" size={12} />
              </IconButton>
            )}
          </div>
        );

        return action === undefined ? (
          box
        ) : (
          <div className="flex h-control items-center gap-1 rounded-pill border border-border-strong bg-surface pr-0.5 transition duration-150 has-[input:focus-visible]:border-primary has-[input:focus-visible]:shadow-focus">
            {box}
            {action}
          </div>
        );
      }}
    </FieldShell>
  );

  // The card body is padded inside an unpadded scroller: the negative margins cancel that padding
  // at rest, and the wrapper's own keeps the field where it was, stuck or not.
  return isSticky ? (
    <div className="sticky top-0 z-2 -mt-5.5 mr-[calc(var(--scrollbar-size)-1.5rem)] -ml-6 bg-surface pt-5.5 pr-[calc(1.5rem-var(--scrollbar-size))] pl-6 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-3.5 after:bg-gradient-to-b after:from-surface after:to-transparent after:content-['']">
      {field}
    </div>
  ) : (
    field
  );
}
