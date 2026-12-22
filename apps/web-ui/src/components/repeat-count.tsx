import { numberFormat } from '@/i18n/formatters';

/**
 * How many times the same thing happened, as "×12".
 *
 * @param props - The count.
 * @param props.count - The times, more than one.
 * @returns The count.
 */
export function RepeatCount(props: { readonly count: number }) {
  return (
    <span className="rounded-pill bg-primary/12 px-1.5 font-mono text-caption text-foreground">
      ×{numberFormat().format(props.count)}
    </span>
  );
}
