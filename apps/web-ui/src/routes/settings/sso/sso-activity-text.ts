/**
 * Turns an SSO activity entry into the sentence the Activity page shows: who did what, in words,
 * built here so it follows the reader's language. The server's `summary` is the fallback for an
 * action this page does not know yet.
 */
import type { TFunction } from 'i18next';

import type { SsoActivityEntry } from '@nebulahome/contracts';

import { roleName } from '@/lib/role-names';

/** What one log row says. */
export type ActivityText = {
  /** The sentence. */
  readonly text: string;

  /** A second, quieter line: the error the provider gave, say. */
  readonly meta?: string;

  /** True when the owner has someone to let in or decline. */
  readonly needsReview?: boolean;
};

/**
 * Reads a string field of an entry's details.
 *
 * @param entry - The entry.
 * @param key - The field.
 * @returns Its text, or null when it is not a non-empty string.
 */
function detail(entry: SsoActivityEntry, key: string): string | null {
  const value = entry.details[key];

  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Reads a count field of an entry's details.
 *
 * @param entry - The entry.
 * @param key - The field.
 * @returns The count, 0 when absent.
 */
function count(entry: SsoActivityEntry, key: string): number {
  const value = entry.details[key];

  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Builds the sentence for one activity entry.
 *
 * @param entry - The entry.
 * @param provider - The provider's name as the house calls it.
 * @param t - The translator.
 * @returns The sentence, and an optional quieter line and review flag.
 */
export function describeActivity(
  entry: SsoActivityEntry,
  provider: string,
  t: TFunction,
): ActivityText {
  const name =
    detail(entry, 'username') ??
    entry.targetUsername ??
    entry.actorUsername ??
    t('settings.sso.activity.someone', 'Someone');
  const error = detail(entry, 'error');
  const errorMeta = error === null ? {} : { meta: error };
  const values = { name, provider };

  switch (entry.action) {
    case 'sso.identity_queue':
      return {
        text:
          entry.details['isConflict'] === true
            ? t(
                'settings.sso.activity.text.queueConflict',
                '{{name}} signed in for the first time and matches an account here. Waiting for you.',
                values,
              )
            : t(
                'settings.sso.activity.text.queue',
                '{{name}} signed in for the first time and is waiting for approval.',
                values,
              ),
        needsReview: true,
      };

    case 'sso.user_create':
      return {
        text: t(
          'settings.sso.activity.text.created',
          '{{name}} signed in for the first time and came in as {{role}}.',
          { ...values, role: roleName(detail(entry, 'role') ?? 'member') },
        ),
      };

    case 'sso.identity_approve':
      return { text: t('settings.sso.activity.text.approved', '{{name}} was let in.', values) };

    case 'sso.identity_exclude':
      return { text: t('settings.sso.activity.text.declined', '{{name}} was declined.', values) };

    case 'sso.identity_include':
      return {
        text: t('settings.sso.activity.text.allowedAgain', '{{name}} can ask again.', values),
      };

    case 'sso.identity_link':
    case 'sso.relink':
      return {
        text: t(
          'settings.sso.activity.text.linked',
          '{{name}} was linked to an account here.',
          values,
        ),
      };

    case 'sso.user_deactivate':
      return {
        text:
          count(entry, 'pausedAutomations') > 0
            ? t(
                'settings.sso.activity.text.turnedOffPaused',
                '{{provider}} turned {{name}} off. They were signed out and their automations paused: {{paused}}.',
                { ...values, paused: count(entry, 'pausedAutomations') },
              )
            : t(
                'settings.sso.activity.text.turnedOff',
                '{{provider}} turned {{name}} off. They were signed out.',
                values,
              ),
      };

    case 'sso.user_reactivate':
      return {
        text: t(
          'settings.sso.activity.text.turnedOn',
          '{{provider}} turned {{name}} on again.',
          values,
        ),
      };

    case 'sso.user_reverify':
      return {
        text:
          entry.details['reason'] === 'removed_from_groups'
            ? t(
                'settings.sso.activity.text.leftGroups',
                '{{name}} is no longer in a group that is let in, and was signed out.',
                values,
              )
            : t(
                'settings.sso.activity.text.reverify',
                '{{provider}} no longer accepts {{name}}’s sign-in. They were signed out until they sign in again.',
                values,
              ),
      };

    case 'sso.login':
      return { text: t('settings.sso.activity.text.signedIn', '{{name}} signed in.', values) };

    case 'sso.login_failure':
      return { text: describeFailure(entry, values, t) };

    case 'sso.sync':
      return { ...describeSync(entry, values, t), ...errorMeta };

    case 'sso.unreachable':
      return {
        text: t(
          'settings.sso.activity.text.outage',
          '{{provider}} didn’t answer for 5 minutes. People who sign in with it were signed out.',
          values,
        ),
        ...errorMeta,
      };

    case 'sso.provider_down':
      return {
        text: t('settings.sso.activity.text.down', '{{provider}} stopped answering.', values),
        ...errorMeta,
      };

    case 'sso.provider_up':
      return { text: t('settings.sso.activity.text.up', '{{provider}} answers again.', values) };

    case 'sso.enable':
      return { text: t('settings.sso.activity.text.enabled', 'Single sign-on was turned on.') };

    case 'sso.disable':
      return { text: t('settings.sso.activity.text.disabled', 'Single sign-on was turned off.') };

    case 'sso.provider_update':
      return {
        text:
          entry.details['switched'] === true
            ? t(
                'settings.sso.activity.text.switched',
                'The provider was switched to {{provider}}.',
                values,
              )
            : t(
                'settings.sso.activity.text.connection',
                'The connection to {{provider}} was changed.',
                values,
              ),
      };

    case 'sso.access_update':
      return { text: t('settings.sso.activity.text.access', 'Who can come in was changed.') };

    case 'sso.roles_update':
      return { text: t('settings.sso.activity.text.roles', 'Roles from groups were changed.') };

    case 'sso.hybrid_update':
      return {
        text:
          entry.details['allowLocalCredentials'] === true
            ? t(
                'settings.sso.activity.text.hybridOn',
                'Local passwords for SSO accounts were turned on.',
              )
            : t(
                'settings.sso.activity.text.hybridOff',
                'Local passwords for SSO accounts were turned off.',
              ),
      };

    case 'user.unlink':
      return {
        text: t(
          'settings.sso.activity.text.unlinked',
          '{{name}} was unlinked from {{provider}}.',
          values,
        ),
      };

    case 'user.merge':
      return {
        text: t(
          'settings.sso.activity.text.merged',
          'Two accounts were merged into {{name}}.',
          values,
        ),
      };

    case 'user.reset_password':
      return {
        text: t(
          'settings.sso.activity.text.passwordReset',
          '{{name}}’s password was reset.',
          values,
        ),
      };

    case 'user.reset_two_factor':
      return {
        text: t(
          'settings.sso.activity.text.twoFactorReset',
          '{{name}}’s authenticator was reset.',
          values,
        ),
      };

    case 'automation.transfer':
      return {
        text: t(
          'settings.sso.activity.text.transfer',
          'Automations were handed over to someone else.',
        ),
      };

    default:
      return { text: entry.summary };
  }
}

/**
 * Says why a sign-in was refused.
 *
 * @param entry - A `sso.login_failure` entry.
 * @param values - The person's and the provider's names.
 * @param values.name - Who tried.
 * @param values.provider - The provider's name.
 * @param t - The translator.
 * @returns The sentence.
 */
function describeFailure(
  entry: SsoActivityEntry,
  values: { readonly name: string; readonly provider: string },
  t: TFunction,
): string {
  switch (entry.details['reason']) {
    case 'invalid_credentials':
      return t(
        'settings.sso.activity.text.wrongPassword',
        'A sign-in as {{name}} was refused: wrong username or password.',
        values,
      );

    case 'not_authorized':
      return t(
        'settings.sso.activity.text.notLetIn',
        '{{name}} tried to sign in but is in no group that is let in.',
        values,
      );

    case 'account_disabled':
      return t(
        'settings.sso.activity.text.accountOff',
        '{{name}} tried to sign in but the account is turned off.',
        values,
      );

    case 'provider_unreachable':
      return t(
        'settings.sso.activity.text.signInNoAnswer',
        'A sign-in as {{name}} failed: {{provider}} didn’t answer.',
        values,
      );

    default:
      return t('settings.sso.activity.text.signInFailed', 'A sign-in as {{name}} failed.', values);
  }
}

/**
 * Says what a check of the accounts with the provider found.
 *
 * @param entry - A `sso.sync` entry.
 * @param values - The provider's name.
 * @param values.provider - The provider's name.
 * @param t - The translator.
 * @returns The sentence.
 */
function describeSync(
  entry: SsoActivityEntry,
  values: { readonly provider: string },
  t: TFunction,
): ActivityText {
  if (entry.severity === 'error') {
    return {
      text: t(
        'settings.sso.activity.text.syncFailed',
        'Accounts couldn’t be checked with {{provider}}. Nothing was changed.',
        values,
      ),
    };
  }

  const created = count(entry, 'usersCreated');
  const pending = count(entry, 'usersPending');
  const deactivated = count(entry, 'usersDeactivated');
  const signedOut = count(entry, 'reverifyCount');
  const found = [
    created > 0
      ? t('settings.sso.activity.text.syncCreated', 'new: {{count}}', { count: created })
      : null,
    pending > 0
      ? t('settings.sso.activity.text.syncPending', 'waiting: {{count}}', { count: pending })
      : null,
    deactivated > 0
      ? t('settings.sso.activity.text.syncDeactivated', 'turned off: {{count}}', {
          count: deactivated,
        })
      : null,
    signedOut > 0
      ? t('settings.sso.activity.text.syncReverify', 'signed out: {{count}}', { count: signedOut })
      : null,
  ].filter((part): part is string => part !== null);

  return {
    text:
      found.length === 0
        ? t(
            'settings.sso.activity.text.syncNothing',
            'Accounts checked with {{provider}}: nothing changed.',
            values,
          )
        : t(
            'settings.sso.activity.text.syncChanged',
            'Accounts checked with {{provider}}: {{changes}}.',
            {
              ...values,
              changes: found.join(', '),
            },
          ),
  };
}
