/**
 * Settings > People > Single sign-on Overview Hub (`/settings/people/sso`).
 *
 * Renders three live states from `GET /sso`:
 * - Not configured / disabled: side-by-side OIDC vs LDAP cards (`SsoProtocolCards`), plus a
 *   one-click `Re-enable {label}` banner when a previously configured provider was turned off.
 * - Active OIDC / Active LDAP: `HeroCard tone="primary"` with counts, pending link to Approvals,
 *   hybrid status, and 18-bar `UptimeStrip`.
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

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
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
  fetchSsoOverview,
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

  const provider = overviewQuery.data?.provider ?? null;
  const counts = overviewQuery.data?.counts ?? {
    linked: 0,
    pending: 0,
    conflicts: 0,
    declined: 0,
    relink: 0,
  };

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
    );
  }

  const isLdap = provider.kind === 'ldap';
  const isInOutage =
    !provider.health.isReachable ||
    provider.unreachableSince !== null ||
    provider.health.unreachableSince !== null;
  const outageSince = provider.unreachableSince ?? provider.health.unreachableSince;
  const host = providerHostOf(provider.config);
  const pendingTotal = counts.pending + counts.conflicts;
  const currentHybrid = draftHybrid ?? provider.allowLocalCredentials;
  const isHybridDirty = currentHybrid !== provider.allowLocalCredentials;
  const turningHybridOff = provider.allowLocalCredentials && !currentHybrid;
  const uptimeText =
    provider.health.uptimePercent24h === null
      ? t('settings.sso.activity.noUptime', 'Collecting reachability samples')
      : t('settings.sso.activity.uptimeSummary', '{{percent}}% uptime (24 h)', {
          percent: provider.health.uptimePercent24h.toFixed(1),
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
            title: t('settings.sso.hybrid.saved', 'Local backup passwords updated'),
          });
        },
        {
          title: t('settings.sso.hybrid.confirmTitle', 'Update backup passwords'),
          description: turningHybridOff
            ? t(
                'settings.sso.hybrid.confirmOffDesc',
                'Enter your owner password to remove non-owner local passwords for SSO-linked accounts.',
              )
            : t(
                'settings.sso.hybrid.confirmOnDesc',
                'Enter your owner password to allow SSO users to set a local backup password.',
              ),
        },
      )
      .catch((failure: unknown) => {
        setHybridError(toMessage(failure));
      });
  };

  return (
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
            <Badge tone={isInOutage ? 'neutral' : 'accent'} size="small">
              {isLdap
                ? provider.config.kind === 'ldap' && provider.config.security === 'starttls'
                  ? t('settings.sso.protocols.starttls', 'LDAP StartTLS')
                  : t('settings.sso.protocols.ldaps', 'LDAPS TLS')
                : t('settings.sso.protocols.oidcHttps', 'OIDC HTTPS')}
            </Badge>
          </>
        }
        subtitle={
          isInOutage && outageSince !== null
            ? t('settings.sso.outage.subtitle', '{{host}} - unreachable since {{time}}', {
                host,
                time: formatShortTime(outageSince, i18n.language),
              })
            : t('settings.sso.overview.subtitle', '{{host}} - {{count}} linked accounts', {
                host,
                count: counts.linked,
              })
        }
        actions={
          <>
            {isInOutage ? (
              <Button
                variant="ghost"
                size="compact"
                isBusy={syncMutation.isPending}
                onClick={() => {
                  syncMutation.mutate();
                }}
              >
                <AppIcon id="refresh-cw" size={14} />
                {t('settings.sso.outage.retry', 'Retry check')}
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
            )}
            <Button
              variant="ghost"
              size="compact"
              onClick={() => {
                void navigate('/settings/people/sso/connection');
              }}
            >
              {t('settings.sso.nav.connection', 'Connection')}
            </Button>
          </>
        }
      >
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-caption text-foreground-muted">
          {isInOutage ? (
            <p className="text-ui-sm text-foreground">
              {t(
                'settings.sso.outage.detail',
                'After 5 minutes without a reply, all {{count}} SSO and hybrid logins are blocked. Only the owner and local-only accounts can sign in.',
                { count: counts.linked },
              )}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span>
                  {t('settings.sso.overview.linkedCount', '{{count}} linked', {
                    count: counts.linked,
                  })}
                </span>
                <Link
                  to="/settings/people/users/approvals"
                  className="text-primary transition-colors hover:text-primary-hover"
                >
                  {t('settings.sso.overview.pendingLink', '{{count}} pending approval', {
                    count: pendingTotal,
                  })}
                </Link>
                <span>
                  {provider.allowLocalCredentials
                    ? t('settings.sso.overview.hybridOn', 'Backup passwords on')
                    : t('settings.sso.overview.hybridOff', 'Backup passwords off')}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <UptimeStrip buckets={provider.health.buckets} size="mini" />
                <span className="font-mono text-caption text-foreground-subtle tabular">
                  {provider.health.uptimePercent24h === null
                    ? '-'
                    : `${provider.health.uptimePercent24h.toFixed(1)}%`}
                </span>
              </div>
            </>
          )}
        </div>
      </HeroCard>

      <SettingsSection label={t('settings.sso.nav.section', 'Settings')} isBare>
        <RowList>
          <ListRow
            icon={<AppIcon id="plug" size={17} />}
            title={t('settings.sso.nav.connection', 'Connection')}
            subtitle={t('settings.sso.nav.connectionSub', '{{host}} - TLS and provider settings', {
              host,
            })}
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
            subtitle={t(
              'settings.sso.nav.accessSub',
              'Choose which groups are blocked, approved, or auto-created',
            )}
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
            subtitle={t(
              'settings.sso.nav.rolesSub',
              'Map provider groups to Nebula roles and set the default role',
            )}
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
              isInOutage
                ? t('settings.sso.activity.outageSub', 'Provider currently unreachable')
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

      <SettingsSection label={t('settings.sso.hybrid.section', 'Local backup passwords')}>
        <SettingsRow
          leading={
            <IconWell size={36} tone="neutral">
              <AppIcon id="key-round" size={17} />
            </IconWell>
          }
          title={t('settings.sso.hybrid.title', 'Allow local backup passwords for SSO accounts')}
          note={t(
            'settings.sso.hybrid.note',
            'Lets SSO users add a fallback password after a fresh SSO sign-in. Blocked automatically if {{provider}} disables them or goes offline.',
            { provider: provider.label },
          )}
          control={
            <Switch
              label={t(
                'settings.sso.hybrid.title',
                'Allow local backup passwords for SSO accounts',
              )}
              isOn={currentHybrid}
              onChange={(next) => {
                setDraftHybrid(next);
                setHybridError(null);
              }}
            />
          }
        >
          {turningHybridOff ? (
            <div className="mt-3">
              <Note tone="warning">
                {t(
                  'settings.sso.hybrid.turnOffWarning',
                  'Saving deletes local backup passwords for all non-owner SSO users and revokes their password-based sessions. Your owner password stays active.',
                )}
              </Note>
            </div>
          ) : null}
          {hybridError === null ? null : <FormMessage className="mt-2">{hybridError}</FormMessage>}
        </SettingsRow>
        <SettingsNote icon={<AppIcon id="info" size={14} />}>
          {t(
            'settings.sso.hybrid.footNote',
            'If {{provider}} stops answering for 5 minutes, all SSO and hybrid logins are blocked until it recovers. You and local-only accounts always stay able to sign in.',
            { provider: provider.label },
          )}
        </SettingsNote>
      </SettingsSection>

      <SettingsSection label={t('settings.sso.danger.section', 'Danger zone')}>
        <SettingsRow
          title={t('settings.sso.danger.switchTitle', 'Switch provider')}
          note={t(
            'settings.sso.danger.switchNote',
            'Configure a new provider while {{provider}} stays live. Existing accounts relink only on final activation.',
            { provider: provider.label },
          )}
          control={
            <Button
              variant="danger"
              size="compact"
              onClick={() => {
                void navigate('/settings/people/sso/setup?mode=switch');
              }}
            >
              {t('settings.sso.danger.switchAction', 'Switch provider')}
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
              {t('settings.sso.danger.turnOffAction', 'Turn off SSO')}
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
      {isTurnOffOpen ? (
        <TurnOffSsoModal
          isOpen={isTurnOffOpen}
          providerLabel={provider.label}
          onClose={() => {
            setTurnOffOpen(false);
          }}
        />
      ) : null}
      {confirm.modalProps.isOpen ? <PasswordConfirmModal {...confirm.modalProps} /> : null}
    </SettingsPage>
  );
}
