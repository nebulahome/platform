/**
 * What the firewall can't do here (boards FW-Watch, FW2-Variants). The blocking notices - not watching, a
 * permission missing, the kernel refusing, watching stopped, every rule paused - stay on the page, one line each,
 * and open in place on "Show how". The informational ones - the country rule waiting for its data, sizes not
 * measured, bridge mode - live in the status pill's popover ({@link infoNotices}).
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallOverview } from '@nebulahome/contracts';
import { AppIcon, Button, cn, Snippet, type UiIconId } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { clockText } from '@/lib/format-time';

/** One notice: its glyph, its title, its one line, and what "Show how" opens. */
export type Notice = {
  readonly key: string;
  readonly icon: UiIconId;
  readonly title: string;
  readonly short: string;
  readonly body?: ReactNode;
};

/**
 * A notice's longer text.
 *
 * @param props - The text.
 * @param props.children - What it says.
 * @returns The paragraph.
 */
function Text(props: { readonly children: ReactNode }) {
  return <p className="m-0 text-ui-sm text-foreground-muted">{props.children}</p>;
}

/**
 * The notices that stop the firewall doing its job.
 *
 * @param overview - The firewall's state.
 * @returns The notices, most serious first; none when it works.
 */
export function blockingNotices(
  overview: FirewallOverview,
): (Notice & { tone: 'warning' | 'danger' })[] {
  const watch = overview.netwatch;
  const notices: (Notice & { tone: 'warning' | 'danger' })[] = [];

  if (watch === null) {
    notices.push({
      key: 'silent',
      tone: 'warning',
      icon: 'shield-alert',
      title: translate('firewall.notice.silentTitle', 'Nebula isn’t watching connections yet'),
      short: translate(
        'firewall.notice.silentShort',
        'The part that reads the connections hasn’t spoken since Nebula started.',
      ),
      body: (
        <Text>
          {translate(
            'firewall.notice.silentText',
            'The part of Nebula that reads the connections hasn’t spoken since Nebula started. It is part of the image from this version on; if this stays after a restart, the log of the Nebula container says why.',
          )}
        </Text>
      ),
    });
  } else if (!watch.canAdmin) {
    notices.push({
      key: 'admin',
      tone: 'warning',
      icon: 'shield-alert',
      title: translate('firewall.notice.adminTitle', 'Nebula can’t see or stop connections'),
      short: translate(
        'firewall.notice.adminShort',
        'The container lacks the NET_ADMIN permission. Two lines in the compose file fix it.',
      ),
      body: (
        <>
          <Text>
            {translate(
              'firewall.notice.adminText',
              'This server was installed before the firewall existed, and its container lacks the NET_ADMIN permission. Add it to the compose file, next to the others, then restart Nebula from the folder of the compose file. Sign-ins and requests are recorded in the meantime.',
            )}
          </Text>
          <Snippet code={'cap_add:\n  - NET_ADMIN'} />
          <Snippet code="docker compose up -d" />
        </>
      ),
    });
  } else if (!watch.canWatch) {
    notices.push({
      key: 'watch',
      tone: 'warning',
      icon: 'shield-alert',
      title: translate('firewall.notice.watchTitle', 'Nebula can’t read the connections'),
      short: translate(
        'firewall.notice.watchText',
        'The kernel didn’t let it read them: {{reason}}',
        {
          reason: watch.reason ?? translate('firewall.notice.noReason', 'no reason given'),
        },
      ),
    });
  } else if (overview.isStale) {
    const time = clockText(watch.at);
    notices.push({
      key: 'stale',
      tone: 'danger',
      icon: 'activity',
      title: translate('firewall.notice.staleTitle', 'Nebula stopped watching at {{time}}', {
        time,
      }),
      short: translate(
        'firewall.notice.staleShort',
        'The rules in place keep working; the numbers stop at {{time}}.',
        { time },
      ),
      body: (
        <Text>
          {translate(
            'firewall.notice.staleText',
            'The numbers on this page stop at {{time}}. The rules in place keep working: nothing gets in that didn’t before. Watching restarts by itself; if this stays, the log of the Nebula container says why.',
            { time },
          )}
        </Text>
      ),
    });
  }

  if (watch?.isPaused === true) {
    notices.push({
      key: 'paused',
      tone: 'warning',
      icon: 'pause',
      title: translate('firewall.notice.pausedTitle', 'Every rule is paused'),
      short: translate('firewall.notice.pausedShort', 'Nebula started with FIREWALL_OFF=1.'),
      body: (
        <Text>
          {translate(
            'firewall.notice.pausedText',
            'Nebula started with FIREWALL_OFF=1, the way back in when you are locked out. Connections are still counted. Remove the variable from the compose file and restart Nebula to turn the rules back on.',
          )}
        </Text>
      ),
    });
  }

  return notices;
}

/**
 * The notices that are good to know: everything else works.
 *
 * @param overview - The firewall's state.
 * @returns The notices, for the pill's popover.
 */
export function infoNotices(overview: FirewallOverview): Notice[] {
  const watch = overview.netwatch;
  const notices: Notice[] = [];

  if (overview.internet === 'countries' && overview.geoip === 'never') {
    notices.push({
      key: 'geoip',
      icon: 'globe',
      title: translate(
        'firewall.notice.geoipTitle',
        'Everyone from the internet can connect for now',
      ),
      short: translate(
        'firewall.notice.geoipShort',
        'The country rule waits for the location data.',
      ),
      body: (
        <Text>
          {translate(
            'firewall.notice.geoipText',
            'The country rule needs the location data, and it isn’t on this server yet. Until it arrives the rule waits. Blocks and automatic blocking keep working.',
          )}
        </Text>
      ),
    });
  }

  if (watch?.canWatch === true && !watch.hasBytes) {
    notices.push({
      key: 'bytes',
      icon: 'gauge',
      title: translate('firewall.notice.bytesTitle', 'Connections are counted, their size isn’t'),
      short: translate('firewall.notice.bytesShort', 'One command on the computer turns it on.'),
      body: (
        <>
          <Text>
            {translate(
              'firewall.notice.bytesText',
              'The computer doesn’t measure how much each connection moves. Turn it on once from a terminal on the computer, and keep it after a restart:',
            )}
          </Text>
          <Snippet code="sudo sysctl -w net.netfilter.nf_conntrack_acct=1" />
          <Snippet code="echo net.netfilter.nf_conntrack_acct=1 | sudo tee /etc/sysctl.d/90-nebula.conf" />
        </>
      ),
    });
  }

  if (watch?.network === 'bridge') {
    notices.push({
      key: 'bridge',
      icon: 'container',
      title: translate('firewall.notice.bridgeTitle', 'Containers aren’t watched on this server'),
      short: translate(
        'firewall.notice.bridgeShort',
        'Bridge mode: only the web interface and MQTT are covered.',
      ),
      body: (
        <Text>
          {translate(
            'firewall.notice.bridgeText',
            'Nebula runs here in bridge mode, so the containers it installed have ports of their own that the firewall can’t see or stop. The web interface and MQTT are covered. Run Nebula with the host network to cover the containers too.',
          )}
        </Text>
      ),
    });
  }

  return notices;
}

/**
 * The words of the toggle that opens a notice.
 *
 * @param props - The toggle.
 * @param props.isOpen - Whether the notice is open.
 * @param props.onToggle - Opens or closes it.
 * @returns The button.
 */
export function ShowHow(props: { readonly isOpen: boolean; readonly onToggle: () => void }) {
  const { t } = useTranslation();
  return (
    <Button variant="bare" size="compact" aria-expanded={props.isOpen} onClick={props.onToggle}>
      {props.isOpen ? t('firewall.notice.less', 'Less') : t('firewall.notice.showHow', 'Show how')}
      <AppIcon id={props.isOpen ? 'chevron-up' : 'chevron-down'} size={14} />
    </Button>
  );
}

/**
 * One blocking notice, one line; "Show how" opens it in place.
 *
 * @param props - The notice.
 * @param props.notice - What it says.
 * @returns The line.
 */
function NoticeLine(props: { readonly notice: Notice & { tone: 'warning' | 'danger' } }) {
  const { notice } = props;
  const [isOpen, setOpen] = useState(false);
  const isDanger = notice.tone === 'danger';

  return (
    <div
      role="status"
      className={cn(
        'flex flex-col rounded-card border px-3.5 py-2.5',
        isDanger ? 'border-danger/35 bg-danger/5' : 'border-warning/35 bg-warning/5',
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={cn(
            'inline-flex size-8 shrink-0 items-center justify-center rounded-field',
            isDanger ? 'bg-danger/12 text-danger' : 'bg-warning/12 text-warning',
          )}
        >
          <AppIcon id={notice.icon} size={16} />
        </span>
        <span className="flex min-w-0 grow flex-col gap-0.5">
          <span className="text-ui font-medium text-foreground">{notice.title}</span>
          <span className="truncate text-ui-sm text-foreground-subtle">{notice.short}</span>
        </span>
        {notice.body === undefined ? null : (
          <ShowHow
            isOpen={isOpen}
            onToggle={() => {
              setOpen(!isOpen);
            }}
          />
        )}
      </div>
      {isOpen ? <div className="flex flex-col gap-2.5 pt-3 pl-11">{notice.body}</div> : null}
    </div>
  );
}

/**
 * Renders the blocking notices that apply.
 *
 * @param props - The firewall's state.
 * @param props.overview - The state.
 * @returns The lines, or nothing.
 */
export function FirewallNotices(props: { readonly overview: FirewallOverview }) {
  const notices = blockingNotices(props.overview);
  return notices.length === 0 ? null : (
    <div className="flex flex-col gap-2.5">
      {notices.map((notice) => (
        <NoticeLine key={notice.key} notice={notice} />
      ))}
    </div>
  );
}
