/**
 * A key on the keyboard, shown where it does something: "/" to search, "Esc" to close, "⌘K".
 * Mono, small, in a thin frame. The command palette draws its own keys.
 */
import type { ReactNode } from 'react';

/** What a key needs. */
export type KbdProps = {
  /** The key, as it is printed on it. */
  readonly children: ReactNode;
};

/**
 * Renders a key.
 *
 * @param props - See {@link KbdProps}.
 * @returns The key.
 */
export function Kbd(props: KbdProps) {
  return (
    <kbd className="rounded-check border border-border-strong px-1.5 font-mono text-label text-foreground-subtle">
      {props.children}
    </kbd>
  );
}
