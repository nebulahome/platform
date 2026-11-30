/**
 * What the firewall can't do here (board FW-Watch): a notice at the top of the page when it can't watch, can't
 * measure sizes, has its rules paused, has no location data for its country rule, stopped watching, or runs in
 * bridge mode. Each says what still works and the one thing to do.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallOverview } from '@nebulahome/contracts';
import { AppIcon, cn, type UiIconId } from '@nebulahome/ui';

import { clockText } from '@/lib/format-time';
import { Snippet } from '@/routes/library/broker-parts';

/** A notice's colour: amber for what needs doing, cyan for what is only said, red for what stopped. */
type NoticeTone = 'warning' | 'info' | 'danger';

/** The classes of each colour: the card and the icon's chip. */
const NOTICE_CLASS: Readonly<Record<NoticeTone, { card: string; chip: string }>> = {
  warning: { card: 'border-warning-line bg-warning-soft', chip: 'bg-warning-soft text-warning' },
  danger: { card: 'border-danger-line bg-danger-soft', chip: 'bg-danger-soft text-danger' },
  info: { card: 'border-tag-cyan/40 bg-tag-cyan/6', chip: 'bg-tag-cyan/14 text-tag-cyan' },
};

/**
 * One notice.
 *
 * @param props - The notice.
 * @param props.tone - Its colour.
 * @param props.icon - Its icon.
 * @param props.title - What happens.
 * @param props.children - What still works, what to do.
 * @returns The notice.
 */
function Notice(props: {
  readonly tone: NoticeTone;
  readonly icon: UiIconId;
  readonly title: string;
  readonly children: ReactNode;
}) {
  const look = NOTICE_CLASS[props.tone];
  return (
    <section
      role={props.tone === 'info' ? 'note' : 'status'}
      className={cn('flex items-start gap-3.5 rounded-card border px-4.5 py-4', look.card)}
    >
      <span
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-field',
          look.chip,
        )}
      >
        <AppIcon id={props.icon} className="size-4.5" />
      </span>
      <div className="flex min-w-0 grow flex-col gap-2">
        <span className="text-ui font-medium text-foreground">{props.title}</span>
        {props.children}
      </div>
    </section>
  );
}

/**
 * A notice's text.
 *
 * @param props - The text.
 * @param props.children - What it says.
 * @returns The paragraph.
 */
function Text(props: { readonly children: ReactNode }) {
  return <p className="m-0 text-ui-sm text-foreground-muted">{props.children}</p>;
}

/**
 * Renders the notices that apply.
 *
 * @param props - The firewall's state.
 * @param props.overview - The state.
 * @returns The notices, or nothing.
 */
export function FirewallNotices(props: { readonly overview: FirewallOverview }) {
  const { t } = useTranslation();
  const { overview } = props;
  const watch = overview.netwatch;
  const notices: ReactNode[] = [];

  if (watch === null) {
    notices.push(
      <Notice
        key="silent"
        tone="warning"
        icon="shield-alert"
        title={t('firewall.notice.silentTitle', 'Nebula isn’t watching connections yet')}
      >
        <Text>
          {t(
            'firewall.notice.silentText',
            'The part of Nebula that reads the connections hasn’t spoken since Nebula started. It is part of the image from this version on; if this stays after a restart, the log of the Nebula container says why.',
          )}
        </Text>
      </Notice>,
    );
  } else if (!watch.canAdmin) {
    notices.push(
      <Notice
        key="admin"
        tone="warning"
        icon="shield-alert"
        title={t('firewall.notice.adminTitle', 'Nebula can’t see or stop connections')}
      >
        <Text>
          {t(
            'firewall.notice.adminText',
            'This server was installed before the firewall existed, and its container lacks the NET_ADMIN permission. Add it to the compose file, next to the others, then restart Nebula from the folder of the compose file. Sign-ins and requests are recorded in the meantime.',
          )}
        </Text>
        <Snippet code={'cap_add:\n  - NET_ADMIN'} />
        <Snippet code="docker compose up -d" />
      </Notice>,
    );
  } else if (!watch.canWatch) {
    notices.push(
      <Notice
        key="watch"
        tone="warning"
        icon="shield-alert"
        title={t('firewall.notice.watchTitle', 'Nebula can’t read the connections')}
      >
        <Text>
          {t('firewall.notice.watchText', 'The kernel didn’t let it read them: {{reason}}', {
            reason: watch.reason ?? t('firewall.notice.noReason', 'no reason given'),
          })}
        </Text>
      </Notice>,
    );
  } else if (overview.isStale) {
    notices.push(
      <Notice
        key="stale"
        tone="danger"
        icon="activity"
        title={t('firewall.notice.staleTitle', 'Nebula stopped watching at {{time}}', {
          time: clockText(watch.at),
        })}
      >
        <Text>
          {t(
            'firewall.notice.staleText',
            'The numbers on this page stop at {{time}}. The rules in place keep working: nothing gets in that didn’t before. Watching restarts by itself; if this stays, the log of the Nebula container says why.',
            { time: clockText(watch.at) },
          )}
        </Text>
      </Notice>,
    );
  }

  if (watch?.isPaused === true) {
    notices.push(
      <Notice
        key="paused"
        tone="warning"
        icon="pause"
        title={t('firewall.notice.pausedTitle', 'Every rule is paused')}
      >
        <Text>
          {t(
            'firewall.notice.pausedText',
            'Nebula started with FIREWALL_OFF=1, the way back in when you are locked out. Connections are still counted. Remove the variable from the compose file and restart Nebula to turn the rules back on.',
          )}
        </Text>
      </Notice>,
    );
  }

  if (overview.internet === 'countries' && overview.geoip === 'never') {
    notices.push(
      <Notice
        key="geoip"
        tone="warning"
        icon="globe"
        title={t('firewall.notice.geoipTitle', 'Everyone from the internet can connect for now')}
      >
        <Text>
          {t(
            'firewall.notice.geoipText',
            'The country rule needs the location data, and it isn’t on this server yet. Until it arrives the rule waits. Blocks and automatic blocking keep working.',
          )}
        </Text>
      </Notice>,
    );
  }

  if (watch?.canWatch === true && !watch.hasBytes) {
    notices.push(
      <Notice
        key="bytes"
        tone="info"
        icon="gauge"
        title={t('firewall.notice.bytesTitle', 'Connections are counted, their size isn’t')}
      >
        <Text>
          {t(
            'firewall.notice.bytesText',
            'The computer doesn’t measure how much each connection moves. Turn it on once from a terminal on the computer, and keep it after a restart:',
          )}
        </Text>
        <Snippet code="sudo sysctl -w net.netfilter.nf_conntrack_acct=1" />
        <Snippet code="echo net.netfilter.nf_conntrack_acct=1 | sudo tee /etc/sysctl.d/90-nebula.conf" />
      </Notice>,
    );
  }

  if (watch?.network === 'bridge') {
    notices.push(
      <Notice
        key="bridge"
        tone="info"
        icon="container"
        title={t('firewall.notice.bridgeTitle', 'Containers aren’t watched on this server')}
      >
        <Text>
          {t(
            'firewall.notice.bridgeText',
            'Nebula runs here in bridge mode, so the containers it installed have ports of their own that the firewall can’t see or stop. The web interface and MQTT are covered. Run Nebula with the host network to cover the containers too.',
          )}
        </Text>
      </Notice>,
    );
  }

  return notices.length === 0 ? null : <div className="flex flex-col gap-3">{notices}</div>;
}
