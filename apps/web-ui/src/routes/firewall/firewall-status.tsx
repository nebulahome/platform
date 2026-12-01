/**
 * The status pill next to the page's title (board FW2-Variants, PLAN_FIREWALL_PAGE.md D2): it says only on, off,
 * paused or not watching. Its info mark opens a popover with what the firewall does - who may connect from the
 * internet, your network, automatic blocking - then the notices that are good to know, then the way to the
 * firewall's settings. With notices, the mark is their count.
 */
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { FirewallOverview } from '@nebulahome/contracts';
import { AppIcon, cn, GroupLabel, Popover, type UiIconId } from '@nebulahome/ui';

import { firewallStanding, internetText } from '@/firewall/firewall-text';

import { useFirewallSettingValues } from '../settings/firewall-controls';

import { infoNotices, ShowHow, type Notice } from './firewall-notices';
import { CountryCode } from './firewall-ui';

/**
 * One rule of the popover: its glyph, its name, what it is.
 *
 * @param props - The rule.
 * @param props.icon - Its glyph.
 * @param props.label - Its name.
 * @param props.note - A line under the name.
 * @param props.children - What it is, on the right.
 * @returns The row.
 */
function RuleRow(props: {
  readonly icon: UiIconId;
  readonly label: string;
  readonly note?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-chip bg-surface-raised text-foreground-muted">
        <AppIcon id={props.icon} size={14} />
      </span>
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span className="text-ui-sm text-foreground">{props.label}</span>
        {props.note === undefined ? null : (
          <span className="text-caption text-foreground-subtle">{props.note}</span>
        )}
      </span>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-ui-sm whitespace-nowrap text-foreground-muted">
        {props.children}
      </span>
    </div>
  );
}

/**
 * One notice of the popover; the first opens on its own.
 *
 * @param props - The notice.
 * @param props.notice - What it says.
 * @param props.isFirst - Whether it starts open.
 * @returns The item.
 */
function NoticeItem(props: { readonly notice: Notice; readonly isFirst: boolean }) {
  const { notice } = props;
  const [isOpen, setOpen] = useState(props.isFirst);

  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-tile border p-3',
        isOpen ? 'border-tag-cyan/25 bg-tag-cyan/4' : 'border-border',
      )}
    >
      <div className="flex items-start gap-2.5">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-chip bg-tag-cyan/12 text-tag-cyan">
          <AppIcon id={notice.icon} size={14} />
        </span>
        <span className="flex min-w-0 grow flex-col gap-0.5 pt-0.5">
          <span className="text-ui-sm font-medium text-foreground">{notice.title}</span>
          {isOpen ? null : (
            <span className="text-caption text-foreground-subtle">{notice.short}</span>
          )}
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
      {isOpen ? <div className="flex flex-col gap-2 pl-9.5">{notice.body}</div> : null}
    </div>
  );
}

/**
 * Renders the pill and, when asked, its popover.
 *
 * @param props - The firewall's state.
 * @param props.overview - The state.
 * @param props.isInitiallyOpen - Opens the popover at once (the gallery).
 * @returns The pill.
 */
export function FirewallStatus(props: {
  readonly overview: FirewallOverview;
  readonly isInitiallyOpen?: boolean;
}) {
  const { t } = useTranslation();
  const { overview } = props;
  const anchor = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(props.isInitiallyOpen === true);
  const { values } = useFirewallSettingValues();
  const standing = firewallStanding(overview);
  const notices = infoNotices(overview);
  const internet = internetText(overview);
  const isOn = standing.tone === 'success';

  /**
   * Whether one kind of automatic block is on.
   *
   * @param key - Its setting.
   * @returns True when on, or when the settings are not read (they are on by default).
   */
  const isAutoOn = (key: string): boolean =>
    (values?.get(key) as { enabled?: boolean } | undefined)?.enabled !== false;
  const autos = [
    isAutoOn('firewall.auto.passwords')
      ? t('firewall.status.autoPasswords', 'wrong passwords')
      : null,
    isAutoOn('firewall.auto.requests')
      ? t('firewall.status.autoRequests', 'too many requests')
      : null,
    isAutoOn('firewall.auto.mqtt') ? t('firewall.status.autoMqtt', 'MQTT sign-ins') : null,
  ].filter((each): each is string => each !== null);

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(!isOpen);
        }}
        className={cn(
          'inline-flex h-7 items-center gap-2 rounded-pill pr-0.75 pl-3 font-sans text-caption font-medium transition-shadow',
          isOn ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning',
          isOpen && (isOn ? 'ring-1 ring-success/40' : 'ring-1 ring-warning/40'),
        )}
      >
        <span aria-hidden="true" className="size-2 rounded-full bg-current" />
        {standing.text}
        {notices.length > 0 ? (
          <span className="inline-flex h-5.5 items-center gap-1 rounded-pill bg-tag-cyan/16 px-2 text-tag-cyan">
            <AppIcon id="info" size={12} />
            {notices.length}
            <span className="sr-only">{t('firewall.status.notices', 'things to know')}</span>
          </span>
        ) : (
          <span className="inline-flex size-5.5 items-center justify-center opacity-85">
            <AppIcon id="info" size={13} />
          </span>
        )}
      </button>

      <Popover
        anchor={anchor}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        label={t('firewall.status.label', 'Firewall status')}
        width={480}
      >
        {/* The popover has a ceiling: what is over it scrolls, the way to the settings stays at the foot. */}
        <div className="flex min-h-0 flex-col">
          <div className="min-h-0 overflow-y-auto overscroll-contain pb-2.5">
            <div className="flex items-center gap-3 px-4 pt-4 pb-3.5">
              <span
                className={cn(
                  'inline-flex size-9.5 shrink-0 items-center justify-center rounded-field',
                  isOn ? 'bg-success/12 text-success' : 'bg-warning/12 text-warning',
                )}
              >
                <AppIcon id={isOn ? 'shield-check' : 'shield-alert'} size={18} />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-title font-medium text-foreground">
                  {isOn
                    ? t('firewall.status.on', 'The firewall is on')
                    : t('firewall.status.notOn', 'The firewall: {{state}}', {
                        state: standing.text,
                      })}
                </span>
                <span className="text-caption text-foreground-subtle">
                  {t('firewall.status.sub', 'Every Nebula port follows these rules')}
                </span>
              </span>
            </div>

            <div className="mx-3 flex flex-col divide-y divide-border rounded-card border border-border bg-well">
              <RuleRow
                icon="globe"
                label={t('firewall.status.internet', 'From the internet')}
                note={
                  internet.kind === 'countries'
                    ? internet.isWaiting
                      ? t('firewall.status.waiting', 'Waiting for the location data')
                      : t('firewall.status.onlyThese', 'Only these countries can connect')
                    : undefined
                }
              >
                {internet.kind === 'countries'
                  ? internet.codes.map((code) => <CountryCode key={code} code={code} isSmall />)
                  : internet.text}
              </RuleRow>
              <RuleRow icon="house" label={t('firewall.status.network', 'Your network')}>
                {t('firewall.status.always', 'Always')}
              </RuleRow>
              <RuleRow
                icon="bot"
                label={t('firewall.status.auto', 'Automatic blocking')}
                note={autos.length === 0 ? undefined : autos.join(', ')}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-1.5 rounded-full',
                    autos.length > 0 ? 'bg-success' : 'bg-foreground-subtle',
                  )}
                />
                {autos.length > 0
                  ? t('firewall.status.autoOn', 'On')
                  : t('firewall.status.autoOff', 'Off')}
              </RuleRow>
            </div>

            {notices.length > 0 ? (
              <div className="flex flex-col gap-2 px-3 pt-4">
                <GroupLabel className="px-1">
                  {t('firewall.status.toKnow', {
                    count: notices.length,
                    defaultValue_one: '{{count}} thing to know',
                    defaultValue_other: '{{count}} things to know',
                  })}
                </GroupLabel>
                {notices.map((notice, index) => (
                  <NoticeItem key={notice.key} notice={notice} isFirst={index === 0} />
                ))}
              </div>
            ) : (
              <span className="flex items-center gap-2 px-4 pt-3.5 text-caption text-foreground-subtle">
                <AppIcon id="circle-check" size={14} className="text-success" />
                {t('firewall.status.nothing', 'Nothing needs your attention')}
              </span>
            )}
          </div>

          <Link
            to="/settings/network/firewall"
            className="m-2 flex shrink-0 items-center gap-2.5 rounded-field bg-surface-raised/60 px-3 py-2.5 text-ui-sm text-foreground transition-colors hover:bg-surface-raised"
          >
            <AppIcon id="sliders-horizontal" size={15} className="text-foreground-subtle" />
            <span className="grow">{t('firewall.status.settings', 'Firewall settings')}</span>
            <AppIcon id="chevron-right" size={14} className="text-foreground-subtle" />
          </Link>
        </div>
      </Popover>
    </>
  );
}
