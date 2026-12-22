/**
 * The place of something being read: the Nebula mark turning where the content will be.
 *
 * The one way the interface waits (RULES.md 15.8): a page, a tab, a dialog's body, a card, a row.
 * One at a time in a view: a page whose parts are read apart waits once. For a command under way,
 * a button pressed or a device answering, it is `Spinner` instead.
 *
 * Nothing shows for the first moment, so what answers quickly does not flash; a screen reader is
 * told no sooner. A wait that follows another, a page's code and then its data, takes over at
 * once, so the mark does not go out and come back.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../lib/cn.js';

import { Logo } from './logo.js';

/** How long a wait shows nothing, in milliseconds: the delay of `--animate-loading-in`. */
export const LOADING_DELAY_MS = 200;

/** How long after a mark has gone the next one still counts as the same wait, in milliseconds. */
const SAME_WAIT_MS = 300;

/** How large the mark is, and how it sits in its place. */
const SIZES = {
  page: { mark: 44, place: 'flex min-h-80 grow flex-col items-center justify-center gap-4' },
  panel: { mark: 28, place: 'flex flex-col items-center justify-center gap-3 py-10' },
  // The smallest whose ring is a whole pixel wide: under 18 it greys out as it turns.
  line: { mark: 18, place: 'inline-flex items-center gap-2' },
} as const;

/** What a wait stands in for. */
type LoadingSize = keyof typeof SIZES;

/** A mark on the page, and when it shows. */
type Mark = { readonly size: LoadingSize; readonly shownAt: number };

/** The marks on the page now. */
const marks = new Set<Mark>();

/** When a mark of each size that somebody could see last went. */
const goneAt = new Map<LoadingSize, number>();

/**
 * Whether somebody is looking at a mark in the same kind of place, or was a moment ago. Of the same
 * size only: a card that waits long is no reason for a page to show its mark at once.
 *
 * @param size - The place of the next one.
 * @returns True when the next one should show at once.
 */
function isWaitGoingOn(size: LoadingSize): boolean {
  const now = performance.now();

  return (
    now - (goneAt.get(size) ?? Number.NEGATIVE_INFINITY) < SAME_WAIT_MS ||
    [...marks].some((mark) => mark.size === size && mark.shownAt <= now)
  );
}

/** What a wait needs. */
export type LoadingProps = {
  /**
   * What it stands in for: the content of a page, of a panel (a tab, a card, a dialog's body), or
   * of one line.
   */
  readonly size?: LoadingSize;

  /**
   * What is being read, when that is worth knowing: "Asking Docker Hub…". Without it nothing is
   * written, and a screen reader hears "Loading…".
   */
  readonly label?: string;

  /** Extra classes for the place: the height the content will have, when it is known. */
  readonly className?: string;
};

/**
 * Renders the wait.
 *
 * @param props - See {@link LoadingProps}.
 * @returns The mark, in the place of what is being read.
 */
export function Loading(props: LoadingProps) {
  const { size = 'panel', label, className } = props;
  const { t } = useTranslation();
  const [isTakingOver] = useState(() => isWaitGoingOn(size));
  const { mark, place } = SIZES[size];

  useEffect(() => {
    const own: Mark = { size, shownAt: performance.now() + (isTakingOver ? 0 : LOADING_DELAY_MS) };

    marks.add(own);

    return () => {
      marks.delete(own);

      if (own.shownAt <= performance.now()) {
        goneAt.set(size, performance.now());
      }
    };
  }, [size, isTakingOver]);

  return (
    <div
      role="status"
      className={cn(place, isTakingOver ? undefined : 'animate-loading-in', className)}
    >
      {/* Not the product's name read out, which is what the mark is called elsewhere. */}
      <span aria-hidden="true" className="flex shrink-0">
        <Logo size={mark} isSpinning />
      </span>
      {label === undefined ? (
        <span className="sr-only">{t('ui.loading.label', 'Loading…')}</span>
      ) : (
        <span className={cn('text-foreground-muted', size === 'page' ? 'text-ui' : 'text-ui-sm')}>
          {label}
        </span>
      )}
    </div>
  );
}
