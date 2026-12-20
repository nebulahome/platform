/**
 * The one panel at the editor's right (AT5): the selected block's, or else Details or History.
 *
 * A block selected wins over Details and History. The panel slides in when there is something to
 * show and out when there is not; while it slides out it keeps showing what it showed, so the
 * words do not vanish before the panel does.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { CanvasPanel, laneClass } from '@nebulahome/ui';

import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { findBlock } from '@/routes/library/automation-tree/document-ops';
import { PANEL_WIDTH, useEditor } from '@/routes/library/automation-tree/editor-store';
import {
  BlockPanelBody,
  BlockPanelFoot,
  BlockPanelHead,
  BlockPanelTop,
} from '@/routes/library/automation-tree/panel/block-panel';
import {
  DetailsPanelBody,
  DetailsPanelHead,
} from '@/routes/library/automation-tree/panel/details-panel';
import {
  HistoryPanelBody,
  HistoryPanelFoot,
  HistoryPanelHead,
} from '@/routes/library/automation-tree/panel/history-panel';

/** What the panel shows. */
type PanelView =
  | { readonly kind: 'block'; readonly id: string }
  | { readonly kind: 'details' }
  | { readonly kind: 'history' };

/** What the panel needs. */
export type EditorPanelProps = {
  /** The automation's id; none while it is new. */
  readonly automationId: string | undefined;

  /** Tests a block now; none while tests cannot run here. */
  readonly onTest?: ((id: string) => void) | undefined;
};

/**
 * Renders the panel.
 *
 * @param props - See {@link EditorPanelProps}.
 * @returns The panel.
 */
export function EditorPanel(props: EditorPanelProps) {
  const { automationId, onTest } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const selectedId = useEditor((state) => state.selectedId);
  const overlay = useEditor((state) => state.overlay);
  const draft = useEditor((state) => state.draft);
  const panelWidth = useEditor((state) => state.panelWidth);
  const setPanelWidth = useEditor((state) => state.setPanelWidth);
  const setPanelResizing = useEditor((state) => state.setPanelResizing);
  const selectedPlace = selectedId === null ? null : findBlock(draft, selectedId);
  const current: PanelView | null =
    selectedId !== null && selectedPlace !== null
      ? { kind: 'block', id: selectedId }
      : overlay === null
        ? null
        : { kind: overlay };

  // What it showed last, kept while it slides out (adjusted in render, RULES.md 15.2).
  const [shown, setShown] = useState<PanelView | null>(current);

  if (current !== null && JSON.stringify(current) !== JSON.stringify(shown)) {
    setShown(current);
  } else if (current === null && shown?.kind === 'block' && findBlock(draft, shown.id) === null) {
    // Do not keep a deleted/undone block cached as an empty shell while closing.
    setShown(null);
  }

  const view = current ?? shown;
  const place = view?.kind === 'block' ? findBlock(draft, view.id) : null;
  const lane = place === null ? 'then' : faceOf(place.block, place.family, house.names).lane;

  return (
    <CanvasPanel
      isOpen={current !== null}
      width={panelWidth}
      resize={{
        min: PANEL_WIDTH.min,
        max: PANEL_WIDTH.max,
        onChange: setPanelWidth,
        onDraggingChange: setPanelResizing,
        label: t('automationTree.panel.resize', 'Resize panel'),
      }}
      label={
        view?.kind === 'details'
          ? t('automationTree.details.title', 'Details')
          : view?.kind === 'history'
            ? t('automationTree.history.title', 'History')
            : t('automationTree.panel.label', 'Block')
      }
      {...(view === null
        ? {}
        : { viewKey: view.kind === 'block' ? `block:${view.id}` : view.kind })}
      className={`${laneClass(lane)} absolute top-20 right-4 bottom-4 z-12`}
      head={
        view?.kind === 'block' ? (
          <>
            <BlockPanelHead id={view.id} />
            <BlockPanelTop id={view.id} onTest={onTest} />
          </>
        ) : view?.kind === 'details' ? (
          <DetailsPanelHead />
        ) : view?.kind === 'history' ? (
          <HistoryPanelHead />
        ) : null
      }
      {...(view?.kind === 'block'
        ? { foot: <BlockPanelFoot id={view.id} /> }
        : view?.kind === 'history'
          ? { foot: <HistoryPanelFoot automationId={automationId} /> }
          : {})}
    >
      {view?.kind === 'block' ? (
        <BlockPanelBody id={view.id} />
      ) : view?.kind === 'details' ? (
        <DetailsPanelBody />
      ) : view?.kind === 'history' ? (
        <HistoryPanelBody automationId={automationId} />
      ) : null}
    </CanvasPanel>
  );
}
