/**
 * Choosing one or more entities through {@link TargetPicker}.
 *
 * Preserves the entity-only API used by scenes, aliases, and legacy forms while delegating all
 * browsing, search, keyboard navigation, and selection UI to the shared target picker.
 */
import { useTranslation } from 'react-i18next';

import type { EntityView, TargetChoice } from '@nebulahome/contracts';

import { partialEntityId } from '@/library/automation-draft';
import { PICK } from '@/routes/library/targets/pick';
import { TargetPicker } from '@/routes/library/targets/target-picker';

/** What the picker needs. */
export type EntityPickerProps = {
  readonly isOpen: boolean;
  readonly onClose: () => void;

  /** What the dialog asks: `"Which one?"`, `"Add to the scene"`. */
  readonly title?: string;

  /** The addresses already chosen, drawn as chosen when it opens. */
  readonly value?: readonly string[];

  /** Which entities may be chosen; every one unless said otherwise. */
  readonly accept?: ((entity: EntityView) => boolean) | undefined;

  /** Whether several may be chosen at once. */
  readonly isMultiple?: boolean;

  /** Called with what was chosen, when the choice is confirmed. */
  readonly onChoose: (entities: readonly EntityView[]) => void;
};

/**
 * Maps an initial list of entity ids to a {@link TargetChoice}.
 *
 * @param ids - Initially selected entity ids.
 * @returns `null` for empty, `entity` for one, `entities` for two or more.
 */
function choiceOf(ids: readonly string[]): TargetChoice | null {
  const [first] = ids;

  if (first === undefined) {
    return null;
  }

  if (ids.length === 1) {
    return { kind: 'entity', entityId: partialEntityId(first) };
  }

  return { kind: 'entities', entityIds: ids.map(partialEntityId) };
}

/**
 * Renders the entity picker.
 *
 * @param props - See {@link EntityPickerProps}.
 * @returns The dialog.
 */
export function EntityPicker(props: EntityPickerProps) {
  const { t } = useTranslation();
  const {
    isOpen,
    onClose,
    title = t('entityPicker.entityPicker.whichOne', 'Which one?'),
    value = [],
    accept,
    isMultiple = false,
    onChoose,
  } = props;

  return (
    <TargetPicker
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      pick={isMultiple ? PICK.entities : PICK.entity}
      value={choiceOf(value)}
      accept={accept}
      {...(isMultiple
        ? {
            /**
             * Formats the multi-entity confirm label.
             *
             * @param count - Number of selected entities.
             * @returns Translated confirm label.
             */
            confirmLabel: (count: number) =>
              t('entityPicker.entityPicker.addCount', 'Add {{count}}', { count }),
          }
        : {})}
      onChoose={(choice, members) => {
        if (choice.kind === 'entity' || choice.kind === 'entities') {
          onChoose(members);
        }
      }}
    />
  );
}
