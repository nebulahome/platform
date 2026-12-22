/**
 * The alias as text and back, for the JSON view: the same file Export writes, holding this alias
 * alone. What cannot change here - its key, its type, its device - is refused in words, and so is
 * what is not part of the setup: whether it is enabled, and what its stored values hold.
 */
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import {
  aliasEntryCode,
  aliasesFile,
  aliasFileEntry,
  readAliasFile,
  type AliasCustomField,
  type AliasFileEntry,
  type AliasView,
} from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { stableJson } from '@/lib/stable-json';
import type { AliasDraft } from '@/library/alias-draft';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { carryAliasIds, useAliasStore } from '@/routes/library/aliases/editor/alias-store';
import type { CodeText } from '@/routes/library/editor/code/code-text';
import {
  useCodeSwitch,
  type CodeReading,
  type CodeSwitch,
} from '@/routes/library/editor/code/use-code-switch';

/** Text read back: the draft it holds, or the first problem in it. */
export type AliasCodeCheck =
  | { readonly ok: true; readonly entry: AliasFileEntry }
  | { readonly ok: false; readonly message: string };

/**
 * The alias's entry in a file, as it is being written.
 *
 * @param alias - The alias as saved.
 * @param draft - What is being written.
 * @returns The entry, without what its stored values hold.
 */
export function entryOf(alias: AliasView, draft: AliasDraft): AliasFileEntry {
  return { ...aliasFileEntry({ ...alias, ...draft, area: null }, draft.area), values: {} };
}

/**
 * The alias as text.
 *
 * @param alias - The alias as saved.
 * @param draft - What is being written.
 * @returns The text.
 */
export function aliasToCode(alias: AliasView, draft: AliasDraft): CodeText {
  return {
    text: `${JSON.stringify(aliasesFile([entryOf(alias, draft)]), null, 2)}\n`,
    lines: new Map(),
  };
}

/**
 * Reads edited text back.
 *
 * @param text - The text.
 * @param alias - The alias it must still be.
 * @param customFields - The fields of a package's own type.
 * @returns What it holds, or the first problem in it.
 */
export function readAliasCode(
  text: string,
  alias: AliasView,
  customFields: readonly AliasCustomField[] | undefined,
): AliasCodeCheck {
  const read = readAliasFile(text, () => customFields);

  if (!read.ok) {
    const [problem] = read.problems;

    return {
      ok: false,
      message: [problem?.path ?? '', problem?.message ?? '']
        .filter((part) => part !== '')
        .join(': '),
    };
  }

  const [entry, ...more] = read.file.aliases;

  if (entry === undefined || more.length > 0) {
    return {
      ok: false,
      message: translate('library.aliasPage.fileOne', 'The file must hold this alias alone'),
    };
  }

  const saved = aliasFileEntry(alias, alias.area?.key ?? null);
  const refused =
    entry.key !== alias.key
      ? translate('library.aliasPage.fileKey', 'The key stays {{key}}', { key: alias.key })
      : entry.behavesAs !== alias.behavesAs ||
          stableJson(entry.customType) !== stableJson(alias.customType)
        ? translate('library.aliasPage.fileType', 'The type stays {{type}}', {
            type: alias.behavesAs,
          })
        : stableJson(entry.device) !== stableJson(saved.device)
          ? translate(
              'library.aliasPage.fileDevice',
              'The device stays: make a new alias to move it',
            )
          : entry.isEnabled !== alias.isEnabled
            ? translate(
                'aliasEditor.json.enabled',
                'It is enabled and disabled with its switch, not here',
              )
            : Object.keys(entry.values).length > 0
              ? translate('aliasEditor.json.values', 'A stored value is set in its panel, not here')
              : undefined;

  return refused === undefined ? { ok: true, entry } : { ok: false, message: refused };
}

/**
 * The draft a file entry holds.
 *
 * @param entry - The entry.
 * @param draft - The draft it takes the place of, whose blocks it keeps.
 * @returns The draft.
 */
export function draftFromEntry(entry: AliasFileEntry, draft: AliasDraft): AliasDraft {
  return carryAliasIds(draft, {
    ...draft,
    name: entry.name,
    icon: entry.icon,
    area: entry.area,
    parts: entry.parts,
    code: aliasEntryCode(entry),
    cases: entry.cases,
    ifOneStops: entry.ifOneStops,
    debounceMs: entry.debounceMs,
    display: entry.display,
  });
}

/**
 * Switches the editor between its views, the JSON applied on the way out of it.
 *
 * @returns See {@link CodeSwitch}.
 */
export function useAliasCode(): CodeSwitch {
  const store = useAliasStore();
  const { detail, customFields } = useAliasScope();
  const { alias } = detail;
  const { t } = useTranslation();
  const read = useCallback(
    (text: string): CodeReading => {
      const check = readAliasCode(text, alias, customFields);

      return check.ok
        ? {
            ok: true,

            /** Puts it in the alias. */
            apply: () => {
              store.getState().edit((draft) => draftFromEntry(check.entry, draft));
            },
          }
        : check;
    },
    [store, alias, customFields],
  );

  return useCodeSwitch(read, t('aliasEditor.json.applied', 'The alias now follows the JSON.'));
}
