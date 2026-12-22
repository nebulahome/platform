/**
 * What installing something does, as a list of facts the caller worked out from real data
 * (`install-effects.ts`): what goes in with it, what it talks over, what it needs, whether it ships
 * code. It invents none.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, IconWell, ListRow, RowList, Section } from '@nebulahome/ui';

import type { InstallEffect } from '@/lib/install-effects';

/** What the list needs. */
export type InstallEffectsListProps = {
  readonly effects: readonly InstallEffect[];
};

/**
 * Renders the list, under its heading.
 *
 * @param props - See {@link InstallEffectsListProps}.
 * @returns The section, or nothing when nothing is known.
 */
export function InstallEffectsList(props: InstallEffectsListProps) {
  const { t } = useTranslation();
  const { effects } = props;

  return effects.length === 0 ? null : (
    <Section title={t('catalogue.whatInstallingDoes', 'What installing does')}>
      <RowList>
        {effects.map((effect) => (
          <ListRow
            key={effect.title}
            icon={
              <IconWell tone={effect.tone === 'warning' ? 'warning' : 'neutral'}>
                <AppIcon id={effect.icon} size={17} />
              </IconWell>
            }
            title={effect.title}
            subtitle={<span className="whitespace-normal">{effect.note}</span>}
          />
        ))}
      </RowList>
    </Section>
  );
}
