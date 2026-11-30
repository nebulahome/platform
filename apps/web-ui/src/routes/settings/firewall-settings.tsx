/**
 * Settings › Network › Firewall: who can reach Nebula from the internet, and who can't (HANDOFF_FIREWALL.md §10.4,
 * board FWS-Settings). The header for now; the sections come with the rules (PLAN_FIREWALL.md F5).
 */
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { Button } from '@nebulahome/ui';

import { SettingsPage } from './settings-ui';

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
    </SettingsPage>
  );
}
