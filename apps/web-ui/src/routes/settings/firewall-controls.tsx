/**
 * Settings › Network › Firewall, the parts beside the rules (HANDOFF_FIREWALL.md §10.4, boards FWS-Settings,
 * FWS-States, FWS-Off, FWS-Countries, FWS-Nobody): the firewall's state and its switch, who may connect from the
 * internet, the automatic blocks, and the sessions and tokens trusted past the country rule.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  COUNTRY_CODES,
  FORWARDED_HEADERS,
  type FirewallInternetPolicy,
  type FirewallTrusted,
  type JsonValue,
  type SettingsResponse,
  type TrustedProxy,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  Checkbox,
  cn,
  Modal,
  Note,
  Pill,
  RadioGroup,
  Segmented,
  Switch,
  TextField,
  toast,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Loaded } from '@/components/loaded';
import {
  FIREWALL_QUERY_KEYS,
  fetchFirewallSettings,
  setFirewallTrusted,
  switchFirewall,
  updateFirewallSettings,
} from '@/firewall/api';
import { collator } from '@/i18n/formatters';
import { toMessage } from '@/lib/error-message';
import { relativeTime, shortTime } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';
import { signalled } from '@/lib/signalled';
import { CountryCode } from '@/routes/firewall/firewall-ui';
import { describeUserAgent } from '@/settings/user-agent';

import { RowIcon, SettingsNote, SettingsRow, SettingsSection, UnreadSection } from './settings-ui';
import { useFirewallReads } from './use-firewall-reads';

/**
 * The firewall's settings, by key, and how to change some.
 *
 * @returns The values, and a save that reads them back.
 */
export function useFirewallSettingValues(): {
  readonly values: ReadonlyMap<string, unknown> | null;
  readonly save: (changes: Readonly<Record<string, JsonValue>>) => Promise<boolean>;
} {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const query = useQuery<SettingsResponse>({
    queryKey: FIREWALL_QUERY_KEYS.settings,
    queryFn: signalled(fetchFirewallSettings),
  });
  return {
    values:
      query.data === undefined
        ? null
        : new Map(query.data.items.map((item) => [item.key, item.value])),
    /**
     * Saves some settings, then reads them back.
     *
     * @param changes - The new values, by key.
     * @returns Whether it was saved.
     */
    save: async (changes) => {
      try {
        queryClient.setQueryData(
          FIREWALL_QUERY_KEYS.settings,
          await updateFirewallSettings(changes),
        );
        await queryClient.invalidateQueries({ queryKey: FIREWALL_QUERY_KEYS.status });
        return true;
      } catch (error) {
        toast.error({
          title: t('settings.firewall.saveFailed', 'Could not save it'),
          message: toMessage(error),
        });
        return false;
      }
    },
  };
}

/**
 * The firewall's state and its switch.
 *
 * @param props - How many rules there are.
 * @param props.rules - The rules in force; absent when they could not be read.
 * @returns The card.
 */
export function FirewallStatusCard(props: { readonly rules: number | undefined }) {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const queryClient = useQueryClient();
  const [isAsking, setAsking] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const { isReading, status } = useFirewallReads();
  const overview = status.data;
  if (isReading) return null;
  if (overview === undefined) return <Loaded query={status}>{() => null}</Loaded>;

  const netwatch = overview.netwatch;
  const isPaused = netwatch?.isPaused === true;
  const canAdmin = netwatch?.canAdmin !== false;
  const isOn = overview.enabled || (overview.offUntil !== null && overview.offUntil <= new Date());

  /**
   * Turns the firewall on, or off for a while.
   *
   * @param off - For how long, or null to turn it on.
   */
  const flip = (off: '1h' | 'until-on' | null): void => {
    setBusy(true);
    void (async (): Promise<void> => {
      try {
        queryClient.setQueryData(FIREWALL_QUERY_KEYS.settings, await switchFirewall(off));
        await queryClient.invalidateQueries({ queryKey: FIREWALL_QUERY_KEYS.all });
        setAsking(false);
      } catch (error) {
        toast.error({
          title: t('settings.firewall.switchFailed', 'Could not switch the firewall'),
          message: toMessage(error),
        });
      } finally {
        setBusy(false);
      }
    })();
  };

  const title = isPaused
    ? t('settings.firewall.paused', 'Firewall is paused')
    : isOn
      ? t('settings.firewall.on', 'Firewall is on')
      : t('settings.firewall.off', 'Firewall is off');
  const line = isPaused
    ? t(
        'settings.firewall.pausedLine',
        'The server was started with FIREWALL_OFF=1: every rule waits, connections are still counted.',
      )
    : !canAdmin
      ? t(
          'settings.firewall.noAdmin',
          'Nebula can’t change this computer’s firewall: the container lacks NET_ADMIN. The web interface still follows your rules.',
        )
      : isOn
        ? props.rules === undefined
          ? null
          : t('settings.firewall.onLine', '{{n}} rules', { n: props.rules })
        : overview.offUntil === null
          ? t(
              'settings.firewall.offLine',
              'Off until you turn it back on. Connections are still counted.',
            )
          : t(
              'settings.firewall.offUntil',
              'Back on by itself at {{when}}. Connections are still counted.',
              {
                when: shortTime(overview.offUntil),
              },
            );

  return (
    <Card edge="lit" className="overflow-hidden">
      <div className="flex items-center gap-3.5 px-4 py-4">
        <span
          className={cn(
            'inline-flex size-11 shrink-0 items-center justify-center rounded-tile',
            isOn && !isPaused ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning',
          )}
        >
          <AppIcon id={isOn && !isPaused ? 'shield-check' : 'shield-off'} className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2 text-title font-medium text-foreground">
            {title}
            {netwatch === null ? null : (
              <Pill tone={overview.isStale ? 'warning' : 'success'}>
                {overview.isStale
                  ? t('settings.firewall.notWatching', 'Not watching')
                  : t('settings.firewall.watching', 'Watching Nebula')}
              </Pill>
            )}
          </span>
          {line === null ? null : <span className="text-ui-sm text-foreground-muted">{line}</span>}
        </div>
        <Switch
          label={title}
          isOn={isOn && !isPaused}
          disabled={!can('firewall:write') || isPaused}
          isBusy={isBusy}
          onChange={(next) => {
            if (next) flip(null);
            else setAsking(true);
          }}
        />
      </div>
      <div className="flex items-start gap-2.5 border-t border-border px-4 py-3 text-ui-sm text-foreground-muted">
        <AppIcon id="house" className="mt-0.5 size-4 shrink-0 text-success" />
        <span>
          {t(
            'settings.firewall.homeLine',
            'Your network can always reach the server. Locked out from outside? Restart the server with FIREWALL_OFF=1 and every rule pauses.',
          )}
        </span>
      </div>

      {isAsking ? (
        <OffDialog
          isBusy={isBusy}
          onClose={() => {
            setAsking(false);
          }}
          onOff={flip}
        />
      ) : null}
    </Card>
  );
}

/**
 * Turning the firewall off: for an hour, or until turned back on (board FWS-Off).
 *
 * @param props - What to do.
 * @param props.isBusy - Whether it is being switched.
 * @param props.onClose - Keeps it on.
 * @param props.onOff - Turns it off.
 * @returns The dialog.
 */
function OffDialog(props: {
  readonly isBusy: boolean;
  readonly onClose: () => void;
  readonly onOff: (off: '1h' | 'until-on') => void;
}) {
  const { t } = useTranslation();
  const [span, setSpan] = useState<'1h' | 'until-on'>('1h');
  return (
    <Modal
      isOpen
      onClose={props.onClose}
      layout="card"
      title={t('settings.firewall.offTitle', 'Turn the firewall off')}
      description={t(
        'settings.firewall.offDescription',
        'Every rule stops: blocks, the country rule, Nobody. Connections are still counted.',
      )}
      footer={
        <>
          <Button variant="ghost" onClick={props.onClose}>
            {t('settings.firewall.keepOn', 'Keep it on')}
          </Button>
          <Button
            variant="danger"
            isBusy={props.isBusy}
            onClick={() => {
              props.onOff(span);
            }}
          >
            {t('settings.firewall.turnOff', 'Turn it off')}
          </Button>
        </>
      }
    >
      <RadioGroup
        label={t('settings.firewall.forHowLong', 'For how long')}
        look="cards"
        value={span}
        onChange={setSpan}
        options={[
          {
            value: '1h',
            label: t('settings.firewall.forHour', 'For 1 hour'),
            note: t(
              'settings.firewall.forHourNote',
              'It turns back on by itself, even if nobody is here.',
            ),
          },
          {
            value: 'until-on',
            label: t('settings.firewall.untilOn', 'Until I turn it back on'),
            note: t('settings.firewall.untilOnNote', 'Nothing is stopped until you do.'),
          },
        ]}
      />
    </Modal>
  );
}

/**
 * Who may connect from the internet: everyone, some countries, or nobody.
 *
 * @returns The section.
 */
export function FirewallInternet() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const canWrite = can('firewall:write');
  const { isReading, status, settings } = useFirewallReads();
  const { values, save } = useFirewallSettingValues();
  const [isPicking, setPicking] = useState(false);
  const [isAskingNobody, setAskingNobody] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const callerCountry = status.data?.callerCountry ?? null;
  const label = t('settings.firewall.internet', 'From the internet');
  if (isReading) return null;
  if (values === null) return <UnreadSection label={label} query={settings} />;

  const policy = (values.get('firewall.internet') ?? 'everyone') as FirewallInternetPolicy;
  const countries = (values.get('firewall.countries') ?? []) as readonly string[];

  /**
   * Chooses a policy; Nobody asks first.
   *
   * @param next - The policy.
   */
  const choose = (next: FirewallInternetPolicy): void => {
    if (next === 'nobody') {
      setAskingNobody(true);
      return;
    }
    void save({ 'firewall.internet': next });
  };

  const chips = (
    <div className="flex flex-col gap-2.5 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {countries.map((code) => (
          <span
            key={code}
            className="inline-flex h-8 items-center gap-2 rounded-pill border border-primary/40 bg-primary/8 pr-1.5 pl-2.5 text-ui-sm text-foreground"
          >
            <CountryCode code={code} />
            {regionName(code)}
            {canWrite ? (
              <button
                type="button"
                aria-label={t('settings.firewall.removeCountry', 'Remove {{country}}', {
                  country: regionName(code),
                })}
                className="inline-flex size-5 items-center justify-center rounded-full text-foreground-subtle hover:text-foreground"
                onClick={() => {
                  // Removing the country this page is connected from closes it: asked first.
                  if (code === callerCountry) setRemoving(code);
                  else
                    void save({ 'firewall.countries': countries.filter((each) => each !== code) });
                }}
              >
                <AppIcon id="x" className="size-3" />
              </button>
            ) : null}
          </span>
        ))}
        {canWrite ? (
          <Button
            variant="ghost"
            size="compact"
            onClick={() => {
              setPicking(true);
            }}
          >
            <AppIcon id="plus" className="size-3.5" />
            {t('settings.firewall.addCountry', 'Add a country')}
          </Button>
        ) : null}
      </div>
      <span className="text-caption text-foreground-subtle">
        {countries.length === 0
          ? t(
              'settings.firewall.noCountries',
              'No country yet: nobody from the internet gets in, except the addresses you allow and trusted sessions.',
            )
          : t(
              'settings.firewall.countriesNote',
              'Addresses you allow and trusted sessions get in from anywhere. Without location data the rule waits.',
            )}
      </span>
    </div>
  );

  return (
    <SettingsSection label={label}>
      <div className="py-3">
        <RadioGroup
          label={label}
          isLabelHidden
          value={policy}
          onChange={(next) => {
            if (canWrite) choose(next);
          }}
          options={[
            {
              value: 'everyone',
              label: t('settings.firewall.everyone', 'Everyone'),
              note: t(
                'settings.firewall.everyoneNote',
                'Anyone can connect. Your rules still stop the addresses you block.',
              ),
            },
            {
              value: 'countries',
              label: t('settings.firewall.countries', 'Only from some countries'),
              note: policy === 'countries' ? chips : undefined,
            },
            {
              value: 'nobody',
              label: t('settings.firewall.nobody', 'Nobody'),
              note: t(
                'settings.firewall.nobodyNote',
                'Only your network and trusted sessions. Any other remote access stops working.',
              ),
            },
          ]}
        />
      </div>

      {isPicking ? (
        <CountriesDialog
          chosen={countries}
          onClose={() => {
            setPicking(false);
          }}
          onSave={(next) => {
            void save({ 'firewall.countries': [...next] }).then((isSaved) => {
              if (isSaved) setPicking(false);
            });
          }}
        />
      ) : null}

      {removing === null ? null : (
        <Modal
          isOpen
          onClose={() => {
            setRemoving(null);
          }}
          layout="card"
          title={t('settings.firewall.removeOwnTitle', 'Remove {{country}}?', {
            country: regionName(removing),
          })}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  void save({
                    'firewall.countries': countries.filter((each) => each !== removing),
                  }).then(() => {
                    setRemoving(null);
                  });
                }}
              >
                {t('settings.firewall.removeOwnAnyway', 'Remove it anyway')}
              </Button>
              <Button
                onClick={() => {
                  setRemoving(null);
                }}
              >
                {t('settings.firewall.removeOwnKeep', 'Keep it')}
              </Button>
            </>
          }
        >
          <Note tone="warning">
            {t(
              'settings.firewall.removeOwnWarning',
              'This page is connected from {{country}}. Without it, this page and every other one from there stop working, unless the session is trusted.',
              { country: regionName(removing) },
            )}
          </Note>
        </Modal>
      )}

      {isAskingNobody ? (
        <Modal
          isOpen
          onClose={() => {
            setAskingNobody(false);
          }}
          layout="card"
          title={t('settings.firewall.nobodyTitle', 'Let nobody in from the internet?')}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setAskingNobody(false);
                }}
              >
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  void save({ 'firewall.internet': 'nobody' }).then(() => {
                    setAskingNobody(false);
                  });
                }}
              >
                {t('settings.firewall.nobodyConfirm', 'Let nobody in')}
              </Button>
            </>
          }
        >
          <Note tone="warning">
            {t(
              'settings.firewall.nobodyWarning',
              'If this page is connected from outside your network, it stops working now. Trusted sessions and tokens keep working, and your network always gets in.',
            )}
          </Note>
        </Modal>
      ) : null}
    </SettingsSection>
  );
}

/**
 * Choosing the countries that may connect (board FWS-Countries).
 *
 * @param props - The countries chosen, and what to do.
 * @param props.chosen - The countries now.
 * @param props.onClose - Closes without saving.
 * @param props.onSave - Saves the new list.
 * @returns The dialog.
 */
function CountriesDialog(props: {
  readonly chosen: readonly string[];
  readonly onClose: () => void;
  readonly onSave: (countries: readonly string[]) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(props.chosen));
  const needle = search.trim().toLowerCase();
  const all = [...COUNTRY_CODES]
    .map((code) => ({ code, name: regionName(code) }))
    .filter(
      (each) =>
        needle === '' ||
        each.name.toLowerCase().includes(needle) ||
        each.code.toLowerCase() === needle,
    )
    .sort((a, b) => collator().compare(a.name, b.name));

  return (
    <Modal
      isOpen
      onClose={props.onClose}
      layout="card"
      title={t('settings.firewall.countriesTitle', 'Countries that may connect')}
      description={t('settings.firewall.countriesPicked', '{{n}} chosen', { n: picked.size })}
      footer={
        <>
          <Button variant="ghost" onClick={props.onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            onClick={() => {
              props.onSave([...picked].sort());
            }}
          >
            {t('common.save', 'Save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <TextField
          label={t('settings.firewall.searchCountry', 'Search a country')}
          isLabelHidden
          type="search"
          placeholder={t('settings.firewall.searchCountry', 'Search a country')}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
        />
        <div className="flex max-h-90 flex-col gap-3 overflow-y-auto px-1 py-1">
          {all.map((each) => (
            <Checkbox
              key={each.code}
              label={
                <span className="flex items-center gap-2">
                  <CountryCode code={each.code} />
                  {each.name}
                </span>
              }
              isChecked={picked.has(each.code)}
              onChange={(isChecked) => {
                setPicked((current) => {
                  const next = new Set(current);
                  if (isChecked) next.add(each.code);
                  else next.delete(each.code);
                  return next;
                });
              }}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}

/**
 * When addresses are blocked on their own: the values; the counting comes with the automatic blocks.
 *
 * @returns The section.
 */
export function FirewallAuto() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const canWrite = can('firewall:write');
  const { isReading, settings } = useFirewallReads();
  const { values, save } = useFirewallSettingValues();
  const label = t('settings.firewall.auto', 'Automatic blocking');
  if (isReading) return null;
  if (values === null) return <UnreadSection label={label} query={settings} />;

  const passwords = (values.get('firewall.auto.passwords') ?? { enabled: true, threshold: 10 }) as {
    enabled: boolean;
    threshold: 5 | 10 | 20;
  };
  const requests = (values.get('firewall.auto.requests') ?? { enabled: true }) as {
    enabled: boolean;
  };
  const mqtt = (values.get('firewall.auto.mqtt') ?? { enabled: true }) as { enabled: boolean };

  return (
    <SettingsSection label={label}>
      <SettingsRow
        title={t('settings.firewall.autoPasswords', 'Wrong passwords')}
        note={t(
          'settings.firewall.autoPasswordsNote',
          'Sign-ins that fail from the same address within 10 minutes.',
        )}
        control={
          <Switch
            label={t('settings.firewall.autoPasswords', 'Wrong passwords')}
            isOn={passwords.enabled}
            disabled={!canWrite}
            onChange={(enabled) => {
              void save({ 'firewall.auto.passwords': { ...passwords, enabled } });
            }}
          />
        }
      >
        {passwords.enabled ? (
          <div className="flex flex-col gap-2 pb-1">
            <span className="text-caption text-foreground-subtle">
              {t('settings.firewall.autoThreshold', 'Failed sign-ins before a block')}
            </span>
            <Segmented
              label={t('settings.firewall.autoThreshold', 'Failed sign-ins before a block')}
              value={String(passwords.threshold)}
              disabled={!canWrite}
              onChange={(value) => {
                const threshold = value === '5' ? 5 : value === '20' ? 20 : 10;
                void save({ 'firewall.auto.passwords': { ...passwords, threshold } });
              }}
              options={['5', '10', '20'].map((value) => ({ value, label: value }))}
              className="self-start"
            />
          </div>
        ) : null}
      </SettingsRow>
      <SettingsRow
        title={t('settings.firewall.autoRequests', 'Too many requests')}
        note={t(
          'settings.firewall.autoRequestsNote',
          'Still sending after being slowed down for 5 minutes.',
        )}
        control={
          <Switch
            label={t('settings.firewall.autoRequests', 'Too many requests')}
            isOn={requests.enabled}
            disabled={!canWrite}
            onChange={(enabled) => {
              void save({ 'firewall.auto.requests': { enabled } });
            }}
          />
        }
      />
      <SettingsRow
        title={t('settings.firewall.autoMqtt', 'MQTT sign-ins')}
        note={t(
          'settings.firewall.autoMqttNote',
          '20 failed sign-ins to the MQTT broker within 10 minutes.',
        )}
        control={
          <Switch
            label={t('settings.firewall.autoMqtt', 'MQTT sign-ins')}
            isOn={mqtt.enabled}
            disabled={!canWrite}
            onChange={(enabled) => {
              void save({ 'firewall.auto.mqtt': { enabled } });
            }}
          />
        }
      />
      <SettingsRow
        title={t('settings.firewall.autoLadder', 'How long a block lasts')}
        note={t(
          'settings.firewall.autoLadderNote',
          'The first lasts 15 minutes. Each time the same address comes back, the next one lasts longer: 1 hour, 1 day, 1 week.',
        )}
      />
      <SettingsNote>
        {t(
          'settings.firewall.autoNever',
          'Never blocked automatically: your network, the addresses you allow and trusted sessions. After 30 days without trouble, an address starts again from 15 minutes.',
        )}
      </SettingsNote>
    </SettingsSection>
  );
}

/**
 * The sessions and tokens trusted past the country rule (HANDOFF_FIREWALL.md §6.8).
 *
 * @returns The section.
 */
export function FirewallTrustedSessions() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const canWrite = can('firewall:write');
  const queryClient = useQueryClient();
  const { isReading, trusted } = useFirewallReads();
  const items = trusted.data;
  const label = t('settings.firewall.trusted', 'Trusted sessions');
  if (isReading) return null;
  if (items === undefined) return <UnreadSection label={label} query={trusted} />;

  /**
   * Trusts one, or stops.
   *
   * @param item - The session or token.
   * @param isTrusted - Whether to trust it.
   */
  const flip = (item: FirewallTrusted, isTrusted: boolean): void => {
    void (async (): Promise<void> => {
      try {
        queryClient.setQueryData(
          FIREWALL_QUERY_KEYS.trusted,
          await setFirewallTrusted(item.kind, item.id, isTrusted),
        );
      } catch (error) {
        toast.error({
          title: t('settings.firewall.trustFailed', 'Could not change it'),
          message: toMessage(error),
        });
      }
    })();
  };

  return (
    <SettingsSection label={label}>
      {items.length === 0 ? (
        <SettingsRow title={t('settings.firewall.noSessions', 'No session or token is open')} />
      ) : null}
      {items.map((item) => {
        const name = item.kind === 'session' ? describeUserAgent(item.name) : item.name;
        const where =
          item.lastIp === null
            ? null
            : [
                item.org === null
                  ? t('settings.firewall.fromAddress', 'From {{address}}', { address: item.lastIp })
                  : t('settings.firewall.fromNetwork', 'From {{network}}', { network: item.org }),
                item.country === null ? null : regionName(item.country),
                item.lastSeenAt === null ? null : relativeTime(item.lastSeenAt),
              ]
                .filter((part): part is string => part !== null)
                .join(' · ');
        return (
          <SettingsRow
            key={`${item.kind}-${item.id}`}
            leading={
              <RowIcon>
                <AppIcon
                  id={item.kind === 'token' ? 'lock-keyhole' : 'monitor'}
                  className="size-4.5"
                />
              </RowIcon>
            }
            title={
              <span className="flex flex-wrap items-center gap-2">
                {name}
                <span className="rounded-pill bg-foreground/4 px-2 text-caption text-foreground-muted">
                  {item.person}
                </span>
                <span className="text-caption text-foreground-subtle">
                  {item.kind === 'token'
                    ? t('settings.firewall.apiToken', 'API token')
                    : item.isThis
                      ? t('settings.firewall.thisBrowser', 'This browser')
                      : t('settings.firewall.session', 'Session')}
                </span>
              </span>
            }
            note={
              where === null ? undefined : (
                <span className="flex items-center gap-1.5">
                  {item.country === null ? null : <CountryCode code={item.country} />}
                  {where}
                </span>
              )
            }
            control={
              <Switch
                label={t('settings.firewall.trustThis', 'Trust {{name}}', { name })}
                isOn={item.trusted}
                disabled={!canWrite}
                onChange={(isOn) => {
                  flip(item, isOn);
                }}
              />
            }
          />
        );
      })}
      <SettingsNote>
        {t(
          'settings.firewall.trustedNote',
          'Only a session that is already signed in can be trusted: a new sign-in from a country you don’t allow is still refused. A block you add by hand stops a trusted session too.',
        )}
      </SettingsNote>
    </SettingsSection>
  );
}

/** Where a proxy writes the real address, as the choice shows it. */
const HEADER_LABELS = {
  'x-forwarded-for': 'X-Forwarded-For',
  forwarded: 'Forwarded',
  'cf-connecting-ip': 'CF-Connecting-IP',
} as const;

/**
 * The proxies and tunnels in front of the server (HANDOFF_FIREWALL.md §6.7, boards FWS-Settings and FWS-Proxy).
 *
 * @returns The section.
 */
export function FirewallProxies() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const canWrite = can('firewall:write');
  const { isReading, settings, suggestion } = useFirewallReads();
  const { values, save } = useFirewallSettingValues();
  const [draft, setDraft] = useState<TrustedProxy | null>(null);
  const label = t('settings.firewall.proxies', 'Behind a proxy or tunnel');
  if (isReading) return null;
  if (values === null) return <UnreadSection label={label} query={settings} />;
  const proxies = (values.get('firewall.proxies') ?? []) as readonly TrustedProxy[];
  const hint = suggestion.data ?? null;

  /**
   * Opens the dialog, empty or with the suggestion.
   *
   * @param address - The address to start from.
   */
  const add = (address = ''): void => {
    setDraft({ address, header: 'x-forwarded-for', name: '' });
  };

  /**
   * Saves the list.
   *
   * @param next - The proxies.
   * @returns Whether it was saved.
   */
  const write = async (next: readonly TrustedProxy[]): Promise<boolean> =>
    save({ 'firewall.proxies': next.map((each) => ({ ...each })) });

  return (
    <SettingsSection label={label}>
      {proxies.map((proxy) => (
        <SettingsRow
          key={proxy.address}
          leading={
            <RowIcon>
              <AppIcon id="arrow-right-left" className="size-4.5" />
            </RowIcon>
          }
          title={
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{proxy.address}</span>
              {proxy.name === '' ? null : (
                <span className="text-ui-sm text-foreground-muted">{proxy.name}</span>
              )}
            </span>
          }
          note={t(
            'settings.firewall.proxyNote',
            'Passes on who is really connecting, in {{header}}',
            {
              header: HEADER_LABELS[proxy.header],
            },
          )}
          control={
            canWrite ? (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  void write(proxies.filter((each) => each.address !== proxy.address));
                }}
              >
                {t('settings.firewall.proxyRemove', 'Remove')}
              </Button>
            ) : undefined
          }
        />
      ))}
      {hint === null || !canWrite ? null : (
        <SettingsRow
          leading={
            <RowIcon>
              <AppIcon id="lightbulb" className="size-4.5" />
            </RowIcon>
          }
          title={t('settings.firewall.proxyLooksLike', '{{address}} looks like one', {
            address: hint.address,
          })}
          note={t(
            'settings.firewall.proxySuggestion',
            '{{share}}% of its calls pass on who is really connecting. Until it is added, everyone behind it looks like it.',
            { share: Math.round(hint.share * 100) },
          )}
          control={
            <Button
              variant="ghost"
              size="compact"
              onClick={() => {
                add(hint.address);
              }}
            >
              {t('settings.firewall.proxyUse', 'Use it')}
            </Button>
          }
        />
      )}
      {canWrite ? (
        <SettingsRow
          title={
            <button
              type="button"
              className="inline-flex items-center gap-2 text-ui text-foreground-muted hover:text-foreground"
              onClick={() => {
                add();
              }}
            >
              <AppIcon id="plus" className="size-4" />
              {t('settings.firewall.proxyAdd', 'Add a proxy or tunnel')}
            </button>
          }
        />
      ) : null}
      {proxies.length === 0 && !canWrite ? (
        <SettingsRow title={t('settings.firewall.noProxies', 'No proxy or tunnel')} />
      ) : null}

      {draft === null ? null : (
        <Modal
          isOpen
          onClose={() => {
            setDraft(null);
          }}
          layout="card"
          size="large"
          title={t('settings.firewall.proxyTitle', 'Add a proxy or tunnel')}
          description={t(
            'settings.firewall.proxyDescription',
            'A machine connections pass through on their way here',
          )}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft(null);
                }}
              >
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                disabled={draft.address.trim() === ''}
                onClick={() => {
                  const next = { ...draft, address: draft.address.trim(), name: draft.name.trim() };
                  void write([
                    ...proxies.filter((each) => each.address !== next.address),
                    next,
                  ]).then((isSaved) => {
                    if (isSaved) setDraft(null);
                  });
                }}
              >
                {t('settings.firewall.proxyAddButton', 'Add')}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-5">
            <TextField
              label={t('settings.firewall.proxyAddress', 'Its address')}
              placeholder="192.168.1.5"
              value={draft.address}
              maxLength={64}
              className="font-mono"
              hint={t(
                'settings.firewall.proxyAddressHint',
                'A range works too, for example 172.18.0.0/16 for containers.',
              )}
              onChange={(event) => {
                setDraft({ ...draft, address: event.target.value });
              }}
            />
            <div className="flex flex-col gap-2">
              <span className="text-ui-sm text-foreground-muted">
                {t('settings.firewall.proxyHeader', 'Where it writes the real address')}
              </span>
              <Segmented
                label={t('settings.firewall.proxyHeader', 'Where it writes the real address')}
                value={draft.header}
                onChange={(header) => {
                  setDraft({ ...draft, header });
                }}
                options={FORWARDED_HEADERS.map((value) => ({ value, label: HEADER_LABELS[value] }))}
                className="self-start"
              />
              <span className="text-caption text-foreground-subtle">
                {t(
                  'settings.firewall.proxyHeaderHint',
                  'Most proxies use X-Forwarded-For. Cloudflare Tunnel writes CF-Connecting-IP.',
                )}
              </span>
            </div>
            <TextField
              label={t('settings.firewall.proxyName', 'Name · optional')}
              placeholder={t('settings.firewall.proxyNamePlaceholder', 'nginx on the NAS')}
              value={draft.name}
              maxLength={80}
              onChange={(event) => {
                setDraft({ ...draft, name: event.target.value });
              }}
            />
          </div>
        </Modal>
      )}
    </SettingsSection>
  );
}
