/**
 * The preferences that belong to this browser.
 *
 * Every control here changes something the moment it is touched - there is no Save, because
 * there is nothing to send anywhere and nothing that can be refused. Seeing the theme change
 * under your hand is the confirmation; a button that said "saved" would be telling you something
 * you had already watched happen.
 *
 * Only preferences something actually reads are on this page. The design drew a density switch
 * and a time format, and neither has anything reading it yet: a control that changes nothing is
 * worse than a missing one, because it costs the person the trouble of deciding.
 */
import { useTranslation } from 'react-i18next';

import { Segmented } from '@nebulahome/ui';

import { defineMessage, text, type Message } from '@/i18n/messages';
import { PinnedPages } from '@/routes/settings/pinned-pages';
import { SettingsPage, SettingsRow, SettingsSection } from '@/routes/settings/settings-ui';
import {
  MOTION_CHOICES,
  THEME_CHOICES,
  THEME_LABELS,
  usePreferences,
  type MotionChoice,
} from '@/settings/preferences';

/** What each motion setting is called on screen. */
const MOTION_LABELS: Readonly<Record<MotionChoice, Message>> = {
  system: defineMessage('settings.interface.motions.system', 'System'),
  full: defineMessage('settings.interface.motions.full', 'Full'),
  reduced: defineMessage('settings.interface.motions.reduced', 'Reduced'),
};

/**
 * Renders the interface preferences.
 *
 * @returns The page.
 */
export function InterfaceSettings() {
  const { t } = useTranslation();
  const theme = usePreferences((state) => state.theme);
  const motion = usePreferences((state) => state.motion);
  const change = usePreferences((state) => state.set);

  return (
    <SettingsPage path="/settings/interface">
      <SettingsSection label={t('settings.interface.appearance', 'Appearance')}>
        <SettingsRow
          searchId="theme"
          title={t('settings.interface.theme', 'Theme')}
          note={t(
            'settings.interface.themeNote',
            'Follows the operating system unless you pick one.',
          )}
          control={
            <Segmented
              label={t('settings.interface.theme', 'Theme')}
              value={theme}
              options={THEME_CHOICES.map((choice) => ({
                value: choice,
                label: text(THEME_LABELS[choice]),
              }))}
              onChange={(next) => {
                change({ theme: next });
              }}
            />
          }
        />

        <SettingsRow
          searchId="motion"
          title={t('settings.interface.motion', 'Motion')}
          note={t(
            'settings.interface.motionNote',
            'Reduced stops the drifting sky behind the sign-in screen and turns the loading mark into a pulse.',
          )}
          control={
            <Segmented
              label={t('settings.interface.motion', 'Motion')}
              value={motion}
              options={MOTION_CHOICES.map((choice) => ({
                value: choice,
                label: text(MOTION_LABELS[choice]),
              }))}
              onChange={(next) => {
                change({ motion: next });
              }}
            />
          }
        />
      </SettingsSection>

      <SettingsSection label={t('settings.interface.sidebar', 'Sidebar')}>
        <PinnedPages />
      </SettingsSection>
    </SettingsPage>
  );
}
