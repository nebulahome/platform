/**
 * The circle that stands in for a person: their picture, or their initials.
 *
 * Initials are the default rather than a placeholder silhouette, because they carry information.
 * A row of identical grey heads tells you nothing about which one is Giulia; `GR` does, and it
 * is the same two letters every time, so a list is scannable before anybody has uploaded
 * anything.
 *
 * The image is decorative here and marked as such. The name is always beside it in the places
 * this is used - a row, a card, the rail - so an `alt` repeating it would make a screen reader
 * say it twice.
 *
 * The sizes are a fixed set rather than a number, because RULES.md 15 does not allow an inline
 * style and a class cannot be built from an arbitrary one. Three is what the interface uses.
 */
import { cn } from '@nebulahome/ui';

import { toInitials } from '@/lib/initials';

/** How large an avatar is drawn. */
export type AvatarSize = 'xs' | 'small' | 'medium' | 'large';

/** Colour treatment for an avatar circle. */
export type AvatarTone = 'neutral' | 'owner' | 'auto';

/** The classes for each size: the circle, then the initials inside it. */
const SIZES: Readonly<Record<AvatarSize, string>> = {
  /** Inside a compact overlapping stack. */
  xs: 'size-6 text-micro',

  /** In a table row or the rail. */
  small: 'size-8 text-ui',

  /** On the profile card. */
  medium: 'size-13 text-headline-sm',

  /** In the dialog where a picture is chosen, where it is the subject rather than a label. */
  large: 'size-22 text-2xl',
};

/** Deterministic muted tonal palette spelled out statically for Tailwind. */
const AUTO_TONES = [
  'border border-primary/45 bg-primary/15 text-foreground',
  'border border-cyan/45 bg-cyan/15 text-foreground',
  'border border-violet/45 bg-violet/15 text-foreground',
  'border border-border-strong bg-surface-raised text-foreground-muted',
] as const;

/**
 * Picks a deterministic tonal ring and fill from a string seed.
 *
 * @param seed - Usually the person's display name or stable entity id.
 * @returns Tailwind classes for the circle.
 */
function autoToneFor(seed: string): string {
  let sum = 0;

  for (let index = 0; index < seed.length; index += 1) {
    sum += seed.charCodeAt(index);
  }

  return AUTO_TONES[sum % AUTO_TONES.length] ?? AUTO_TONES[0];
}

/** What an avatar needs. */
export type AvatarProps = {
  /** The name, which the initials come from. */
  readonly displayName: string;

  /** Their picture as a `data:` URL, or null when they have not set one. */
  readonly avatarUrl?: string | null | undefined;

  /** How large. Defaults to the size used in rows. */
  readonly size?: AvatarSize;

  /** Whether it uses the accent colour rather than a neutral one. For the signed-in person. */
  readonly isAccented?: boolean;

  /** Colour tone; defaults to `neutral` (or `owner` when `isAccented` is true). */
  readonly tone?: AvatarTone;

  /** Optional stable seed for `tone="auto"` when display names may collide or change. */
  readonly toneSeed?: string;

  /** Softens the circle for disabled, offline, or declined accounts. */
  readonly isDim?: boolean;

  /** Marks the avatar decorative for assistive tech when a label already names the person. */
  readonly isDecorative?: boolean;

  /** Anything extra for the outer element. */
  readonly className?: string;
};

/**
 * Renders an avatar.
 *
 * @param props - See {@link AvatarProps}.
 * @returns The circle.
 */
export function Avatar(props: AvatarProps) {
  const {
    displayName,
    avatarUrl,
    size = 'small',
    isAccented = false,
    tone,
    toneSeed,
    isDim = false,
    isDecorative = false,
    className,
  } = props;

  const resolvedTone: AvatarTone = tone ?? (isAccented ? 'owner' : 'neutral');
  const toneClass =
    resolvedTone === 'owner'
      ? 'border border-primary text-foreground'
      : resolvedTone === 'auto'
        ? autoToneFor(toneSeed ?? displayName)
        : 'bg-surface-raised text-foreground-muted';

  return (
    <span
      aria-hidden={isDecorative ? true : undefined}
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full font-medium',
        SIZES[size],
        toneClass,
        isDim && 'opacity-55',
        className,
      )}
    >
      {avatarUrl == null ? (
        toInitials(displayName)
      ) : (
        <img src={avatarUrl} alt="" className="size-full object-cover" />
      )}
    </span>
  );
}

/** One person shown inside {@link AvatarStack}. */
export type AvatarStackPerson = {
  /** Optional stable key and deterministic tone seed. */
  readonly id?: string;

  /** The name used for initials and tone fallback. */
  readonly displayName: string;

  /** Optional picture URL. */
  readonly avatarUrl?: string | null | undefined;
};

/** What an overlapping stack of avatars needs. */
export type AvatarStackProps = {
  /** People to display, in order. */
  readonly people: readonly AvatarStackPerson[];

  /** Maximum number of avatars drawn before collapsing the rest into `+N`. Defaults to 4. */
  readonly max?: number;

  /** Circle size. Defaults to `small`. */
  readonly size?: 'small' | 'xs';

  /** Tone applied to each avatar in the stack. Defaults to `auto`. */
  readonly tone?: AvatarTone;

  /** Extra classes for the outer container. */
  readonly className?: string;
};

/**
 * Renders a compact overlapping row of avatars with an optional `+N` overflow circle.
 *
 * @param props - See {@link AvatarStackProps}.
 * @returns The stack.
 */
export function AvatarStack(props: AvatarStackProps) {
  const { people, max = 4, size = 'small', tone = 'auto', className } = props;
  const shown = people.slice(0, Math.max(0, max));
  const overflow = Math.max(0, people.length - shown.length);

  return (
    <div className={cn('flex shrink-0 items-center -space-x-1.5', className)}>
      {shown.map((person, index) => (
        <span
          key={person.id ?? `${person.displayName}-${String(index)}`}
          className="inline-flex rounded-full bg-surface ring-2 ring-surface"
        >
          <Avatar
            displayName={person.displayName}
            avatarUrl={person.avatarUrl}
            size={size}
            tone={tone}
            isDecorative
            {...(person.id === undefined ? {} : { toneSeed: person.id })}
          />
        </span>
      ))}
      {overflow > 0 ? (
        <span
          aria-hidden="true"
          className={cn(
            'flex shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface-high font-mono text-micro font-medium text-foreground-muted tabular-nums ring-2 ring-surface',
            SIZES[size],
          )}
        >
          {`+${String(overflow)}`}
        </span>
      ) : null}
    </div>
  );
}
