/**
 * One save at a time: asked again while it is on its way - Ctrl+S twice, Save and leave over a
 * save - it answers with the one under way. A second one of a new document would make another.
 */
import { useCallback, useRef } from 'react';

/**
 * Runs something one time at a time.
 *
 * @param run - What to run; the same function while it does the same.
 * @returns Runs it, or gives the answer it is waiting for.
 */
export function useOneAtATime<TResult>(run: () => Promise<TResult>): () => Promise<TResult> {
  const running = useRef<Promise<TResult> | null>(null);

  return useCallback(() => {
    running.current ??= run().finally(() => {
      running.current = null;
    });

    return running.current;
  }, [run]);
}
