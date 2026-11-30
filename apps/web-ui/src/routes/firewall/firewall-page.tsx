/**
 * System › Firewall: every connection to and from Nebula, what it lets in and what it stops (HANDOFF_FIREWALL.md
 * §10.1, board FW-Page). The header for now; the tiles, the map, the traffic and the activity come with the data
 * netwatch reads (PLAN_FIREWALL.md F3).
 */
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { Button, PageHeader } from '@nebulahome/ui';

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function FirewallPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="page-scroll flex min-h-0 min-w-0 grow flex-col gap-5 pt-6 pb-10">
      <PageHeader
        title={t('firewall.page.title', 'Firewall')}
        actions={
          <Button variant="ghost" onClick={() => void navigate('/settings/network/firewall')}>
            {t('firewall.page.rules', 'Rules')}
          </Button>
        }
      />
      <p className="text-ui text-foreground-muted">
        {t(
          'firewall.page.lead',
          'Every connection to and from Nebula: its ports, the containers it installed and what it opens.',
        )}
      </p>
    </div>
  );
}
