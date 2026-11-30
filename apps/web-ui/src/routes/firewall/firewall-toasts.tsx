/**
 * What the firewall did that every page says (HANDOFF_FIREWALL.md §9.4, PLAN_FIREWALL.md F6.2): an address blocked
 * on its own, with Open and Unblock; the location data failing to update. Followed by whoever may read the
 * firewall, wherever they are.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { FIREWALL_QUERY_KEYS } from '@/firewall/api';
import { durationText } from '@/lib/format-time';
import { useLiveTopic } from '@/live/use-live-topic';

import { useFirewallActions } from './firewall-actions';

/**
 * Follows the firewall's toasts when the account may read the firewall.
 *
 * @returns Nothing visible.
 */
export function FirewallToasts() {
  const can = useSession((state) => state.can);
  return can('firewall:read') ? <ToastListener canWrite={can('firewall:write')} /> : null;
}

/**
 * Turns the firewall's events into toasts.
 *
 * @param props - What the account may do.
 * @param props.canWrite - Whether it may unblock.
 * @returns Nothing visible.
 */
function ToastListener(props: { readonly canWrite: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const actions = useFirewallActions();

  useLiveTopic('firewall-events', (message) => {
    if (message.type !== 'firewall_event') return;
    void queryClient.invalidateQueries({ queryKey: FIREWALL_QUERY_KEYS.all });
    const { event } = message;
    if (event.kind === 'geoip_failed') {
      toast.error({
        title: t('firewall.toast.geoipFailed', 'The location data did not update'),
        message: event.error,
        action: {
          label: t('firewall.toast.open', 'Open'),
          /** Does what the button says. */
          onSelect: () => {
            void navigate('/settings/network/firewall');
          },
        },
      });
      return;
    }
    toast.warning({
      title: t('firewall.toast.autoBlocked', '{{target}} was blocked automatically', {
        target: event.target,
      }),
      message: t('firewall.toast.autoFor', '{{reason}} · for {{duration}}', {
        reason:
          event.cause === 'requests'
            ? t('firewall.toast.causeRequests', 'It kept sending after being slowed down')
            : event.cause === 'mqtt'
              ? t('firewall.toast.causeMqtt', '{{n}} failed MQTT sign-ins', { n: event.count })
              : t('firewall.toast.causePasswords', '{{n}} wrong passwords', { n: event.count }),
        duration: durationText(Math.max(0, event.until.getTime() - Date.now())),
      }),
      action: {
        label: t('firewall.toast.open', 'Open'),
        /** Does what the button says. */
        onSelect: () => {
          void navigate(`/firewall?address=${encodeURIComponent(event.remote)}`);
        },
      },
      ...(props.canWrite
        ? {
            secondaryAction: {
              label: t('firewall.address.unblock', 'Unblock'),
              /** Does what the button says. */
              onSelect: () => {
                actions.unblock(event.target);
              },
            },
          }
        : {}),
    });
  });

  return null;
}
