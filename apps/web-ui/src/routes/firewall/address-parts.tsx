/**
 * The pieces an address is shown with (HANDOFF_FIREWALL.md §10.3): the block that says what the firewall does
 * with it and offers the one action that makes sense there (board FW-Address-States), its bars of the last two
 * hours, and one line of its requests, events and connections.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type {
  AddressState,
  FirewallAddressDetail,
  FirewallRequestItem,
} from '@nebulahome/contracts';
import { AppIcon, Button, cn, useNow, type UiIconId } from '@nebulahome/ui';

import { eventText, requestResultText, serviceName } from '@/firewall/firewall-text';
import { clockText, durationText, shortTime } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';

import { useFirewallActions } from './firewall-actions';

/** How each state looks: its icon and its colours. */
const STATE_LOOK: Readonly<
  Record<AddressState, { icon: UiIconId; box: string; card: string; text: string }>
> = {
  let_in: {
    icon: 'arrow-down-left',
    box: 'bg-primary/12 text-primary',
    card: 'border-primary/40 bg-primary/5',
    text: 'text-primary',
  },
  person: {
    icon: 'user-round',
    box: 'bg-tag-amber/12 text-tag-amber',
    card: 'border-tag-amber/40 bg-tag-amber/5',
    text: 'text-tag-amber',
  },
  lan: {
    icon: 'house',
    box: 'bg-tag-teal/12 text-tag-teal',
    card: 'border-tag-teal/40 bg-tag-teal/5',
    text: 'text-tag-teal',
  },
  device: {
    icon: 'cpu',
    box: 'bg-tag-teal/12 text-tag-teal',
    card: 'border-tag-teal/40 bg-tag-teal/5',
    text: 'text-tag-teal',
  },
  trusted: {
    icon: 'lock-keyhole',
    box: 'bg-primary/12 text-primary',
    card: 'border-primary/40 bg-primary/5',
    text: 'text-primary',
  },
  country: {
    icon: 'globe',
    box: 'bg-tag-orange/12 text-tag-orange',
    card: 'border-tag-orange/40 bg-tag-orange/5',
    text: 'text-tag-orange',
  },
  rule: {
    icon: 'ban',
    box: 'bg-danger-soft text-danger',
    card: 'border-danger-line bg-danger/5',
    text: 'text-danger',
  },
  auto: {
    icon: 'bot',
    box: 'bg-warning-soft text-warning',
    card: 'border-warning-line bg-warning/5',
    text: 'text-warning',
  },
  allowed: {
    icon: 'shield-check',
    box: 'bg-success-soft text-success',
    card: 'border-success/40 bg-success/5',
    text: 'text-success',
  },
  opened: {
    icon: 'arrow-up-right',
    box: 'bg-tag-cyan/12 text-tag-cyan',
    card: 'border-tag-cyan/40 bg-tag-cyan/5',
    text: 'text-tag-cyan',
  },
};

/**
 * A state's colour, for a pill of the address list.
 *
 * @param state - The state.
 * @returns Its text class.
 */
export function stateTextClass(state: AddressState): string {
  return STATE_LOOK[state].text;
}

/**
 * A state as the address list says it.
 *
 * @param state - The state.
 * @param t - The translator.
 * @returns Its words.
 */
export function stateLabel(state: AddressState, t: ReturnType<typeof useTranslation>['t']): string {
  switch (state) {
    case 'let_in':
      return t('firewall.state.letIn', 'Let in');
    case 'person':
      return t('firewall.state.person', 'A person of the house');
    case 'lan':
      return t('firewall.state.lan', 'Your network');
    case 'device':
      return t('firewall.state.device', 'A device of your network');
    case 'trusted':
      return t('firewall.state.trusted', 'Trusted');
    case 'country':
      return t('firewall.state.country', 'Stopped by your country rule');
    case 'rule':
      return t('firewall.state.rule', 'Blocked by a rule');
    case 'auto':
      return t('firewall.state.auto', 'Blocked automatically');
    case 'allowed':
      return t('firewall.state.allowed', 'Always allowed');
    case 'opened':
      return t('firewall.state.opened', 'Reached by Nebula');
  }
}

/**
 * The block of an address's dialog that says what the firewall does with it.
 *
 * @param props - The address, and what opens the block dialog.
 * @param props.detail - What the firewall knows of it.
 * @param props.canWrite - Whether the reader may change the firewall.
 * @param props.onBlock - Opens the block dialog.
 * @returns The block.
 */
export function AddressStatusCard(props: {
  readonly detail: FirewallAddressDetail;
  readonly canWrite: boolean;
  readonly onBlock: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const actions = useFirewallActions();
  const now = useNow(30_000);
  const { detail, canWrite } = props;
  const { status } = detail;
  const look = STATE_LOOK[status.state];
  const country = detail.country === null ? null : regionName(detail.country);
  const left =
    status.until === null ? null : durationText(Math.max(0, status.until.getTime() - now));
  const isV6 = detail.remote.includes(':');
  // Unblock removes a block that names this very address; a range or a network is changed in its rule.
  const isOwnBlock =
    status.ruleTarget !== null &&
    !status.ruleTarget.includes('/') &&
    !status.ruleTarget.startsWith('AS');

  const block = (
    <Button variant="danger" size="compact" onClick={props.onBlock}>
      <AppIcon id="ban" className="size-3.5" />
      {t('firewall.address.block', 'Block…')}
    </Button>
  );
  const openRule =
    status.ruleId === null ? null : (
      <Button
        variant="ghost"
        size="compact"
        onClick={() => {
          if (status.ruleId !== null) actions.openRule(status.ruleId);
        }}
      >
        {t('firewall.address.openRule', 'Open the rule')}
      </Button>
    );
  const unblock = (
    <Button
      variant="ghost"
      size="compact"
      onClick={() => {
        actions.unblock(status.ruleTarget ?? detail.remote);
      }}
    >
      {t('firewall.address.unblock', 'Unblock')}
    </Button>
  );

  let title: string;
  let text: string;
  let buttons: ReactNode = null;
  switch (status.state) {
    case 'let_in':
      title =
        country === null
          ? t('firewall.address.letIn', 'Let in')
          : t('firewall.address.letInFrom', 'Let in · {{country}} is allowed', { country });
      text =
        status.failedSignIns > 0
          ? t(
              'firewall.address.letInFailed',
              '{{n}} wrong passwords in the last 10 minutes. Too many and it is blocked automatically.',
              { n: status.failedSignIns },
            )
          : t('firewall.address.letInText', 'Nothing it did looks wrong.');
      buttons = canWrite ? block : null;
      break;
    case 'person':
      title = t('firewall.address.person', '{{name}}, signed in from here', {
        name: status.name ?? '',
      });
      text = t(
        'firewall.address.personText',
        'Blocking it signs {{name}} out of this server until the address changes.',
        { name: status.name ?? '' },
      );
      buttons = (
        <>
          <Button variant="ghost" size="compact" onClick={() => void navigate('/settings/people')}>
            {t('firewall.address.openPerson', 'Open {{name}}', { name: status.name ?? '' })}
          </Button>
          {canWrite ? block : null}
        </>
      );
      break;
    case 'lan':
    case 'device':
      title = status.name ?? t('firewall.state.lan', 'Your network');
      text = t('firewall.address.lanText', 'Your network is never blocked.');
      break;
    case 'trusted':
      title = status.name ?? t('firewall.state.trusted', 'Trusted');
      text = t(
        'firewall.address.trustedText',
        'It passes the country rule and is never blocked automatically, wherever it runs. A block you add by hand still stops it.',
      );
      buttons = canWrite ? (
        <>
          {status.trusted === null ? null : (
            <Button
              variant="ghost"
              size="compact"
              onClick={() => {
                if (status.trusted !== null) {
                  actions.stopTrusting(status.trusted.kind, status.trusted.id, status.name ?? '');
                }
              }}
            >
              {t('firewall.address.stopTrusting', 'Stop trusting')}
            </Button>
          )}
          {block}
        </>
      ) : null;
      break;
    case 'country':
      title = t('firewall.address.country', 'Not let in · your country rule');
      text = t(
        'firewall.address.countryText',
        '{{country}} is not in your list. Allowing this address lets it in from anywhere.',
        { country: country ?? t('firewall.address.unknownCountry', 'Its country') },
      );
      buttons = canWrite ? (
        <Button
          variant="ghost"
          size="compact"
          onClick={() => {
            actions.allow(detail.remote);
          }}
        >
          <AppIcon id="shield-check" className="size-3.5" />
          {t('firewall.address.allow', 'Allow this address')}
        </Button>
      ) : null;
      break;
    case 'rule':
      title =
        status.until === null
          ? t('firewall.address.ruleAlways', 'Blocked until you unblock it')
          : t('firewall.address.ruleUntil', 'Blocked until {{when}}', {
              when: shortTime(status.until),
            });
      text = t('firewall.address.ruleText', 'By the rule {{target}}{{note}}.', {
        target: status.ruleTarget ?? '',
        note: status.note === null ? '' : ` · ${status.note}`,
      });
      buttons = canWrite ? (
        <>
          {openRule}
          {isOwnBlock ? unblock : null}
        </>
      ) : null;
      break;
    case 'auto':
      title =
        isV6 && status.ruleTarget?.endsWith('/64') === true
          ? t('firewall.address.autoV6', 'The whole /64 is blocked · {{left}} left', {
              left: left ?? '',
            })
          : t('firewall.address.auto', 'Blocked automatically · {{left}} left', {
              left: left ?? '',
            });
      text =
        status.note ??
        t(
          'firewall.address.autoText',
          'If it comes back after the block, the next one lasts longer.',
        );
      buttons = canWrite ? (
        <>
          {unblock}
          <Button
            variant="danger"
            size="compact"
            onClick={() => {
              if (status.ruleId !== null) {
                actions.blockForGood(
                  status.ruleId,
                  status.ruleTarget ?? detail.remote,
                  status.until,
                );
              }
            }}
          >
            {t('firewall.address.forGood', 'Block for good')}
          </Button>
        </>
      ) : null;
      break;
    case 'allowed':
      title =
        status.note === null
          ? t('firewall.address.allowed', 'Always allowed')
          : t('firewall.address.allowedNote', 'Always allowed · {{note}}', { note: status.note });
      text = t(
        'firewall.address.allowedText',
        'Let in from a country you don’t allow, and never blocked automatically.',
      );
      buttons = canWrite ? openRule : null;
      break;
    case 'opened':
      title = t('firewall.address.opened', 'Opened by Nebula');
      text = t(
        'firewall.address.openedText',
        'Connections Nebula makes are never stopped: they are listed so you know where it talks to.',
      );
      break;
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card border px-4 py-3.5',
        look.card,
      )}
    >
      <span
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-tile',
          look.box,
        )}
      >
        <AppIcon id={look.icon} className="size-4.5" />
      </span>
      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-0.5">
        <span className="text-ui font-medium text-foreground">{title}</span>
        <span className="text-ui-sm text-foreground-muted">{text}</span>
      </div>
      {buttons === null ? null : <div className="flex flex-wrap gap-2">{buttons}</div>}
    </div>
  );
}

/**
 * The bars of an address's last two hours: what got in above, what was stopped in orange.
 *
 * @param props - The bars.
 * @param props.bars - 24 bars of five minutes, oldest first.
 * @returns The chart.
 */
export function AddressBars(props: { readonly bars: FirewallAddressDetail['bars'] }) {
  const { bars } = props;
  const max = Math.max(1, ...bars.map((bar) => bar.connections + bar.stopped));
  const first = bars.at(0);
  const middle = bars.at(Math.floor(bars.length / 2));
  const last = bars.at(-1);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-14 items-end gap-0.5" aria-hidden="true">
        {bars.map((bar) => {
          const total = bar.connections + bar.stopped;
          return (
            <div
              key={bar.at.getTime()}
              className="flex h-full flex-1 flex-col justify-end overflow-hidden rounded-t-[3px]"
            >
              {total === 0 ? (
                <div className="h-0.5 bg-border-strong" />
              ) : (
                <>
                  <div
                    className="bg-tag-orange"
                    // eslint-disable-next-line react/forbid-dom-props -- the height is the count
                    style={{ height: `${String((bar.stopped / max) * 100)}%` }}
                  />
                  <div
                    className="bg-primary"
                    // eslint-disable-next-line react/forbid-dom-props -- the height is the count
                    style={{ height: `${String((bar.connections / max) * 100)}%` }}
                  />
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex justify-between font-mono text-caption text-foreground-subtle">
        <span>{first === undefined ? '' : clockText(first.at)}</span>
        <span>{middle === undefined ? '' : clockText(middle.at)}</span>
        <span>{last === undefined ? '' : clockText(last.at)}</span>
      </div>
    </div>
  );
}

/**
 * The colour of a status code.
 *
 * @param status - The code.
 * @returns Its classes.
 */
function statusClass(status: number): string {
  if (status < 300) return 'bg-success-soft text-success';
  if (status < 500) return 'bg-warning-soft text-warning';
  return 'bg-danger-soft text-danger';
}

/**
 * A request's HTTP method, as a small mono box.
 *
 * @param props - The method.
 * @param props.method - GET, POST and so on.
 * @returns The box.
 */
export function RequestMethod(props: { readonly method: string }) {
  return (
    <span className="rounded-check bg-surface-raised px-1.5 font-mono text-caption text-foreground-muted">
      {props.method}
    </span>
  );
}

/**
 * How many times the same thing happened in a row, as "×12".
 *
 * @param props - The count.
 * @param props.count - The times, more than one.
 * @returns The count.
 */
export function RepeatCount(props: { readonly count: number }) {
  return (
    <span className="rounded-pill bg-primary/12 px-1.5 font-mono text-caption text-foreground">
      ×{props.count.toLocaleString()}
    </span>
  );
}

/**
 * A response's status code, in the colour of its class (2xx, 4xx, 5xx).
 *
 * @param props - The code.
 * @param props.status - The code.
 * @returns The code.
 */
export function StatusCode(props: { readonly status: number }) {
  return (
    <span className={cn('rounded-check px-1.5 font-mono text-caption', statusClass(props.status))}>
      {props.status}
    </span>
  );
}

/**
 * A line of the firewall's own among an address's requests: its mark, what it says, its time.
 *
 * @param props - The line.
 * @param props.time - When it happened.
 * @param props.className - Its padding and border, which each list sets.
 * @param props.children - What it says.
 * @returns The line.
 */
export function FirewallEventLine(props: {
  readonly time: Date;
  readonly className: string;
  readonly children: ReactNode;
}) {
  return (
    <div className={cn('flex items-center gap-3 bg-warning/5', props.className)}>
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-tile bg-warning-soft text-warning">
        <AppIcon id="bot" className="size-3.5" />
      </span>
      {props.children}
      <span className="font-mono text-caption text-foreground-subtle">{clockText(props.time)}</span>
    </div>
  );
}

/**
 * One line of an address's requests: a request with its result, a connection with no request, or an event of
 * the firewall.
 *
 * @param props - The item.
 * @param props.item - The item.
 * @returns The line.
 */
export function RequestItemLine(props: { readonly item: FirewallRequestItem }) {
  const { t } = useTranslation();
  const { item } = props;
  if (item.kind === 'event') {
    const text = eventText(item.event, item.details);
    return (
      <FirewallEventLine time={item.time} className="px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-ui-sm font-medium text-warning">{text.title}</span>
          {text.text === '' ? null : (
            <span className="text-caption text-foreground-muted">{text.text}</span>
          )}
        </div>
      </FirewallEventLine>
    );
  }
  if (item.kind === 'connection') {
    const isStopped = item.outcome === 'stopped';
    return (
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-ui-sm text-foreground">
              {t('firewall.requests.connection', 'Connection')}
            </span>
            <span className="text-caption text-foreground-subtle">
              {t('firewall.requests.noRequest', 'no request reached the server')}
            </span>
            {item.connections > 1 ? <RepeatCount count={item.connections} /> : null}
          </span>
          <span
            className={cn(
              'flex items-center gap-1.5 text-caption',
              isStopped ? 'text-tag-orange' : 'text-foreground-muted',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('size-1.5 rounded-full', isStopped ? 'bg-tag-orange' : 'bg-primary')}
            />
            {isStopped
              ? t('firewall.requests.stopped', 'Stopped by the firewall')
              : `${serviceName(item.service)}${item.port === null ? '' : ` · ${String(item.port)}`}`}
          </span>
        </div>
        <span className="font-mono text-caption text-foreground-subtle">
          {clockText(item.lastAt)}
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <RequestMethod method={item.method} />
          <span className="min-w-0 truncate font-mono text-ui-sm text-foreground" title={item.path}>
            {item.path}
          </span>
          {item.repeats > 1 ? <RepeatCount count={item.repeats} /> : null}
        </span>
        <span className="flex items-center gap-2 text-caption text-foreground-muted">
          <StatusCode status={item.status} />
          {requestResultText(item.status, item.path)}
        </span>
      </div>
      <span className="font-mono text-caption text-foreground-subtle">
        {clockText(item.lastAt)}
      </span>
    </div>
  );
}
