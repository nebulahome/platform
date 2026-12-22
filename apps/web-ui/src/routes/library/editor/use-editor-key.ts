/**
 * What tells an editor's page that it is another document, and starts it over: the React key.
 *
 * A new document has no id yet, and its first save changes the address under it: the editor hands
 * the new address its key, in the history's state, and stays the same one. Going to a new document
 * again is another place in the history, and another editor.
 */
import { useLocation } from 'react-router';

/** What an editor hands the address its first save gives it. */
export type KeptEditor = { readonly editorKey: string };

/**
 * The key of the editor at this address.
 *
 * @param id - The document's id; undefined for a new one.
 * @returns The key.
 */
export function useEditorKey(id: string | undefined): string {
  const location = useLocation();
  const kept = location.state as Partial<KeptEditor> | null;

  return kept?.editorKey ?? id ?? `new:${location.key}`;
}
