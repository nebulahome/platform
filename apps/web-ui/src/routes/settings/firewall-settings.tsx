/**
 * Settings › Network › Firewall: who can reach Nebula from the internet, and who can't (HANDOFF_FIREWALL.md §10.4,
 * board FWS-Settings): the firewall's state and its switch, the country rule, the rules, the automatic blocks, the
 * trusted sessions, the proxies and tunnels in front of the server, the location data, and how long things
 * are kept.
 */
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { AppIcon, Button, Loading } from '@nebulahome/ui';

import {
  FirewallAuto,
  FirewallInternet,
  FirewallProxies,
  FirewallStatusCard,
  FirewallTrustedSessions,
} from './firewall-controls';
import { FirewallLocationData } from './firewall-location-data';
import { FirewallRules } from './firewall-rules';
import { RowIcon, SettingsPage, SettingsRow, SettingsSection } from './settings-ui';
import { useFirewallReads } from './use-firewall-reads';

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function FirewallSettings() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isReading, rules } = useFirewallReads();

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

      {isReading ? <Loading size="page" /> : null}

      <FirewallStatusCard rules={rules.data?.length} />
      <FirewallInternet />
      <FirewallRules />
      <FirewallAuto />
      <FirewallTrustedSessions />
      <FirewallProxies />
      <FirewallLocationData />

      {isReading ? null : (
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
      )}
    </SettingsPage>
  );
}
