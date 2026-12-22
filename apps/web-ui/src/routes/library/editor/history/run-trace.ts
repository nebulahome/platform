/**
 * A run drawn over an editor's document: the blocks it reached and the tags they show. Which block
 * a part of the run belongs to is the editor's to work out; what is drawn is the same.
 */
import { createContext, useContext } from 'react';

import type { BlockStatusTone } from '@nebulahome/ui';

/** A block's tag in the run drawn. */
export type TraceTag = {
  readonly tone: BlockStatusTone;
  readonly label: string;

  /** How it went there, for the block's note. */
  readonly outcome: 'ran' | 'failed' | 'stopped';

  /** Why, when it failed or stopped. */
  readonly reason?: string;
};

/** The run drawn. */
export type RunTrace = {
  /** When it was. */
  readonly time: Date;

  /** The blocks it reached, by id, with their tags. */
  readonly tags: ReadonlyMap<string, TraceTag>;

  /** Whether it was skipped: it stopped before doing anything. */
  readonly isSkipped: boolean;
};

/** The run drawn, for the blocks; null while none is. */
export const RunTraceContext = createContext<RunTrace | null>(null);

/**
 * The run drawn.
 *
 * @returns It, or null.
 */
export function useRunTrace(): RunTrace | null {
  return useContext(RunTraceContext);
}
