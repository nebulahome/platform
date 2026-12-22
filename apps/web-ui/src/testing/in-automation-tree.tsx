/**
 * What a piece of the automation editor's panel is drawn inside in a test: the editor's store and
 * its tree, empty.
 */
import { useState, type ReactNode } from 'react';

import { emptyDraft } from '@/library/automation-draft';
import { createEditorStore } from '@/routes/library/automation-tree/editor-store';
import { EditorStoreProvider } from '@/routes/library/automation-tree/editor-store-provider';

/**
 * Renders something inside an automation's editor.
 *
 * @param props - What to wrap.
 * @param props.children - The piece under test.
 * @returns It, in its editor.
 */
export function InAutomationTree(props: { readonly children: ReactNode }) {
  const [store] = useState(() => createEditorStore(emptyDraft()));

  return <EditorStoreProvider store={store}>{props.children}</EditorStoreProvider>;
}
