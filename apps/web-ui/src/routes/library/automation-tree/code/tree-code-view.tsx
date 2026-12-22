/**
 * The Code view of the automation editor (`CodeView`): the definition as JSON.
 */
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { toKey } from '@/library/automation-draft';
import { definitionToCode, readCode } from '@/routes/library/automation-tree/code/code-json';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { CodeView } from '@/routes/library/editor/code/code-view';

/**
 * Renders the view while the editor shows the code.
 *
 * @returns The view.
 */
export function TreeCodeView() {
  const { t } = useTranslation();
  const draft = useEditor((state) => state.draft);
  const toCode = useCallback(() => definitionToCode(draft), [draft]);

  return (
    <CodeView
      toCode={toCode}
      check={readCode}
      fileName={`${draft.key || toKey(draft.name) || 'automation'}.json`}
      label={t('automationTree.code.editorLabel', 'Automation as JSON')}
      changedWords={(count) =>
        t('automationTree.code.changed', {
          count,
          defaultValue_one: '{{count}} line changed · applied on return to Tree',
          defaultValue_other: '{{count}} lines changed · applied on return to Tree',
        })
      }
      sameWords={t('automationTree.code.same', 'Matches tree')}
    />
  );
}
