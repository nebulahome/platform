/**
 * One line where something would be listed and nothing is yet: "No devices found on this
 * network." A dashed frame, so it reads as a place waiting to be filled rather than as a card.
 */
import type { ReactNode } from 'react';

/** What an empty note needs. */
export type EmptyNoteProps = {
  /** The line. */
  readonly children: ReactNode;
};

/**
 * Renders the note.
 *
 * @param props - See {@link EmptyNoteProps}.
 * @returns The note.
 */
export function EmptyNote(props: EmptyNoteProps) {
  return (
    <p className="rounded-card border border-dashed border-border-strong px-5.5 py-4 text-ui text-foreground-muted">
      {props.children}
    </p>
  );
}
