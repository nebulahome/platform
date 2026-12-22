/**
 * The alias editor's panel (`DocumentPanel`): the value that is chosen, or, inside an action, what
 * starts it or the block that is chosen; else Details or History.
 */
import { useTranslation } from 'react-i18next';

import { laneClass } from '@nebulahome/ui';

import { treeOfAction } from '@/library/alias-draft';
import { useOpenAction } from '@/routes/library/aliases/action/start-lanes';
import {
  WhenPanelBody,
  WhenPanelFoot,
  WhenPanelHead,
} from '@/routes/library/aliases/action/when-panel';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import {
  ALIAS_PANEL_WIDTH,
  partOfId,
  useAlias,
  WHEN_ID,
} from '@/routes/library/aliases/editor/alias-store';
import { partTint } from '@/routes/library/aliases/editor/flow/flow-face';
import { AliasDetails } from '@/routes/library/aliases/editor/panel/alias-details';
import {
  PartPanelBody,
  PartPanelFoot,
  PartPanelHead,
} from '@/routes/library/aliases/editor/panel/part-panel';
import {
  DocumentPanel,
  type DocumentPanelProps,
  type PanelContent,
} from '@/routes/library/editor/document-panel';
import { faceOf } from '@/routes/library/tree/block-face';
import { findBlock } from '@/routes/library/tree/document-ops';
import {
  BlockPanelBody,
  BlockPanelFoot,
  BlockPanelHead,
  BlockPanelTop,
} from '@/routes/library/tree/panel/block-panel';

/**
 * Renders the panel.
 *
 * @param props - What it cannot make itself.
 * @param props.history - History's body and foot.
 * @returns The panel.
 */
export function AliasPanel(props: Pick<DocumentPanelProps, 'history'>) {
  const { t } = useTranslation();
  const { defs, house, canWrite, entity } = useAliasScope();
  const open = useOpenAction();
  const parts = useAlias((state) => state.draft.parts);
  const selectedId = useAlias((state) => state.selectedId);
  const isCode = useAlias((state) => state.view === 'code');

  /**
   * Whether something is where the panel is: a value in the flow, a block in the open action.
   *
   * @param id - What is chosen.
   * @returns True when it is.
   */
  const has = (id: string): boolean => {
    const part = partOfId(id);

    return open === null
      ? part !== null && parts[part] !== undefined
      : id === WHEN_ID || findBlock(treeOfAction(open.action), id) !== null;
  };
  /**
   * The view of something chosen.
   *
   * @param id - What is chosen.
   * @returns Its head, its body and its foot.
   */
  const block = (id: string): PanelContent => {
    const part = partOfId(id);

    if (part !== null) {
      return {
        head: <PartPanelHead part={part} />,
        body: <PartPanelBody key={part} part={part} />,
        foot: <PartPanelFoot part={part} />,
      };
    }

    if (id === WHEN_ID) {
      return {
        head: <WhenPanelHead />,
        body: <WhenPanelBody />,
        ...(canWrite ? { foot: <WhenPanelFoot /> } : {}),
      };
    }

    return {
      head: (
        <>
          <BlockPanelHead id={id} />
          {canWrite ? <BlockPanelTop id={id} /> : null}
        </>
      ),
      body: (
        <fieldset disabled={!canWrite} className="contents">
          <BlockPanelBody id={id} />
        </fieldset>
      ),
      ...(canWrite ? { foot: <BlockPanelFoot id={id} /> } : {}),
    };
  };
  const shown = selectedId !== null && !isCode && has(selectedId) ? selectedId : null;
  const def = defs.find((each) => each.key === partOfId(shown));

  return (
    <DocumentPanel
      blockId={shown}
      blockLabel={t('automationTree.panel.label', 'Block')}
      has={has}
      width={ALIAS_PANEL_WIDTH}
      tone={(id) => {
        if (id === WHEN_ID) {
          return laneClass('when');
        }

        const place =
          id === null || open === null ? null : findBlock(treeOfAction(open.action), id);

        return place === null ? '' : laneClass(faceOf(place.block, place.family, house.names).lane);
      }}
      tint={def === undefined ? undefined : partTint(def, entity?.domain ?? '')}
      block={block}
      details={<AliasDetails />}
      history={props.history}
    />
  );
}
