/**
 * The scene editor's panel (`DocumentPanel`): the open block's, that of several chosen together,
 * or else Details or History. It is in the colour the block will have.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { DocumentPanel, type DocumentPanelProps } from '@/routes/library/editor/document-panel';
import { BlockBody, BlockFoot, BlockHead } from '@/routes/library/scene-editor/panel/block-panel';
import { DetailsFields } from '@/routes/library/scene-editor/panel/details-fields';
import { useSceneActions } from '@/routes/library/scene-editor/scene-actions';
import { domainOf } from '@/routes/library/scene-editor/scene-face';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { memberById } from '@/routes/library/scene-editor/scene-ops';
import { SCENE_PANEL_WIDTH, useScene } from '@/routes/library/scene-editor/scene-store';
import { settingTint } from '@/routes/library/set-entity/setting-words';

/** What stands for several blocks where the panel takes one's id. */
const SEVERAL = 'several';

/**
 * Renders the panel.
 *
 * @param props - What it cannot make itself.
 * @param props.history - History's body and foot.
 * @returns The panel.
 */
export function ScenePanel(props: Pick<DocumentPanelProps, 'history'>) {
  const { t } = useTranslation();
  const house = useSceneHouse();
  const draft = useScene((state) => state.draft);
  const selectedId = useScene((state) => state.selectedId);
  const picked = useScene((state) => state.picked);
  const isHolding = useScene((state) => state.isHolding);
  const { canWrite } = useSceneActions();

  // Several stay in the panel while it slides out, as one block does (adjusted in render,
  // RULES.md 15.2).
  const [several, setSeveral] = useState(picked);

  if (picked.size > 1 && picked !== several) {
    setSeveral(picked);
  }

  /**
   * The blocks a view of the panel is for.
   *
   * @param id - The block, or several.
   * @returns Their ids.
   */
  const idsOf = (id: string): ReadonlySet<string> => (id === SEVERAL ? several : new Set([id]));
  const open = isHolding
    ? null
    : picked.size > 1
      ? SEVERAL
      : selectedId !== null && memberById(draft, selectedId) !== undefined
        ? selectedId
        : null;
  /**
   * Fields, that can only be read when the scene is not this person's to change.
   *
   * @param fields - The fields.
   * @returns The fields.
   */
  const guarded = (fields: ReactNode): ReactNode =>
    canWrite ? (
      fields
    ) : (
      <fieldset disabled className="contents">
        {fields}
      </fieldset>
    );
  const shown = open === null || open === SEVERAL ? undefined : memberById(draft, open);

  return (
    <DocumentPanel
      blockId={open}
      blockLabel={t('sceneEditor.menu.label', 'Block')}
      has={(id) => [...idsOf(id)].every((each) => memberById(draft, each) !== undefined)}
      width={SCENE_PANEL_WIDTH}
      tone={() => ''}
      tint={
        shown === undefined
          ? 'var(--color-primary)'
          : house.has(shown.target)
            ? settingTint(shown.commands, domainOf(shown.target, house))
            : 'var(--color-danger)'
      }
      block={(id) => ({
        head: <BlockHead ids={idsOf(id)} />,
        body: guarded(<BlockBody ids={idsOf(id)} />),
        ...(canWrite ? { foot: <BlockFoot ids={idsOf(id)} /> } : {}),
      })}
      details={guarded(<DetailsFields />)}
      history={props.history}
    />
  );
}
