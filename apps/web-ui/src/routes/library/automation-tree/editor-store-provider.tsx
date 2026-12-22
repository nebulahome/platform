/**
 * Holds an automation editor's store for what is drawn inside it: the editor itself, the shared
 * pieces around it, and the tree.
 */
import { useMemo, type ReactNode } from 'react';

import { automationDocument } from '@/routes/library/automation-tree/automation-document';
import {
  EditorStoreContext,
  type EditorStore,
} from '@/routes/library/automation-tree/editor-store';
import { EditorShellContext } from '@/routes/library/editor/document-store';
import { TreeDocumentContext } from '@/routes/library/tree/tree-document';

/**
 * Renders the provider.
 *
 * @param props - The store and what it wraps.
 * @param props.store - The store.
 * @param props.automationId - The automation; none while it is new.
 * @param props.children - The editor.
 * @returns The provider.
 */
export function EditorStoreProvider(props: {
  readonly store: EditorStore;
  readonly automationId?: string | undefined;
  readonly children: ReactNode;
}) {
  const { store, automationId, children } = props;
  const document = useMemo(() => automationDocument(store, automationId), [store, automationId]);

  return (
    <EditorStoreContext value={store}>
      <EditorShellContext value={store}>
        <TreeDocumentContext value={document}>{children}</TreeDocumentContext>
      </EditorShellContext>
    </EditorStoreContext>
  );
}
