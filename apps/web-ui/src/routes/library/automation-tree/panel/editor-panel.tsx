/**
 * The automation editor's panel (`DocumentPanel`): the selected block's, or else Details or History.
 */
import { useTranslation } from 'react-i18next';

import type { AutomationRun } from '@nebulahome/contracts';
import { laneClass } from '@nebulahome/ui';

import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { PANEL_WIDTH, useEditor } from '@/routes/library/automation-tree/editor-store';
import { DetailsPanelBody } from '@/routes/library/automation-tree/panel/details-panel';
import { DocumentPanel } from '@/routes/library/editor/document-panel';
import { HistoryPanelBody, HistoryPanelFoot } from '@/routes/library/editor/history/history-panel';
import type { RunSource } from '@/routes/library/editor/history/run-source';
import { faceOf } from '@/routes/library/tree/block-face';
import { findBlock } from '@/routes/library/tree/document-ops';
import {
  BlockPanelBody,
  BlockPanelFoot,
  BlockPanelHead,
  BlockPanelTop,
} from '@/routes/library/tree/panel/block-panel';

/** What the panel needs. */
export type EditorPanelProps = {
  /** The automation's runs, for History. */
  readonly source: RunSource<AutomationRun>;
};

/**
 * Renders the panel.
 *
 * @param props - See {@link EditorPanelProps}.
 * @returns The panel.
 */
export function EditorPanel(props: EditorPanelProps) {
  const { source } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const selectedId = useEditor((state) => state.selectedId);
  const draft = useEditor((state) => state.draft);
  /**
   * Whether a block is on the tree.
   *
   * @param id - The block.
   * @returns True when it is.
   */
  const has = (id: string): boolean => findBlock(draft, id) !== null;

  return (
    <DocumentPanel
      blockId={selectedId !== null && has(selectedId) ? selectedId : null}
      blockLabel={t('automationTree.panel.label', 'Block')}
      has={has}
      width={PANEL_WIDTH}
      tone={(id) => {
        const place = id === null ? null : findBlock(draft, id);

        return laneClass(
          place === null ? 'then' : faceOf(place.block, place.family, house.names).lane,
        );
      }}
      block={(id) => ({
        head: (
          <>
            <BlockPanelHead id={id} />
            <BlockPanelTop id={id} />
          </>
        ),
        body: <BlockPanelBody id={id} />,
        foot: <BlockPanelFoot id={id} />,
      })}
      details={<DetailsPanelBody />}
      history={{
        body: <HistoryPanelBody source={source} />,
        foot: <HistoryPanelFoot source={source} />,
      }}
    />
  );
}
