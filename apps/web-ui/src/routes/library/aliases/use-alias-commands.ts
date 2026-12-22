/**
 * What can be done to an alias as a whole, from its row or its own page: enable or disable it, copy
 * it, save it in a file.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { AliasListItem } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { whyFailed } from '@/lib/error-message';
import { duplicateAlias, exportAliases, LIBRARY_QUERY_KEYS, updateAlias } from '@/library/api';
import { saveJsonFile } from '@/library/library-file';

/** What can be done. */
export type AliasCommands = {
  readonly setEnabled: (id: string, isEnabled: boolean) => void;

  /** The alias being enabled or disabled now. */
  readonly busyId: string | null;

  /** Copies it, disabled, and offers to open the copy. */
  readonly duplicate: (alias: Pick<AliasListItem, 'id' | 'name'>) => void;

  /** Saves some in one file; every alias when none is named. */
  readonly exportFile: (aliases: readonly Pick<AliasListItem, 'id' | 'entityId'>[]) => void;
};

/**
 * The commands of the aliases.
 *
 * @returns The commands.
 */
export function useAliasCommands(): AliasCommands {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const enable = useMutation({
    /**
     * Enables an alias, or disables it.
     *
     * @param change - Which, and how.
     * @param change.id - The alias.
     * @param change.isEnabled - Whether it is enabled.
     * @returns The alias.
     */
    mutationFn: async (change: { readonly id: string; readonly isEnabled: boolean }) =>
      updateAlias(change.id, { isEnabled: change.isEnabled }),

    /**
     * Says why it did not change.
     *
     * @param error - What the server answered.
     */
    onError: (error) => {
      toast.error({
        title: t('library.aliases.notChanged', 'Not changed'),
        ...whyFailed(error),
      });
    },

    /** Reads the aliases again. */
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.aliases });
    },
  });
  const copy = useMutation({
    /**
     * Copies an alias.
     *
     * @param alias - Which.
     * @returns The copy.
     */
    mutationFn: async (alias: Pick<AliasListItem, 'id' | 'name'>) =>
      duplicateAlias(
        alias.id,
        t('library.aliases.copyName', '{{name}} (copy)', { name: alias.name }),
      ),

    /**
     * Says it is there, and offers to open it.
     *
     * @param view - The copy.
     */
    onSuccess: async (view) => {
      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.aliases });
      toast.success({
        title: t('automationList.duplicated', 'Duplicated'),
        message: t(
          'automationList.duplicatedNote',
          '“{{name}}” starts disabled so the two do not run twice.',
          { name: view.name },
        ),
        action: {
          label: t('common.open', 'Open'),
          /** Opens the copy. */
          onSelect: () => {
            void navigate(`/aliases/${view.id}`);
          },
        },
      });
    },

    /**
     * Says why it was not copied.
     *
     * @param error - What the server answered.
     */
    onError: (error) => {
      toast.error({ title: t('library.aliases.notCopied', 'Not copied'), ...whyFailed(error) });
    },
  });
  const { mutate: change, isPending, variables } = enable;
  const { mutate: duplicate } = copy;
  const busyId = isPending ? variables.id : null;

  return useMemo(
    (): AliasCommands => ({
      /**
       * Enables an alias, or disables it.
       *
       * @param id - The alias.
       * @param isEnabled - Which.
       */
      setEnabled: (id, isEnabled) => {
        change({ id, isEnabled });
      },
      busyId,
      duplicate,
      /**
       * Exports some aliases to a file.
       *
       * @param aliases - The aliases.
       */
      exportFile: (aliases) => {
        const [only, ...more] = aliases;
        const fileName =
          only === undefined || more.length > 0
            ? 'aliases.json'
            : `${only.entityId.split('.')[1] ?? 'alias'}.aliases.json`;

        exportAliases(aliases.map((alias) => alias.id)).then(
          (file) => {
            saveJsonFile(file, fileName);
            toast.success({ title: t('automationList.exported', 'Exported'), message: fileName });
          },
          (error: unknown) => {
            toast.error({
              title: t('library.aliases.notExported', 'Not exported'),
              ...whyFailed(error),
            });
          },
        );
      },
    }),
    [change, busyId, duplicate, t],
  );
}
