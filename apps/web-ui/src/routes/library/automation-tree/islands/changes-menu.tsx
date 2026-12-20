/**
 * The subtitle while there are unsaved changes: "N unsaved changes ▾", in amber, which opens the
 * list of what changed (the kit's menu). A block changed or added is shown on the tree, which then
 * makes it glow; one removed is listed struck through; a Details field opens Details.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, cn, Menu, type MenuItem } from '@nebulahome/ui';

import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { useTreeActions } from '@/routes/library/automation-tree/tree-context';
import {
  useUnsavedChanges,
  type DetailsField,
  type DraftChange,
} from '@/routes/library/automation-tree/unsaved-changes';

/**
 * Renders the subtitle's button and its list.
 *
 * @returns The button.
 */
export function ChangesMenu() {
  const { t } = useTranslation();
  const house = useEditorHouse();
  const changes = useUnsavedChanges();
  const actions = useTreeActions();
  const openOverlay = useEditor((state) => state.openOverlay);

  const fieldWords: Record<DetailsField, string> = {
    name: t('automationTree.changes.name', 'Name'),
    icon: t('automationTree.changes.icon', 'Icon'),
    description: t('automationTree.details.description', 'Description'),
    mode: t('automationTree.details.running', 'If already running'),
    maxRuntimeMs: t('automationTree.details.stopAfter', 'Max run time'),
  };
  const kindWords = {
    changed: t('automationTree.changes.changed', 'changed'),
    added: t('automationTree.changes.added', 'added'),
    removed: t('automationTree.changes.removed', 'removed'),
  } as const;

  /**
   * One change as a row of the list.
   *
   * @param change - The change.
   * @returns The row.
   */
  const rowOf = (change: DraftChange): MenuItem => {
    if (change.kind === 'details') {
      return {
        id: `details-${change.field}`,
        label: fieldWords[change.field],
        description: t('automationTree.changes.detailsChanged', 'Details · changed'),
        icon: 'sliders-horizontal',
        tone: 'warning',
        /** Opens Details, where the field is. */
        onSelect: () => {
          openOverlay('details');
        },
      };
    }

    const face = faceOf(change.block, change.family, house.names);
    const zone =
      change.family === 'trigger'
        ? t('automationTree.changes.trigger', 'Trigger')
        : change.family === 'condition'
          ? t('automationTree.changes.condition', 'Condition')
          : face.kind;

    return {
      id: change.id,
      label: face.summary,
      description: `${zone} · ${kindWords[change.kind]}`,
      icon: face.glyph,
      tone: 'warning',
      isStruck: change.kind === 'removed',
      /** Shows the block on the tree. */
      onSelect: () => {
        actions.show(change.id);
      },
    };
  };

  const words = t('automationTree.changes.count', {
    count: changes.count,
    defaultValue_one: '{{count}} unsaved change',
    defaultValue_other: '{{count}} unsaved changes',
  });
  const items = changes.items.map(rowOf);

  return (
    <Menu
      align="start"
      width="wide"
      heading={
        items.length === 0
          ? t('automationTree.changes.reordered', 'The order of the blocks changed')
          : words
      }
      items={items}
      trigger={({ isOpen, toggle, buttonRef }) => (
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          title={t('automationTree.changes.see', 'See what changed')}
          onClick={toggle}
          className={cn(
            '-mx-1 -my-0.5 inline-flex items-center gap-0.5 rounded-[6px] px-1 py-0.5 text-warning',
            'transition-colors duration-120 hover:bg-warning-soft',
            isOpen && 'bg-warning-soft',
          )}
        >
          {words}
          <AppIcon id="chevron-down" size={12} />
        </button>
      )}
    />
  );
}
