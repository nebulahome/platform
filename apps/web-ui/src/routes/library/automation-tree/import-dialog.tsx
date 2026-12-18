/**
 * What an automation brought in from a file does to the one being edited (Appendix C §4.5): its
 * actions added at the end, keeping what is here, or everything replaced by the file's - triggers,
 * conditions and actions. Either way one step for Undo, and not saved until Save.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, Modal, ModalActions, RadioGroup, toast } from '@nebulahome/ui';

import { draftFrom } from '@/library/automation-draft';
import type { ImportedAutomation } from '@/library/ha-import';
import { useEditorStore } from '@/routes/library/automation-tree/editor-store';

/** What the import does. */
type ImportWay = 'append' | 'replace';

/**
 * Renders the choice for an automation brought in.
 *
 * @param props - The automation brought in, and what closes the dialog.
 * @param props.item - The automation, or null while there is none.
 * @param props.onClose - Closes the dialog.
 * @returns The dialog.
 */
export function ImportDialog(props: {
  readonly item: ImportedAutomation | null;
  readonly onClose: () => void;
}) {
  const { item, onClose } = props;
  const { t } = useTranslation();
  const store = useEditorStore();
  const [way, setWay] = useState<ImportWay>('append');
  const read = item === null ? null : draftFrom(item);

  return (
    <Modal
      isOpen={item !== null}
      size="brief"
      layout="card"
      title={t('automationTree.import.title', 'Import')}
      description={
        read === null
          ? undefined
          : t(
              'automationTree.import.summary',
              '{{name}} · {{triggers}} · {{conditions}} · {{actions}}',
              {
                name: read.name,
                triggers: t('automationTree.import.triggers', {
                  count: read.triggers.length,
                  defaultValue_one: '{{count}} trigger',
                  defaultValue_other: '{{count}} triggers',
                }),
                conditions: t('automationTree.import.conditions', {
                  count: read.if.length,
                  defaultValue_one: '{{count}} condition',
                  defaultValue_other: '{{count}} conditions',
                }),
                actions: t('automationTree.import.actions', {
                  count: read.then.length,
                  defaultValue_one: '{{count}} action',
                  defaultValue_other: '{{count}} actions',
                }),
              },
            )
      }
      onClose={onClose}
      footer={
        <ModalActions>
          <Button variant="bare" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            onClick={() => {
              if (read === null) {
                return;
              }

              store
                .getState()
                .edit(
                  (current) =>
                    way === 'append'
                      ? { ...current, then: [...current.then, ...read.then] }
                      : { ...current, triggers: read.triggers, if: read.if, then: read.then },
                  { select: null },
                );
              onClose();
              toast.success({
                title:
                  way === 'append'
                    ? t('automationTree.import.added', {
                        count: read.then.length,
                        defaultValue_one: 'Added {{count}} action at the end',
                        defaultValue_other: 'Added {{count}} actions at the end',
                      })
                    : t('automationTree.import.imported', 'Imported'),
                message: t('automationTree.import.saveToKeep', 'Save to keep it.'),
                action: {
                  label: t('common.undo', 'Undo'),
                  /** Takes the import back. */
                  onSelect: () => {
                    store.getState().undo();
                  },
                },
              });
            }}
          >
            <AppIcon id="check" size={14} />
            {t('automationTree.import.import', 'Import')}
          </Button>
        </ModalActions>
      }
    >
      <RadioGroup
        label={t('automationTree.import.way', 'What it does')}
        isLabelHidden
        look="cards"
        options={[
          {
            value: 'append',
            label: t('automationTree.import.append', 'Add its actions at the end'),
            note: t(
              'automationTree.import.appendNote',
              'Keeps what is here; its triggers and conditions are left out.',
            ),
          },
          {
            value: 'replace',
            label: t('automationTree.import.replace', 'Replace everything'),
            note: t(
              'automationTree.import.replaceNote',
              'Triggers, conditions and actions become the file’s. Undo brings them back.',
            ),
          },
        ]}
        value={way}
        onChange={setWay}
      />
    </Modal>
  );
}
