/**
 * The side panels of the automation editor and the scene editor: the padded body under a
 * panel's title, and the File panel that exports the one thing being edited or brings a file
 * into the draft.
 */
import type { ReactNode } from 'react';

import { AppIcon, Button, Panel } from '@nebulahome/ui';

import { LibraryImportFlow, type ImportResult } from '@/routes/library/library-import-flow';

/**
 * The body of a side panel: its fields in a column, under the title's line.
 *
 * @param props - What it holds.
 * @param props.children - The fields.
 * @returns The body.
 */
export function PanelBody(props: { readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-t border-border px-5.5 py-4">{props.children}</div>
  );
}

/** What the File panel needs. */
export type FilePanelProps = {
  /** The panel's title: "File". */
  readonly title: string;

  /** What the file is for. */
  readonly note: string;

  readonly exportLabel: string;

  readonly importLabel: string;

  /** Saves the thing as a file. */
  readonly onExport: () => void;

  /** Which kind a file must hold. */
  readonly kind: 'automations' | 'scenes';

  /** Keys the other ones use, so an imported one that would land on one gets a suffix. */
  readonly takenKeys: readonly string[];

  /** Brings what was imported into the draft. */
  readonly onImport: (result: ImportResult) => void;
};

/**
 * Renders the File panel.
 *
 * @param props - See {@link FilePanelProps}.
 * @returns The panel.
 */
export function FilePanel(props: FilePanelProps) {
  const { title, note, exportLabel, importLabel, onExport, kind, takenKeys, onImport } = props;

  return (
    <Panel title={title}>
      <PanelBody>
        <p className="text-caption text-foreground-subtle">{note}</p>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="compact" onClick={onExport}>
            <AppIcon id="download" size={14} />
            {exportLabel}
          </Button>
          <LibraryImportFlow kind={kind} isSingle takenKeys={takenKeys} onImport={onImport}>
            {(choose) => (
              <Button variant="ghost" size="compact" onClick={choose}>
                <AppIcon id="upload" size={14} />
                {importLabel}
              </Button>
            )}
          </LibraryImportFlow>
        </div>
      </PanelBody>
    </Panel>
  );
}
