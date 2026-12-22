/**
 * The «Saved» an editor's actions island shows for a moment after a save, in place of a toast. It
 * goes at the first change, else after a moment.
 */
import { useCallback, useEffect, useState } from 'react';

import { isDirty, useEditorShell } from '@/routes/library/editor/document-store';

/** How long it stands. */
const SAVED_MS = 2400;

/**
 * Keeps the note.
 *
 * @returns Whether it shows, and how to show it.
 */
export function useSavedNote(): readonly [isJustSaved: boolean, showSaved: () => void] {
  const [isJustSaved, setJustSaved] = useState(false);
  const hasChanges = useEditorShell(isDirty);

  if (hasChanges && isJustSaved) {
    setJustSaved(false);
  }

  useEffect(() => {
    if (!isJustSaved) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setJustSaved(false);
    }, SAVED_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [isJustSaved]);

  const showSaved = useCallback((): void => {
    setJustSaved(true);
  }, []);

  return [isJustSaved, showSaved];
}
