/**
 * The one panel at an editor's right (AT5): the selected block's, or else Details or History.
 *
 * A block selected wins over Details and History. The panel slides in when there is something to
 * show and out when there is not; while it slides out it keeps showing what it showed, so the
 * words do not vanish before the panel does. From one block to another the last dissolves over the
 * next, and nothing moves. On a phone it is a sheet from the bottom.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { CanvasPanel, CanvasPanelHead, useIsPhone } from '@nebulahome/ui';

import {
  useEditorShell,
  type EditorOverlay,
  type PanelWidth,
} from '@/routes/library/editor/document-store';
import { HistoryPanelHead } from '@/routes/library/editor/history/history-panel';

/** A view of the panel. */
export type PanelContent = {
  readonly head: ReactNode;
  readonly body: ReactNode;
  readonly foot?: ReactNode;
};

/** What the panel needs. */
export type DocumentPanelProps = {
  /** The block to show: the one selected; null for none, or for one the document has lost. */
  readonly blockId: string | null;

  /** What a block's panel is called, to a screen reader: "Block". */
  readonly blockLabel: string;

  /** Whether a block is still in the document: one gone is not kept while the panel leaves. */
  readonly has: (id: string) => boolean;

  /** A block's view. */
  readonly block: (id: string) => PanelContent;

  /** Details' fields. */
  readonly details: ReactNode;

  /** History's body and foot. */
  readonly history: { readonly body: ReactNode; readonly foot: ReactNode };

  /** The class that sets the panel's colour for a block, or for none. */
  readonly tone: (id: string | null) => string;

  /** The colour itself, where no class can carry it: a lamp's own. */
  readonly tint?: string | undefined;

  readonly width: PanelWidth;
};

/** What the panel shows. */
type PanelView = { readonly kind: 'block'; readonly id: string } | { readonly kind: EditorOverlay };

/**
 * Renders the panel.
 *
 * @param props - See {@link DocumentPanelProps}.
 * @returns The panel.
 */
export function DocumentPanel(props: DocumentPanelProps) {
  const { blockId, blockLabel, has, block, details, history, tone, tint, width } = props;
  const { t } = useTranslation();
  const isPhone = useIsPhone();
  const overlay = useEditorShell((state) => state.overlay);
  const select = useEditorShell((state) => state.select);
  const openOverlay = useEditorShell((state) => state.openOverlay);
  const panelWidth = useEditorShell((state) => state.panelWidth);
  const setPanelWidth = useEditorShell((state) => state.setPanelWidth);
  const setPanelResizing = useEditorShell((state) => state.setPanelResizing);
  const current: PanelView | null =
    blockId !== null ? { kind: 'block', id: blockId } : overlay === null ? null : { kind: overlay };

  // What it showed last, kept while it slides out (adjusted in render, RULES.md 15.2).
  const [shown, setShown] = useState<PanelView | null>(current);

  if (current !== null && JSON.stringify(current) !== JSON.stringify(shown)) {
    setShown(current);
  } else if (current === null && shown?.kind === 'block' && !has(shown.id)) {
    // Do not keep a deleted/undone block cached as an empty shell while closing.
    setShown(null);
  }

  const view = current ?? shown;
  const detailsTitle = t('editor.details.title', 'Details');
  const content: PanelContent | null =
    view === null
      ? null
      : view.kind === 'block'
        ? block(view.id)
        : view.kind === 'history'
          ? { head: <HistoryPanelHead />, ...history }
          : {
              head: (
                <CanvasPanelHead
                  title={detailsTitle}
                  closeLabel={t('editor.panel.close', 'Close (Esc)')}
                  onClose={() => {
                    openOverlay(null);
                  }}
                />
              ),
              body: details,
            };

  return (
    <CanvasPanel
      isOpen={current !== null}
      swap="dissolve"
      width={panelWidth}
      resize={{
        min: width.min,
        max: width.max,
        onChange: setPanelWidth,
        onDraggingChange: setPanelResizing,
        label: t('editor.panel.resize', 'Resize panel'),
      }}
      sheet={{
        growLabel: t('editor.panel.taller', 'Make it taller'),
        shrinkLabel: t('editor.panel.shorter', 'Make it shorter'),

        /** Closes what it shows. */
        onClose: () => {
          if (view?.kind === 'block') {
            select(null);
          } else {
            openOverlay(null);
          }
        },
      }}
      label={
        view?.kind === 'details'
          ? detailsTitle
          : view?.kind === 'history'
            ? t('editor.history.title', 'History')
            : blockLabel
      }
      {...(view === null
        ? {}
        : { viewKey: view.kind === 'block' ? `block:${view.id}` : view.kind })}
      {...(tint === undefined ? {} : { tint })}
      className={`${tone(view?.kind === 'block' ? view.id : null)} absolute ${
        isPhone
          ? 'right-0 bottom-0 left-[var(--rail-inset,0px)] z-30'
          : 'top-20 right-4 bottom-4 z-12'
      }`}
      head={content?.head}
      {...(content?.foot === undefined ? {} : { foot: content.foot })}
    >
      {content?.body}
    </CanvasPanel>
  );
}
