/**
 * The editor's keys (Appendix C §4.3).
 *
 * Escape lets the selection go, or closes the panel, unless a dialog or a menu takes it. Ctrl or ⌘
 * with S saves, even from a field. Outside a field, in the tree: Ctrl+Z undoes, Ctrl+Shift+Z and
 * Ctrl+Y redo; with a block selected Ctrl+D duplicates it and Delete or Backspace removes it; +, -,
 * 0 and 1 zoom in, out, to 100 % and to the whole tree; Ctrl+C copies the selected block and
 * Ctrl+V pastes the copied one after it.
 */
import { useEffect, useRef } from 'react';

import { isDirty, useEditorStore } from '@/routes/library/automation-tree/editor-store';
import { ZOOM, type TreeView } from '@/routes/library/automation-tree/tree-view';

/** What the keys do that the store does not. */
export type EditorKeys = {
  readonly view: TreeView;
  readonly onSave: () => void;
  readonly onDuplicate: (id: string) => void;
  readonly onRemove: (id: string) => void;
  readonly onCopy: (id: string) => void;
  readonly onPaste: (id: string) => void;
};

/**
 * Whether a key landed in something that types.
 *
 * @param target - Where it landed.
 * @returns True in a field.
 */
function isInField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * Whether a dialog or a menu is open, which takes the keys first.
 *
 * @returns True while one is.
 */
function isSomethingOpen(): boolean {
  return document.querySelector('dialog[open], [role="menu"]') !== null;
}

/**
 * Listens for the editor's keys.
 *
 * @param keys - What they do.
 */
export function useEditorShortcuts(keys: EditorKeys): void {
  const store = useEditorStore();
  const latest = useRef(keys);

  useEffect(() => {
    latest.current = keys;
  });

  useEffect(() => {
    /**
     * Acts on one key.
     *
     * @param event - The key.
     */
    const onKey = (event: KeyboardEvent): void => {
      const state = store.getState();
      const { view, onSave, onDuplicate, onRemove, onCopy, onPaste } = latest.current;
      const isMod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (event.key === 'Escape') {
        if (isSomethingOpen()) {
          return;
        }

        if (state.selectedId !== null) {
          state.select(null);
        } else if (state.overlay !== null) {
          state.openOverlay(null);
        }

        return;
      }

      if (isMod && key === 's') {
        event.preventDefault();

        if (isDirty(state)) {
          onSave();
        }

        return;
      }

      if (isInField(event.target) || isSomethingOpen() || state.view !== 'tree') {
        return;
      }

      if (isMod && key === 'z') {
        event.preventDefault();

        if (event.shiftKey) {
          state.redo();
        } else {
          state.undo();
        }

        return;
      }

      if (isMod && key === 'y') {
        event.preventDefault();
        state.redo();

        return;
      }

      const selected = state.selectedId;

      if (selected !== null && isMod && key === 'c') {
        onCopy(selected);

        return;
      }

      if (selected !== null && isMod && key === 'v') {
        event.preventDefault();
        onPaste(selected);

        return;
      }

      if (selected !== null && isMod && key === 'd') {
        event.preventDefault();
        onDuplicate(selected);

        return;
      }

      if (selected !== null && (event.key === 'Delete' || event.key === 'Backspace')) {
        event.preventDefault();
        onRemove(selected);

        return;
      }

      if (isMod || event.altKey) {
        return;
      }

      if (event.key === '+' || event.key === '=') {
        view.zoomBy(ZOOM.step);
      } else if (event.key === '-') {
        view.zoomBy(1 / ZOOM.step);
      } else if (event.key === '0') {
        view.zoomTo(1);
      } else if (event.key === '1') {
        view.fit();
      }
    };

    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [store]);
}
