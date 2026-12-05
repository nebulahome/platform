/**
 * A package's or an integration's card's settings: a title of its own, and the options it
 * declares for the card, in the setup grammar every form of the interface speaks (PACKAGES.md 3).
 *
 * The options are the card's own - which camera a timeline shows, which room a player plays in -
 * and are kept in the layout with the card. Each change is checked as the API checks a setup, and
 * reaches the card only once it is valid: a card is never drawn with options its extension would
 * refuse. An extension that is not installed keeps what was chosen, and says so.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DashboardCard, DashboardExtensionCard, SetupGroup } from '@nebulahome/contracts';
import { PanelNote, TextField } from '@nebulahome/ui';

import { withCardVendor } from '@/library/device-match';
import { initialDraft, toValues, type SetupDraft } from '@/library/setup-values';
import { declaredCardOf, type DashboardData } from '@/routes/dashboard/use-dashboard-data';
import { SetupForm } from '@/routes/library/setup-form';

/** What the settings need. */
export type ExtensionCardSettingsProps = {
  readonly card: DashboardExtensionCard;
  readonly data: DashboardData;
  readonly onChange: (update: (current: DashboardCard) => DashboardCard) => void;
};

/**
 * Renders the settings.
 *
 * @param props - See {@link ExtensionCardSettingsProps}.
 * @returns The fields.
 */
export function ExtensionCardSettings(props: ExtensionCardSettingsProps) {
  const { t } = useTranslation();

  const { card, data, onChange } = props;
  const found =
    card.source.kind === 'package'
      ? data.packageById.get(card.source.id)
      : data.vendorById.get(card.source.id);
  const declared = declaredCardOf(card, data);
  const options = declared?.options ?? [];
  const group: SetupGroup = {
    constants: {},
    fields: card.source.kind === 'integration' ? withCardVendor(options, card.source.id) : options,
  };
  const [draft, setDraft] = useState<SetupDraft>(() => initialDraft(group, card.options));
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});

  return (
    <div className="flex flex-col gap-3.5">
      <TextField
        label={t('dashboard.extensionCardSettings.title', 'Title')}
        size="compact"
        value={card.title ?? ''}
        placeholder={declared?.name ?? card.cardId}
        hint={
          declared === undefined
            ? t('dashboard.extensionCardSettings.emptyForItsOwnName', 'Empty for its own name.')
            : t('dashboard.extensionCardSettings.emptyForName', 'Empty for {{name}}.', {
                name: declared.name,
              })
        }
        onChange={(event) => {
          const title = event.target.value;

          onChange((current) =>
            current.type === 'extension'
              ? { ...current, title: title.trim() === '' ? null : title }
              : current,
          );
        }}
      />

      {declared === undefined ? (
        <PanelNote>
          {found === undefined
            ? t(
                'dashboard.extensionCardSettings.isNotInstalled',
                '{{name}} is not installed: what this card was set to is kept for when it is.',
                { name: card.source.id },
              )
            : t(
                'dashboard.extensionCardSettings.nameVersionNoLonger',
                '{{name}} {{version}} no longer has this card.',
                { name: found.name, version: found.version },
              )}
        </PanelNote>
      ) : (
        <SetupForm
          group={group}
          draft={draft}
          errors={errors}
          kept={[]}
          onChange={(key, value) => {
            const next = { ...draft, [key]: value };
            const read = toValues(group, next, 'complete');

            setDraft(next);
            setErrors(read.errors);

            if (Object.keys(read.errors).length === 0) {
              onChange((current) =>
                current.type === 'extension' ? { ...current, options: read.values } : current,
              );
            }
          }}
        />
      )}
    </div>
  );
}
