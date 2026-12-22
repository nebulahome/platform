/**
 * The keys every editor of the library has (Appendix C §4.3).
 *
 * Escape lets the selection go, or closes the panel, unless a dialog or a menu takes it, or the
 * editor does something of its own with it. Ctrl or ⌘ with S saves, even from a field. Outside a
 * text field, with the document drawn: Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo. Outside any
 * field, with a block selected Ctrl+D duplicates it, Delete or Backspace removes it, Ctrl+C copies
 * it and Ctrl+V pastes the copied one after it, where the editor does these; +, -, 0 and 1 zoom,
 * where it zooms.
 */
import { useEffect, useRef } from 'react';

import { isDirty, useEditorShellStore } from '@/routes/library/editor/document-store';

/** What the keys do that the store does not. */
export type EditorKeys = {
  readonly onSave: () => void;

  /** What Escape does before it closes the panel; true when it did something. */
  readonly onEscape?: () => boolean;

  /** What is done to the selected block. */
  /** What has the focus and can be acted on without being chosen: it comes first. */
  readonly aimed?: () => string | null;
  readonly onDuplicate?: (id: string) => void;
  readonly onRemove?: (id: string) => void;
  readonly onCopy?: (id: string) => void;
  readonly onPaste?: (id: string) => void;

  /** In, out, to its own size, to the whole of it. */
  readonly zoom?: {
    readonly in: () => void;
    readonly out: () => void;
    readonly reset: () => void;
    readonly fit: () => void;
  };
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

/** The kinds of input nothing is typed in: a slider, a choice. */
const NOT_TYPED = new Set(['range', 'radio', 'checkbox']);

/**
 * Whether a key landed where text is typed, which has an Undo of its own.
 *
 * @param target - Where it landed.
 * @returns True in a text field; false on a slider or a choice, whose change is the editor's.
 */
function isTyping(target: EventTarget | null): boolean {
  return isInField(target) && !(target instanceof HTMLInputElement && NOT_TYPED.has(target.type));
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
  const store = useEditorShellStore();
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
      const { onSave, onEscape, onDuplicate, onRemove, onCopy, onPaste, zoom } = latest.current;
      const isMod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (event.key === 'Escape') {
        // A menu closes on it before the key gets here, and says it has taken it.
        if (event.defaultPrevented || isSomethingOpen() || onEscape?.() === true) {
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

        // A key held down saves once.
        if (isDirty(state) && !event.repeat) {
          onSave();
        }

        return;
      }

      if (isTyping(event.target) || isSomethingOpen() || state.view !== 'canvas') {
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

      if (isInField(event.target)) {
        return;
      }

      const selected = latest.current.aimed?.() ?? state.selectedId;

      if (selected !== null && isMod && key === 'c' && onCopy !== undefined) {
        onCopy(selected);

        return;
      }

      if (selected !== null && isMod && key === 'v' && onPaste !== undefined) {
        event.preventDefault();
        onPaste(selected);

        return;
      }

      if (selected !== null && isMod && key === 'd' && onDuplicate !== undefined) {
        event.preventDefault();
        onDuplicate(selected);

        return;
      }

      if (
        selected !== null &&
        (event.key === 'Delete' || event.key === 'Backspace') &&
        onRemove !== undefined
      ) {
        event.preventDefault();
        onRemove(selected);

        return;
      }

      if (isMod || event.altKey || zoom === undefined) {
        return;
      }

      if (event.key === '+' || event.key === '=') {
        zoom.in();
      } else if (event.key === '-') {
        zoom.out();
      } else if (event.key === '0') {
        zoom.reset();
      } else if (event.key === '1') {
        zoom.fit();
      }
    };

    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [store]);
}
