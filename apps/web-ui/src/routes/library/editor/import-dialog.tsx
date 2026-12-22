/**
 * An editor's Import dialog (Appendix C §4.5): a file dropped or chosen, what it holds, and what it
 * does to the document being edited - added to what is here, or in its place. Either way one step
 * for Undo, and not saved until Save.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, FileDrop, Modal, ModalActions, RadioGroup, toast } from '@nebulahome/ui';

import { useEditorShellStore } from '@/routes/library/editor/document-store';
import { undoAction } from '@/routes/library/editor/undo-action';

/** What the import does with what is here: keeps it, or not. */
export type ImportWay = 'append' | 'replace';

/** What the dialog needs. */
export type ImportDialogProps = {
  readonly isOpen: boolean;

  /** What can be brought in, in a sentence. */
  readonly lead: string;

  /** What the file holds, once one was read. */
  readonly chosen: { readonly name: string; readonly detail: string } | null;

  /** What each way does, in this document's words. */
  readonly ways: Readonly<Record<ImportWay, { readonly label: string; readonly note: string }>>;

  /** Reads a file dropped or chosen. */
  readonly onFile: (file: File) => void;

  /** Edits the document; what the toast then says, or null when it could not be, which it has said. */
  readonly onApply: (way: ImportWay) => string | null;

  readonly onClose: () => void;
};

/**
 * Renders the Import dialog.
 *
 * @param props - See {@link ImportDialogProps}.
 * @returns The dialog.
 */
export function ImportDialog(props: ImportDialogProps) {
  const { isOpen, lead, chosen, ways, onFile, onApply, onClose } = props;
  const { t } = useTranslation();
  const store = useEditorShellStore();
  const [way, setWay] = useState<ImportWay>('append');

  /** Brings the file in, and says so. */
  const apply = (): void => {
    const title = onApply(way);

    if (title === null) {
      return;
    }

    onClose();
    toast.success({
      title,
      message: t('editor.import.saveToKeep', 'Save to apply changes.'),
      action: undoAction(store),
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      size="brief"
      layout="card"
      title={t('editor.import.title', 'Import')}
      description={lead}
      onClose={onClose}
      footer={
        <ModalActions>
          <Button variant="bare" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button disabled={chosen === null} onClick={apply}>
            <AppIcon id="check" size={14} />
            {t('editor.import.import', 'Import')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-4">
        <FileDrop
          accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
          hint={t('editor.import.drop', 'Drop a .json file here or browse')}
          chosen={chosen}
          onFile={onFile}
        />
        <RadioGroup
          label={t('editor.import.way', 'Import mode')}
          isLabelHidden
          look="cards"
          options={[
            { value: 'append', ...ways.append },
            { value: 'replace', ...ways.replace },
          ]}
          value={way}
          onChange={setWay}
        />
      </div>
    </Modal>
  );
}
