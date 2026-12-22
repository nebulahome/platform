/**
 * Where you are signed in.
 *
 * The current session is marked rather than made revocable. Ending it from here would sign you
 * out mid-page with no explanation, and the control for that already exists two rows down in the
 * rail, where it says "Sign out" and means it.
 *
 * "Sign out everywhere" does include this one, which is the whole point: it is what somebody
 * reaches for after losing a laptop, and a version that spared the browser they are holding
 * would leave them wondering which sessions it actually ended.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { SessionAuthMethod } from '@nebulahome/contracts';
import { AppIcon, Button, Chip, Pill, toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Loaded } from '@/components/loaded';
import { toMessage } from '@/lib/error-message';
import { absoluteTime, relativeTime } from '@/lib/format-time';
import { signalled } from '@/lib/signalled';
import { RowIcon, SettingsRow, SettingsSection } from '@/routes/settings/settings-ui';
import { SETTINGS_QUERY_KEYS, fetchSessions, revokeSession } from '@/settings/api';
import { describeUserAgent } from '@/settings/user-agent';

import { TrustedSwitch } from './trusted-switch';

/**
 * Renders the sessions panel.
 *
 * @returns The panel.
 */
export function SessionsPanel() {
  const { t } = useTranslation();
  const endSession = useSession((state) => state.signOut);
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sessions,
    queryFn: signalled(fetchSessions),
  });

  /**
   * Ends one session and reloads the list.
   *
   * @param sessionId - Which one.
   */
  const revoke = (sessionId: string): void => {
    void (async (): Promise<void> => {
      try {
        await revokeSession(sessionId);
        await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sessions });
        toast.success({ title: t('settings.sessions.revoked', 'Session revoked') });
      } catch (cause: unknown) {
        toast.error({
          title: t('settings.sessions.revokeFailed', 'Couldn’t revoke the session'),
          message: toMessage(cause),
        });
      }
    })();
  };

  /**
   * Formats a session's authentication method for display in a compact chip.
   *
   * @param method - How the session authenticated.
   * @returns Localized label.
   */
  const authMethodLabel = (method: SessionAuthMethod): string => {
    switch (method) {
      case 'oidc':
        return t('settings.sessions.methodOidc', 'OIDC');
      case 'ldap':
        return t('settings.sessions.methodLdap', 'LDAP');
      case 'password':
        return t('settings.sessions.methodPassword', 'Password');
    }
  };

  return (
    <SettingsSection
      label={t('settings.sessions.section', 'Sessions')}
      action={
        <Button
          variant="danger"
          onClick={() => {
            void endSession(true);
          }}
        >
          {t('settings.sessions.signOutEverywhere', 'Sign out everywhere')}
        </Button>
      }
      isBare={sessions.isLoadingError}
    >
      <Loaded query={sessions}>
        {(list) =>
          list.map((entry) => (
            <SettingsRow
              key={entry.id}
              leading={
                <RowIcon>
                  <AppIcon id="globe" size={16} />
                </RowIcon>
              }
              title={
                <>
                  <span>{describeUserAgent(entry.userAgent)}</span>
                  {entry.authMethod === undefined ? null : (
                    <Chip
                      size="small"
                      tone={entry.authMethod === 'password' ? 'neutral' : 'primary'}
                    >
                      {authMethodLabel(entry.authMethod)}
                    </Chip>
                  )}
                </>
              }
              note={
                <span title={absoluteTime(entry.lastSeenAt)}>
                  {entry.ipAddress ?? '—'} · {relativeTime(entry.lastSeenAt)}
                </span>
              }
              control={
                <span className="flex items-center gap-3">
                  <TrustedSwitch
                    kind="session"
                    id={entry.id}
                    isTrusted={entry.trusted}
                    listKey={SETTINGS_QUERY_KEYS.sessions}
                  />
                  {entry.isCurrent ? (
                    <Pill tone="success">{t('settings.sessions.thisDevice', 'This device')}</Pill>
                  ) : (
                    <Button
                      variant="danger"
                      size="compact"
                      onClick={() => {
                        revoke(entry.id);
                      }}
                    >
                      {t('settings.sessions.signOut', 'Sign out')}
                    </Button>
                  )}
                </span>
              }
            />
          ))
        }
      </Loaded>
    </SettingsSection>
  );
}
