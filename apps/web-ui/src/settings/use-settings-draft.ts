/**
 * Changing the server's settings on a page: what is stored, what is being changed, and saving it.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import type { JsonValue, SettingsResponse, SettingView } from '@nebulahome/contracts';

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { fetchServerSettings, SETTINGS_QUERY_KEYS, updateServerSettings } from '@/settings/api';

/** The settings as a page changes them. */
export type SettingsDraft = {
  readonly isPending: boolean;

  /** Why the settings could not be read; null while they can. */
  readonly loadError: Error | null;

  /** Each setting as the server holds it, by key. */
  readonly stored: ReadonlyMap<string, SettingView>;

  /** Each value as the page shows it: the change where there is one. */
  readonly effective: ReadonlyMap<string, JsonValue>;

  /** The changes alone. */
  readonly draft: Readonly<Record<string, JsonValue>>;
  readonly error: string | undefined;
  readonly isBusy: boolean;
  readonly edit: (key: string, value: JsonValue) => void;
  readonly discard: () => void;
  readonly save: () => void;
};

/**
 * Reads the server's settings and holds the changes made to them until they are saved.
 *
 * @param onSaved - Runs once the changes are saved, before they are forgotten.
 * @returns The settings and what changes them.
 */
export function useSettingsDraft(
  onSaved?: (changes: Readonly<Record<string, JsonValue>>) => Promise<void>,
): SettingsDraft {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Readonly<Record<string, JsonValue>>>({});
  const [error, setError] = useState<string | undefined>(undefined);
  const [isBusy, setBusy] = useState(false);
  const settings = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.server,
    queryFn: signalled(fetchServerSettings),
  });
  const stored = new Map((settings.data?.items ?? []).map((item) => [item.key, item]));

  return {
    isPending: settings.isPending,
    loadError: settings.error,
    stored,
    effective: new Map<string, JsonValue>(
      [...stored].map(([key, item]) => [key, key in draft ? (draft[key] ?? null) : item.value]),
    ),
    draft,
    error,
    isBusy,

    /**
     * Records an edit, or forgets it when the value goes back to what the server holds.
     *
     * Keeping the draft to genuinely changed keys is what makes "unsaved changes" mean something:
     * a person who opens a dropdown and picks the value that was already there has changed
     * nothing, and the page should agree with them.
     *
     * @param key - Which setting.
     * @param value - Its new value.
     */
    edit: (key, value) => {
      const isStored = JSON.stringify(stored.get(key)?.value) === JSON.stringify(value);

      setError(undefined);
      setDraft(
        Object.fromEntries([
          ...Object.entries(draft).filter(([each]) => each !== key),
          ...(isStored ? [] : [[key, value] as const]),
        ]),
      );
    },

    /** Throws the changes away. */
    discard: () => {
      setDraft({});
      setError(undefined);
    },

    /** Sends the changes. */
    save: () => {
      setError(undefined);
      setBusy(true);

      void (async (): Promise<void> => {
        try {
          const answer = await updateServerSettings(draft);

          queryClient.setQueryData<SettingsResponse>(SETTINGS_QUERY_KEYS.server, answer);
          await onSaved?.(draft);
          setDraft({});
        } catch (cause: unknown) {
          setError(toMessage(cause));
        } finally {
          setBusy(false);
        }
      })();
    },
  };
}
