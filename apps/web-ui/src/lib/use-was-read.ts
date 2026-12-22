/**
 * Whether something may be edited yet (RULES.md 15.8): an editor starts from a read that is over and
 * went well. What the cache had when it opened may be an older copy, and saving would put it back.
 */
import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';

/**
 * Whether a read has been over, and well, since this was opened; from then on it stays so, however
 * often it is read again under the editor.
 *
 * @param query - The read.
 * @param isNeeded - Whether there is anything to read: not for something new.
 * @returns True once the editor may start.
 */
export function useWasRead(
  query: Pick<UseQueryResult, 'isSuccess' | 'fetchStatus'>,
  isNeeded = true,
): boolean {
  const [wasRead, setWasRead] = useState(!isNeeded);

  if (!wasRead && query.isSuccess && query.fetchStatus === 'idle') {
    setWasRead(true);
  }

  return wasRead;
}
