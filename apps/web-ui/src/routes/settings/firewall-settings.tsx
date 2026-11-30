/**
 * Settings › Network › Firewall: who can reach Nebula from the internet, and who can't (HANDOFF_FIREWALL.md §10.4,
 * board FWS-Settings). The location data and how long things are kept for now; the rules and the country choice
 * come with the rules (PLAN_FIREWALL.md F5).
 */
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { AppIcon, Button } from '@nebulahome/ui';

import { FirewallLocationData } from './firewall-location-data';
import { RowIcon, SettingsPage, SettingsRow, SettingsSection } from './settings-ui';

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function FirewallSettings() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <SettingsPage
      path="/settings/network/firewall"
      line={t(
        'settings.firewall.line',
        'Who can reach this server, and who can’t. What happens shows in System › Firewall.',
      )}
    >
      <div>
        <Button variant="ghost" onClick={() => void navigate('/firewall')}>
          {t('settings.firewall.open', 'Open Firewall')}
        </Button>
      </div>

      <FirewallLocationData />

      <SettingsSection label={t('settings.firewall.history', 'History')}>
        <SettingsRow
          leading={
            <RowIcon>
              <AppIcon id="clock" className="size-4.5" />
            </RowIcon>
          }
          title={t(
            'settings.firewall.kept',
            'Requests are kept 7 days, connections 30 days, totals 1 year',
          )}
          note={t('settings.firewall.keptNote', 'Then they are deleted on their own.')}
        />
      </SettingsSection>
    </SettingsPage>
  );
}
