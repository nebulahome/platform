/**
 * The head and the foot of an alias's code and file views: a strip on the canvas over the text,
 * naming it, and a strip under it in mono saying whether it holds.
 *
 * Each strip rounds its own outer corners: the code view's frame does not clip, because the menu
 * of a case opens past its bottom edge.
 */
import type { ReactNode } from 'react';

/**
 * The strip over the text.
 *
 * @param props - What it holds.
 * @param props.children - The name, its state, and the view's tools.
 * @returns The strip.
 */
export function EditorHead(props: { readonly children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 rounded-t-panel border-b border-border bg-canvas px-4 py-2">
      {props.children}
    </div>
  );
}

/**
 * The strip under the text.
 *
 * @param props - What it holds.
 * @param props.children - Whether the text holds, and what it is.
 * @returns The strip.
 */
export function EditorFoot(props: { readonly children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 rounded-b-panel border-t border-border bg-canvas px-3 py-1.5 font-mono text-label text-foreground-subtle">
      {props.children}
    </div>
  );
}
