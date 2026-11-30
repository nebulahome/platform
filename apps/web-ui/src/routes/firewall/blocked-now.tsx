/**
 * "Blocked right now" on the firewall's page (HANDOFF_FIREWALL.md §10.1, PLAN_FIREWALL.md F6.2): the blocks that
 * end, by hand or automatic, the soonest first, each with the ring of the time it has left and Unblock; "All
 * rules" opens the settings. Nothing shows while nothing is blocked for a while.
 */
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { AppIcon, Button, useNow } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { durationText } from '@/lib/format-time';
import { RuleMark, useFirewallRules } from '@/routes/settings/firewall-rules';

import { ruleTargetText, useFirewallActions } from './firewall-actions';
import { FirewallCard } from './firewall-ui';

/** The most blocks the card shows. */
const SHOWN = 6;

/**
 * The card.
 *
 * @returns The card, or nothing.
 */
export function BlockedNow() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const can = useSession((state) => state.can);
  const actions = useFirewallActions();
  const now = useNow(30_000);
  const rules = useFirewallRules();
  const timed = (rules.data ?? [])
    .filter((rule) => rule.kind !== 'allow' && rule.until !== null && rule.until.getTime() > now)
    .sort((a, b) => (a.until?.getTime() ?? 0) - (b.until?.getTime() ?? 0));
  if (timed.length === 0) return null;

  return (
    <FirewallCard
      title={t('firewall.blocked.title', 'Blocked right now')}
      sub={t('firewall.blocked.sub', 'Blocks that end on their own, the soonest first.')}
      right={
        <Button variant="ghost" onClick={() => void navigate('/settings/network/firewall')}>
          {t('firewall.blocked.allRules', 'All rules')}
          <AppIcon id="chevron-right" className="size-4" />
        </Button>
      }
    >
      <div className="mt-3 border-t border-border">
        {timed.slice(0, SHOWN).map((rule) => (
          <div
            key={rule.id}
            className="flex items-center gap-3.5 border-t border-border px-5 py-3 first:border-t-0"
          >
            <RuleMark rule={rule} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-mono text-ui text-foreground">{ruleTargetText(rule)}</span>
              <span className="truncate text-caption text-foreground-subtle">
                {[rule.note, rule.org].filter((part) => part !== null && part !== '').join(' · ')}
              </span>
            </span>
            <span className="font-mono text-caption text-foreground-muted">
              {t('settings.firewall.ruleLeft', '{{left}} left', {
                left: durationText(Math.max(0, (rule.until?.getTime() ?? now) - now)),
              })}
            </span>
            {can('firewall:write') ? (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  actions.unblock(rule.target ?? `AS${String(rule.asn)}`);
                }}
              >
                {t('firewall.address.unblock', 'Unblock')}
              </Button>
            ) : null}
          </div>
        ))}
      </div>
    </FirewallCard>
  );
}
