/**
 * "Trusted" beside a session or a token (PLAN_FIREWALL.md F5.6, HANDOFF_FIREWALL.md §6.8): it passes the firewall's
 * country rule wherever it connects from. Shown to whoever may change the firewall only.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Switch, toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { FIREWALL_QUERY_KEYS, setFirewallTrusted } from '@/firewall/api';
import { toMessage } from '@/lib/error-message';

/**
 * The switch.
 *
 * @param props - The session or token, and the list to read again.
 * @param props.kind - A session or a token.
 * @param props.id - Its id.
 * @param props.isTrusted - Whether it is trusted now.
 * @param props.listKey - The query of the list it is in.
 * @returns The switch, or nothing without `firewall:write`.
 */
export function TrustedSwitch(props: {
  readonly kind: 'session' | 'token';
  readonly id: string;
  readonly isTrusted: boolean;
  readonly listKey: readonly unknown[];
}) {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const queryClient = useQueryClient();
  const [isBusy, setBusy] = useState(false);
  if (!can('firewall:write')) return null;

  return (
    <span className="flex items-center gap-2 text-caption text-foreground-muted">
      {t('settings.firewall.trustedSwitch', 'Trusted')}
      <Switch
        label={t(
          'settings.firewall.trustedSwitchLabel',
          'Trusted past the firewall’s country rule',
        )}
        isOn={props.isTrusted}
        isBusy={isBusy}
        onChange={(isOn) => {
          setBusy(true);
          void (async (): Promise<void> => {
            try {
              await setFirewallTrusted(props.kind, props.id, isOn);
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: props.listKey }),
                queryClient.invalidateQueries({ queryKey: FIREWALL_QUERY_KEYS.trusted }),
              ]);
            } catch (error) {
              toast.error({
                title: t('settings.firewall.trustFailed', 'Could not change it'),
                message: toMessage(error),
              });
            } finally {
              setBusy(false);
            }
          })();
        }}
      />
    </span>
  );
}
