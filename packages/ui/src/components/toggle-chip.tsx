/**
 * A chip that is a filter or a legend you can switch: its label, a count, and a dot in the colour
 * of what it shows. On, it is raised and framed; off, it is bare and quieter. `aria-pressed` says
 * which. Without `onToggle` it is a legend only, and cannot be pressed.
 */
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '../lib/cn.js';

/** The ring and the fill of each dot colour. */
const DOT_CLASSES = {
  primary: { ring: 'border-primary', fill: 'bg-primary' },
  danger: { ring: 'border-danger', fill: 'bg-danger' },
  warning: { ring: 'border-warning', fill: 'bg-warning' },
  cyan: { ring: 'border-cyan', fill: 'bg-cyan' },
  'tag-teal': { ring: 'border-tag-teal', fill: 'bg-tag-teal' },
  'tag-cyan': { ring: 'border-tag-cyan', fill: 'bg-tag-cyan' },
  'tag-orange': { ring: 'border-tag-orange', fill: 'bg-tag-orange' },
  'tag-violet': { ring: 'border-tag-violet', fill: 'bg-tag-violet' },
} as const;

const chip = cva(
  'inline-flex items-center gap-2 rounded-pill border text-ui-sm whitespace-nowrap transition-colors disabled:cursor-default',
  {
    variants: {
      size: { medium: 'h-8 px-3', large: 'h-9 px-3.5' },
      isOn: {
        true: 'border-border-strong bg-surface-raised font-medium text-foreground',
        false: 'border-transparent text-foreground-muted hover:enabled:text-foreground',
      },
    },
    defaultVariants: { size: 'medium' },
  },
);

/** What a toggle chip needs. */
export type ToggleChipProps = Omit<VariantProps<typeof chip>, 'isOn'> & {
  /** Whether what it stands for is shown. */
  readonly isOn: boolean;

  /** What it stands for. */
  readonly label: string;

  /** How many there are, already written. */
  readonly count?: string | number;

  /** The colour of what it shows, as a ringed dot filled while on. */
  readonly dot?: keyof typeof DOT_CLASSES;

  /** Switches it; absent for a legend that is only a legend. */
  readonly onToggle?: (() => void) | undefined;
};

/**
 * Renders the chip.
 *
 * @param props - See {@link ToggleChipProps}.
 * @returns The chip.
 */
export function ToggleChip(props: ToggleChipProps) {
  const { isOn, label, count, dot, onToggle, size } = props;

  return (
    <button
      type="button"
      aria-pressed={isOn}
      onClick={onToggle}
      disabled={onToggle === undefined}
      className={chip({ size, isOn })}
    >
      {dot === undefined ? null : (
        <span
          aria-hidden="true"
          className={cn(
            'size-2 shrink-0 rounded-full border-[1.5px]',
            DOT_CLASSES[dot].ring,
            isOn && DOT_CLASSES[dot].fill,
          )}
        />
      )}
      {label}
      {count === undefined ? null : (
        <span className="font-mono text-caption text-foreground-subtle">{count}</span>
      )}
    </button>
  );
}
