/**
 * Settings > People > Single sign-on Overview Hub (`/settings/people/sso`).
 *
 * Renders three live states from `GET /sso`:
 * - Not configured / disabled: side-by-side OIDC vs LDAP cards (`SsoProtocolCards`), plus a
 *   one-click `Re-enable {label}` banner when a previously configured provider was turned off.
 * - Active OIDC / Active LDAP: compact `HeroCard tone="primary"` plus live sub-page summaries
 *   (`Connection`, `Access`, `Roles` with `CountTag`, `Activity` with 18-bar `UptimeStrip`).
 * - Unreachable / Outage: `HeroCard tone="danger"` explaining that SSO and hybrid sign-ins are
 *   blocked while owner and local accounts stay active.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import {
  AppIcon,
  Badge,
  Button,
  Card,
  CountTag,
  FormMessage,
  IconWell,
  ListRow,
  Note,
  Pill,
  RowList,
  SaveBar,
  Switch,
  toast,
} from '@nebulahome/ui';

import { listFormat } from '@/i18n/formatters';
import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { UnsavedGuard } from '@/lib/use-unsaved-guard';
import {
  HeroCard,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from '@/routes/settings/settings-ui';
import { OidcTestSignInModal } from '@/routes/settings/sso/oidc-test-modal';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import { ActivityLine } from '@/routes/settings/sso/sso-activity-page';
import {
  formatShortTime,
  providerHostOf,
  toProviderConfigInput,
} from '@/routes/settings/sso/sso-helpers';
import { SsoProtocolCards } from '@/routes/settings/sso/sso-protocol-cards';
import { TurnOffSsoModal } from '@/routes/settings/sso/turn-off-modal';
import { UptimeStrip } from '@/routes/settings/sso/uptime-strip';
import {
  activateSso,
  fetchSsoAccess,
  fetchSsoActivity,
  fetchSsoOverview,
  fetchSsoRoles,
  fetchUsers,
  SETTINGS_QUERY_KEYS,
  syncSso,
  updateSsoHybrid,
} from '@/settings/api';

/**
 * Renders the SSO Overview Hub.
 *
 * @returns The overview page.
 */
export function SsoPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const [draftHybrid, setDraftHybrid] = useState<boolean | null>(null);
  const [hybridError, setHybridError] = useState<string | null>(null);
  const [isTestOpen, setTestOpen] = useState(false);
  const [isTurnOffOpen, setTurnOffOpen] = useState(false);

  const overviewQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    queryFn: signalled(fetchSsoOverview),
  });

  const provider = overviewQuery.data?.provider ?? null;
  const isActive = provider?.isEnabled === true;

  const accessQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.ssoAccess,
    enabled: isActive,
    queryFn: signalled(fetchSsoAccess),
  });

  const rolesQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.ssoRoles,
    enabled: isActive,
    queryFn: signalled(fetchSsoRoles),
  });

  // Who keeps a password here besides the provider, named under the switch that allows it.
  const usersQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.users,
    enabled: isActive,
    queryFn: signalled(fetchUsers),
  });

  const latelyQuery = useQuery({
    queryKey: [...SETTINGS_QUERY_KEYS.ssoActivity, 'lately'],
    enabled: isActive,
    queryFn: signalled((signal) => fetchSsoActivity({ filter: 'all', limit: 3 }, signal)),
  });

  const syncMutation = useMutation({
    mutationFn: syncSso,
    /** Refreshes SSO overview counts and health rollup after a manual check. */
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso });
      toast.success({
        title: t('settings.sso.sync.done', 'Sync complete'),
        message: t('settings.sso.sync.doneDetail', 'Provider reachability and accounts checked.'),
      });
    },
    /**
     * Reports a failed manual sync attempt.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      toast.error({
        title: t('settings.sso.sync.failed', 'Check failed'),
        message: toMessage(failure),
      });
    },
  });

  const counts = overviewQuery.data?.counts ?? {
    linked: 0,
    pending: 0,
    conflicts: 0,
    declined: 0,
    relink: 0,
  };
  const waitingCount = counts.pending + counts.conflicts;
  const localPasswordNames = (usersQuery.data ?? [])
    .filter((user) => user.signIn?.source === 'both' && user.role !== 'owner')
    .map((user) => user.displayName);

  // Kept across the page's switch to its "off" view, which turning off causes: the passwords it
  // makes are shown once, in this dialog, after the overview already reads SSO as off. Both views
  // return it as the second child of a fragment, so React keeps the same dialog.
  const turnOffModal =
    isTurnOffOpen && provider !== null ? (
      <TurnOffSsoModal
        isOpen={isTurnOffOpen}
        providerLabel={provider.label}
        onClose={() => {
          setTurnOffOpen(false);
        }}
      />
    ) : null;

  if (overviewQuery.isPending) {
    return (
      <SettingsPage path="/settings/people/sso">
        <p className="py-8 text-center text-ui-sm text-foreground-subtle">
          {t('common.loading', 'Loading…')}
        </p>
      </SettingsPage>
    );
  }

  if (overviewQuery.isError) {
    return (
      <SettingsPage path="/settings/people/sso">
        <Note tone="danger">{toMessage(overviewQuery.error)}</Note>
      </SettingsPage>
    );
  }

  if (provider?.isEnabled !== true) {
    /** Re-enables a previously configured provider using its stored sealed secret. */
    const handleReenable = (): void => {
      if (provider === null) {
        return;
      }

      void confirm
        .run(
          async (confirmPassword) => {
            const access = await fetchSsoAccess();

            await activateSso({
              label: provider.label,
              publicUrl: provider.publicUrl,
              config: toProviderConfigInput(provider.config),
              defaultAccessPolicy: access.defaultAccessPolicy,
              groups: access.groups.map((group) => ({
                groupName: group.groupName,
                policy: group.policy,
              })),
              allowLocalCredentials: provider.allowLocalCredentials,
              ...(confirmPassword === undefined ? {} : { confirmPassword }),
            });
            await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso });
            toast.success({
              title: t('settings.sso.reenable.done', 'SSO re-enabled'),
              message: t('settings.sso.reenable.doneDetail', '{{provider}} is active again.', {
                provider: provider.label,
              }),
            });
          },
          {
            title: t('settings.sso.reenable.confirmTitle', 'Re-enable {{provider}}', {
              provider: provider.label,
            }),
            description: t(
              'settings.sso.reenable.confirmDesc',
              'Enter your owner password to restore single sign-on with the saved configuration.',
            ),
            confirmLabel: t('settings.sso.reenable.action', 'Re-enable {{provider}}', {
              provider: provider.label,
            }),
          },
        )
        .catch((failure: unknown) => {
          toast.error({
            title: t('settings.sso.reenable.failed', 'Could not re-enable SSO'),
            message: toMessage(failure),
          });
        });
    };

    return (
      <>
        <SettingsPage
          path="/settings/people/sso"
          badge={<Badge tone="neutral">{t('settings.sso.status.off', 'Off')}</Badge>}
        >
          {provider === null ? null : (
            <Note
              tone="neutral"
              action={
                <Button size="compact" isBusy={confirm.isPending} onClick={handleReenable}>
                  <AppIcon id="power" size={14} />
                  {t('settings.sso.reenable.action', 'Re-enable {{provider}}', {
                    provider: provider.label,
                  })}
                </Button>
              }
            >
              {t(
                'settings.sso.reenable.banner',
                '{{provider}} is currently turned off. You can re-enable it with its saved settings or set up a different provider below.',
                { provider: provider.label },
              )}
            </Note>
          )}
          <SsoProtocolCards defaultKind={provider?.kind ?? 'oidc'} />
          <PasswordConfirmModal {...confirm.modalProps} />
        </SettingsPage>
        {turnOffModal}
      </>
    );
  }

  const isLdap = provider.kind === 'ldap';
  const isInOutage =
    !provider.health.isReachable ||
    provider.unreachableSince !== null ||
    provider.health.unreachableSince !== null;
  const outageSince = provider.unreachableSince ?? provider.health.unreachableSince;
  const host = providerHostOf(provider.config);
  const currentHybrid = draftHybrid ?? provider.allowLocalCredentials;
  const isHybridDirty = currentHybrid !== provider.allowLocalCredentials;
  const turningHybridOff = provider.allowLocalCredentials && !currentHybrid;
  const lastSyncLabel =
    provider.lastSyncAt === null
      ? null
      : t('settings.sso.overview.lastChecked', 'last checked {{time}}', {
          time: formatShortTime(provider.lastSyncAt, i18n.language),
        });
  const ldapBranch =
    provider.config.kind === 'ldap'
      ? (provider.config.userSearchBase ?? provider.config.baseDn).split(',')[0]
      : undefined;

  const uptimeText =
    provider.health.uptimePercent24h === null
      ? t('settings.sso.activity.noUptime', 'Collecting reachability samples')
      : t('settings.sso.activity.uptimeSummary', '{{percent}}% uptime (24 h)', {
          percent: provider.health.uptimePercent24h.toFixed(1),
        });

  const isOidcPlainHttp =
    provider.config.kind === 'oidc' &&
    provider.config.allowInsecureHttp &&
    provider.config.issuer.startsWith('http://');

  const connectionSummary =
    provider.config.kind === 'ldap'
      ? provider.config.customCaPem !== null
        ? t('settings.sso.nav.connectionLdapCa', '{{url}} · {{branch}} · custom Root CA trusted', {
            url: provider.config.serverUrl,
            branch: ldapBranch ?? provider.config.baseDn,
          })
        : t('settings.sso.nav.connectionLdapTls', '{{url}} · {{branch}} · TLS verified', {
            url: provider.config.serverUrl,
            branch: ldapBranch ?? provider.config.baseDn,
          })
      : isOidcPlainHttp
        ? t(
            'settings.sso.nav.connectionOidcHttp',
            '{{issuer}} · Client ID {{clientId}} · HTTP (LAN only)',
            {
              issuer: provider.config.issuer,
              clientId: provider.config.clientId,
            },
          )
        : provider.config.customCaPem !== null
          ? t(
              'settings.sso.nav.connectionOidcCa',
              '{{issuer}} · Client ID {{clientId}} · custom Root CA trusted',
              {
                issuer: provider.config.issuer,
                clientId: provider.config.clientId,
              },
            )
          : t(
              'settings.sso.nav.connectionOidcHttps',
              '{{issuer}} · Client ID {{clientId}} · HTTPS verified',
              {
                issuer: provider.config.issuer,
                clientId: provider.config.clientId,
              },
            );

  const accessSummary = (() => {
    const access = accessQuery.data;

    if (access === undefined) {
      return !isLdap && provider.defaultAccessPolicy === 'approve'
        ? t(
            'settings.sso.nav.accessAnyone',
            'Anyone in {{provider}} · Owner approves each new person',
            { provider: provider.label },
          )
        : t(
            'settings.sso.nav.accessSub',
            'Choose which groups are blocked, approved, or auto-created',
          );
    }

    if (!isLdap && access.defaultAccessPolicy === 'approve') {
      return t(
        'settings.sso.nav.accessAnyone',
        'Anyone in {{provider}} · Owner approves each new person',
        { provider: provider.label },
      );
    }

    const allowedGroups = access.groups.filter((group) => group.policy !== 'blocked');
    const autoGroups = access.groups.filter((group) => group.policy === 'auto');

    if (autoGroups.length > 0) {
      return t('settings.sso.nav.accessAllowedAuto', {
        count: allowedGroups.length,
        groups: autoGroups.map((group) => group.groupName).join(', '),
        defaultValue_one: '{{count}} group allowed · Auto-create: {{groups}}',
        defaultValue_other: '{{count}} groups allowed · Auto-create: {{groups}}',
      });
    }

    return t('settings.sso.nav.accessAllowedApprove', {
      count: allowedGroups.length,
      defaultValue_one: '{{count}} group allowed · Owner approves all',
      defaultValue_other: '{{count}} groups allowed · Owner approves all',
    });
  })();

  const rolesData = rolesQuery.data;
  const mappedCount = rolesData?.mappings.length ?? 0;
  const defaultRoleName =
    rolesData?.eligibleRoles.find((role) => role.id === rolesData.defaultRoleId)?.name ?? null;
  const rolesSummary =
    rolesData === undefined
      ? t(
          'settings.sso.nav.rolesSub',
          'Map provider groups to Nebula roles and set the default role',
        )
      : mappedCount > 0
        ? t('settings.sso.nav.rolesMapped', {
            count: mappedCount,
            role: defaultRoleName ?? '-',
            defaultValue_one: '{{count}} group mapped · Default: {{role}}',
            defaultValue_other: '{{count}} groups mapped · Default: {{role}}',
          })
        : t('settings.sso.nav.rolesOff', 'Off · Everyone gets {{role}}', {
            role: defaultRoleName ?? '-',
          });

  /** Saves the updated hybrid local-password setting behind owner re-authentication. */
  const saveHybrid = (): void => {
    setHybridError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          await updateSsoHybrid({
            allowLocalCredentials: currentHybrid,
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          });
          setDraftHybrid(null);
          await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso });
          toast.success({
            title: t('settings.sso.hybrid.saved', 'Local passwords updated'),
          });
        },
        {
          title: t('settings.sso.hybrid.confirmTitle', 'Update local passwords'),
          description: turningHybridOff
            ? t(
                'settings.sso.hybrid.confirmOffDesc',
                'Enter your owner password to remove non-owner local passwords for SSO-linked accounts.',
              )
            : t(
                'settings.sso.hybrid.confirmOnDesc',
                'Enter your owner password to allow SSO users to set a local password.',
              ),
        },
      )
      .catch((failure: unknown) => {
        setHybridError(toMessage(failure));
      });
  };

  const heroSubtitle =
    isInOutage && outageSince !== null ? (
      <>
        <span className="font-mono">{host}</span>
        {' · '}
        {t('settings.sso.outage.since', 'unreachable since {{time}}', {
          time: formatShortTime(outageSince, i18n.language),
        })}
      </>
    ) : (
      <>
        <span className="font-mono">{host}</span>
        {ldapBranch !== undefined ? (
          <>
            {' · '}
            <span className="font-mono">{ldapBranch}</span>
          </>
        ) : null}
        {' · '}
        {t('settings.sso.overview.linkedAccounts', {
          count: counts.linked,
          defaultValue_one: '{{count}} linked account',
          defaultValue_other: '{{count}} linked accounts',
        })}
        {lastSyncLabel === null ? null : ` · ${lastSyncLabel}`}
      </>
    );

  // A fragment like the "off" view's, so the turn-off dialog keeps its place, and its state.
  return (
    <>
      <SettingsPage
        path="/settings/people/sso"
        badge={
          isInOutage ? (
            <Badge tone="danger">{t('settings.sso.status.unreachable', 'Unreachable')}</Badge>
          ) : (
            <Badge tone="success">{t('settings.sso.status.active', 'Active')}</Badge>
          )
        }
      >
        <HeroCard
          tone={isInOutage ? 'danger' : 'primary'}
          leading={
            <IconWell size={44} tone={isInOutage ? 'danger' : 'primary'}>
              <AppIcon
                id={isInOutage ? 'shield-alert' : isLdap ? 'building-2' : 'shield-check'}
                size={22}
              />
            </IconWell>
          }
          title={
            <>
              <span>{provider.label}</span>
              {isInOutage ? (
                <Pill tone="danger" size="small">
                  {t('settings.sso.status.notAnswering', 'Not answering')}
                </Pill>
              ) : (
                <Pill tone="success" size="small">
                  {t('settings.sso.status.connected', 'Connected')}
                </Pill>
              )}
              <Badge
                tone={isInOutage ? 'neutral' : isOidcPlainHttp ? 'warning' : 'accent'}
                size="small"
              >
                {isLdap
                  ? provider.config.kind === 'ldap' && provider.config.security === 'starttls'
                    ? t('settings.sso.protocols.starttls', 'LDAP · StartTLS')
                    : t('settings.sso.protocols.ldaps', 'LDAPS · TLS')
                  : isOidcPlainHttp
                    ? t('settings.sso.protocols.oidcHttp', 'OIDC · HTTP')
                    : t('settings.sso.protocols.oidcHttps', 'OIDC · HTTPS')}
              </Badge>
            </>
          }
          subtitle={heroSubtitle}
          actions={
            isInOutage ? (
              <Button
                variant="ghost"
                size="compact"
                isBusy={syncMutation.isPending}
                onClick={() => {
                  syncMutation.mutate();
                }}
              >
                <AppIcon id="refresh-cw" size={14} />
                {t('settings.sso.outage.checkNow', 'Check now')}
              </Button>
            ) : isLdap ? (
              <Button
                variant="ghost"
                size="compact"
                isBusy={syncMutation.isPending}
                onClick={() => {
                  syncMutation.mutate();
                }}
              >
                <AppIcon id="refresh-cw" size={14} />
                {t('settings.sso.overview.syncNow', 'Sync now')}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setTestOpen(true);
                }}
              >
                <AppIcon id="flask-conical" size={14} />
                {t('settings.sso.overview.testSignIn', 'Test sign-in')}
              </Button>
            )
          }
          {...(isInOutage || waitingCount > 0
            ? {
                children: (
                  <>
                    {isInOutage ? (
                      <div className="mt-3 border-t border-border pt-3 text-ui-sm text-foreground">
                        {t(
                          'settings.sso.outage.detailSince',
                          'People who sign in with {{provider}} can’t sign in until it answers, local passwords included. You and local-only accounts still can.',
                          { provider: provider.label },
                        )}
                      </div>
                    ) : null}
                    {waitingCount > 0 ? (
                      <Link
                        to="/settings/people/users/approvals"
                        className="mt-3 flex items-center gap-2.5 border-t border-border pt-3 text-ui-sm text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <span aria-hidden="true" className="size-2 rounded-full bg-warning" />
                        <span className="grow">
                          {t('settings.sso.overview.waiting', 'Waiting for approval: {{count}}', {
                            count: waitingCount,
                          })}
                        </span>
                        <span className="text-primary">
                          {t('settings.sso.activity.review', 'Review')}
                        </span>
                        <AppIcon id="chevron-right" size={15} className="text-primary" />
                      </Link>
                    ) : null}
                  </>
                ),
              }
            : {})}
        />

        <SettingsSection label={t('settings.sso.nav.section', 'Settings')} isBare>
          <RowList>
            <ListRow
              icon={<AppIcon id="plug" size={17} />}
              title={t('settings.sso.nav.connection', 'Connection')}
              subtitle={connectionSummary}
              hasChevron
              wrap={(className, parts) => (
                <Link to="/settings/people/sso/connection" className={className}>
                  {parts}
                </Link>
              )}
            />
            <ListRow
              icon={<AppIcon id="sliders-horizontal" size={17} />}
              title={t('settings.sso.nav.access', 'Access')}
              subtitle={accessSummary}
              hasChevron
              wrap={(className, parts) => (
                <Link to="/settings/people/sso/access" className={className}>
                  {parts}
                </Link>
              )}
            />
            <ListRow
              icon={<AppIcon id="shield" size={17} />}
              title={t('settings.sso.nav.roles', 'Roles')}
              subtitle={rolesSummary}
              {...(rolesData === undefined
                ? {}
                : {
                    trailing: (
                      <CountTag tone={mappedCount > 0 ? 'accent' : 'neutral'}>
                        {mappedCount > 0 ? mappedCount : t('settings.sso.status.off', 'Off')}
                      </CountTag>
                    ),
                  })}
              hasChevron
              wrap={(className, parts) => (
                <Link to="/settings/people/sso/roles" className={className}>
                  {parts}
                </Link>
              )}
            />
            <ListRow
              icon={<AppIcon id="clock" size={17} />}
              title={t('settings.sso.nav.activity', 'Activity')}
              subtitle={
                isInOutage && outageSince !== null
                  ? t(
                      'settings.sso.activity.outageSub',
                      'Provider currently unreachable · outage started {{time}}',
                      { time: formatShortTime(outageSince, i18n.language) },
                    )
                  : uptimeText
              }
              trailing={<UptimeStrip buckets={provider.health.buckets} size="mini" />}
              hasChevron
              wrap={(className, parts) => (
                <Link to="/settings/people/sso/activity" className={className}>
                  {parts}
                </Link>
              )}
            />
          </RowList>
        </SettingsSection>

        <SettingsSection label={t('settings.sso.hybrid.section', 'Passwords')}>
          <SettingsRow
            leading={
              <IconWell size={36} tone="neutral">
                <AppIcon id="key-round" size={17} />
              </IconWell>
            }
            title={t('settings.sso.hybrid.title', 'Allow local passwords for SSO accounts')}
            note={[
              t(
                'settings.sso.hybrid.note',
                'Lets SSO users add a local password after a fresh SSO sign-in. Blocked automatically if {{provider}} disables them or goes offline.',
                { provider: provider.label },
              ),
              provider.allowLocalCredentials && usersQuery.data !== undefined
                ? localPasswordNames.length === 0
                  ? t('settings.sso.hybrid.nobody', 'Nobody has set one yet.')
                  : t('settings.sso.hybrid.who', 'Have one: {{names}}.', {
                      names: listFormat({ type: 'conjunction' }).format(localPasswordNames),
                    })
                : '',
            ].join(' ')}
            control={
              <Switch
                label={t('settings.sso.hybrid.title', 'Allow local passwords for SSO accounts')}
                isOn={currentHybrid}
                onChange={(next) => {
                  setDraftHybrid(next);
                  setHybridError(null);
                }}
              />
            }
          >
            {hybridError === null ? null : (
              <FormMessage className="mt-2">{hybridError}</FormMessage>
            )}
          </SettingsRow>
          {turningHybridOff ? (
            <SettingsNote tone="warning" isBleed icon={<AppIcon id="triangle-alert" size={15} />}>
              {localPasswordNames.length === 0
                ? t(
                    'settings.sso.hybrid.turnOffWarning',
                    'On save, non-owner SSO accounts will lose their local password and their password-based sessions will be revoked. Your owner password stays intact.',
                  )
                : t(
                    'settings.sso.hybrid.turnOffWarningNamed',
                    'On save, {{names}} lose the password they set here and are signed out where they used it. Your owner password stays intact.',
                    { names: listFormat({ type: 'conjunction' }).format(localPasswordNames) },
                  )}
            </SettingsNote>
          ) : (
            <SettingsNote isBleed icon={<AppIcon id="info" size={14} />}>
              {t(
                'settings.sso.hybrid.footNote',
                'If {{provider}} stops answering for 5 minutes, all SSO users are signed out — including hybrid local passwords — until it answers again. You and local-only accounts always stay able to sign in.',
                { provider: provider.label },
              )}
            </SettingsNote>
          )}
        </SettingsSection>

        {latelyQuery.data === undefined || latelyQuery.data.items.length === 0 ? null : (
          <SettingsSection
            label={t('settings.sso.lately.section', 'Lately')}
            action={
              <Link
                to="/settings/people/sso/activity"
                className="text-ui-sm text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {t('settings.sso.lately.all', 'All activity')}
              </Link>
            }
            isBare
          >
            <Card edge="lit" padding="row">
              {latelyQuery.data.items.map((entry, index) => (
                <ActivityLine
                  key={entry.id}
                  entry={entry}
                  provider={provider.label}
                  hasRule={index > 0}
                />
              ))}
            </Card>
          </SettingsSection>
        )}

        <SettingsSection label={t('settings.sso.danger.section', 'Danger zone')}>
          <SettingsRow
            title={t('settings.sso.danger.switchTitle', 'Switch provider')}
            note={t(
              'settings.sso.danger.switchNote',
              'Revokes all SSO sessions and requires relinking existing accounts to the new provider.',
            )}
            control={
              <Button
                variant="danger"
                size="compact"
                onClick={() => {
                  void navigate(`/settings/people/sso/setup?mode=switch&kind=${provider.kind}`);
                }}
              >
                {t('settings.sso.danger.switchAction', 'Switch provider…')}
              </Button>
            }
          />
          <SettingsRow
            title={t('settings.sso.danger.turnOffTitle', 'Turn off SSO')}
            note={t(
              'settings.sso.danger.turnOffNote',
              'Disable single sign-on and choose which accounts convert to local Nebula accounts.',
            )}
            control={
              <Button
                variant="danger"
                size="compact"
                onClick={() => {
                  setTurnOffOpen(true);
                }}
              >
                {t('settings.sso.danger.turnOffAction', 'Turn off SSO…')}
              </Button>
            }
          />
        </SettingsSection>

        {isHybridDirty ? (
          <SaveBar
            count={1}
            isBusy={confirm.isPending}
            onDiscard={() => {
              setDraftHybrid(null);
              setHybridError(null);
            }}
            onSave={saveHybrid}
          />
        ) : null}

        <OidcTestSignInModal
          isOpen={isTestOpen}
          providerLabel={provider.label}
          providerHost={host}
          onClose={() => {
            setTestOpen(false);
          }}
        />
        {confirm.modalProps.isOpen ? <PasswordConfirmModal {...confirm.modalProps} /> : null}
        <UnsavedGuard
          isDirty={isHybridDirty}
          note={t(
            'settings.sso.unsaved.hybrid',
            'Your change to local passwords is not saved yet.',
          )}
        />
      </SettingsPage>
      {turnOffModal}
    </>
  );
}
