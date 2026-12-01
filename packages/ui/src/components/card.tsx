/**
 * The surface a group of things sits on: `surface`, a 1px `border`, a rounded rectangle. Settings
 * rows, a firewall chart, a table, a calendar's well: every card of the interface is this one.
 *
 * It is flat. `edge` adds the faint lit top line a card carries where it stands on the page; a
 * warning card takes the warning border and its glow. Overflow and size are the caller's: they
 * are layout, not look.
 */
import { cva, type VariantProps } from 'class-variance-authority';
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

const card = cva('border bg-surface', {
  variants: {
    /** The curve: a card on the page, a panel, a card inside another. */
    radius: { card: 'rounded-card', panel: 'rounded-panel', inner: 'rounded-inner' },

    /** Whether the top edge is lit. */
    edge: { none: '', lit: 'shadow-edge' },

    /** The room inside. */
    padding: {
      none: '',
      compact: 'px-4 py-3',
      row: 'px-4',
      medium: 'p-4.5',
      large: 'p-5.5',
    },

    /** What it says by its border. */
    // The pointer's light (`reveal`) on a plain card only: a warning's border says something.
    tone: { default: 'reveal border-border', warning: 'warning-glow border-warning-line' },
  },
  defaultVariants: { radius: 'card', edge: 'none', padding: 'none', tone: 'default' },
});

/** What a card needs. */
export type CardProps = VariantProps<typeof card> & {
  /** What is on it. */
  readonly children?: ReactNode;

  /** The element it is: a section has a heading of its own, a list holds rows. */
  readonly as?: 'div' | 'section' | 'ul' | 'ol' | 'article' | 'aside' | 'li';

  /** Its id, for a heading or a link to point at. */
  readonly id?: string;

  /** What names it, for a section. */
  readonly 'aria-labelledby'?: string;

  /** What names it, when nothing on it does. */
  readonly 'aria-label'?: string;

  /** Layout only: overflow, size, placement, gaps. */
  readonly className?: string | undefined;
};

/**
 * Renders a card.
 *
 * @param props - See {@link CardProps}.
 * @returns The card.
 */
export function Card(props: CardProps) {
  const { children, as: Element = 'div', radius, edge, padding, tone, className, ...rest } = props;

  return (
    <Element {...rest} className={cn(card({ radius, edge, padding, tone }), className)}>
      {children}
    </Element>
  );
}

/** What a card's head needs. */
export type CardHeadProps = {
  /** What the card is about. */
  readonly title: ReactNode;

  /** A line under the title. */
  readonly sub?: ReactNode;

  /** Controls on the right of the title: a filter, a switch, a link. */
  readonly action?: ReactNode;
};

/**
 * The head of a card: its title, a line under it, and what acts on it at the right. It wraps
 * under the title when the card is narrow.
 *
 * @param props - See {@link CardHeadProps}.
 * @returns The head.
 */
export function CardHead(props: CardHeadProps) {
  const { title, sub, action } = props;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 pt-4.5">
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
        <h3 className="m-0 text-subhead font-medium text-foreground">{title}</h3>
        {sub === undefined ? null : (
          <span className="text-ui-sm text-foreground-subtle">{sub}</span>
        )}
      </div>
      {action === undefined ? null : (
        <div className="flex flex-wrap items-center gap-2">{action}</div>
      )}
    </div>
  );
}
