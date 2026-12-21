/**
 * Empty-state protocol chooser comparing OpenID Connect (OIDC) and LDAP / Active Directory.
 *
 * Each card includes a lightweight token-based miniature preview of the resulting sign-in screen
 * (using `bg-canvas`, `bg-surface`, and `border-border`) and directs the owner into the 4-step
 * Setup Wizard pre-selected for that protocol.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { SsoProviderKind } from '@nebulahome/contracts';
import { AppIcon, Button, cn, GroupLabel, Note, RadioMark } from '@nebulahome/ui';

/** Props accepted by {@link SsoProtocolCards}. */
export type SsoProtocolCardsProps = {
  /** Optional protocol initially selected in the cards. */
  readonly defaultKind?: SsoProviderKind;
};

/**
 * Miniature sign-in preview illustrating the OIDC button placed under the password form.
 *
 * @returns Decorative preview card.
 */
function OidcMiniPreview() {
  const { t } = useTranslation();

  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-center rounded-t-card border-b border-border bg-canvas px-4 py-5"
    >
      <div className="flex w-44 flex-col gap-1.5 rounded-inner border border-border-strong bg-surface p-3 shadow-edge">
        <span className="text-micro font-semibold text-foreground">
          {t('settings.sso.empty.previewSignIn', 'Sign in')}
        </span>
        <span className="flex h-5 items-center rounded-chip border border-border bg-surface-raised px-2 text-micro text-foreground-subtle">
          {t('settings.sso.empty.previewUsername', 'Username')}
        </span>
        <span className="flex h-5 items-center rounded-chip border border-border bg-surface-raised px-2 text-micro text-foreground-subtle">
          {t('settings.sso.empty.previewPassword', 'Password')}
        </span>
        <span className="flex h-5 items-center justify-center rounded-pill bg-primary text-micro font-medium text-primary-foreground">
          {t('settings.sso.empty.previewSignIn', 'Sign in')}
        </span>
        <span className="text-center text-micro text-foreground-subtle">
          {t('settings.sso.empty.previewOr', 'or')}
        </span>
        <span className="flex h-5 items-center justify-center gap-1 rounded-pill border border-border-strong bg-surface-raised text-micro font-medium text-foreground">
          <AppIcon id="shield-check" size={10} className="text-primary" />
          {t('settings.sso.empty.previewOidcButton', 'Continue with SSO')}
        </span>
      </div>
    </div>
  );
}

/**
 * Miniature sign-in preview illustrating the domain hint inside the regular password form.
 *
 * @returns Decorative preview card.
 */
function LdapMiniPreview() {
  const { t } = useTranslation();

  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-center rounded-t-card border-b border-border bg-canvas px-4 py-5"
    >
      <div className="flex w-44 flex-col gap-1.5 rounded-inner border border-border-strong bg-surface p-3 shadow-edge">
        <span className="text-micro font-semibold text-foreground">
          {t('settings.sso.empty.previewSignIn', 'Sign in')}
        </span>
        <span className="flex h-5 items-center rounded-chip border border-border bg-surface-raised px-2 font-mono text-micro text-foreground">
          {t('settings.sso.empty.previewDomainUser', 'anna.rossi')}
        </span>
        <span className="flex items-center gap-1 text-micro text-primary">
          <AppIcon id="building-2" size={10} />
          <span className="truncate">
            {t('settings.sso.empty.previewLdapHint', 'Domain account works here')}
          </span>
        </span>
        <span className="flex h-5 items-center rounded-chip border border-border bg-surface-raised px-2 text-micro text-foreground-subtle">
          {t('settings.sso.empty.previewPassword', 'Password')}
        </span>
        <span className="flex h-5 items-center justify-center rounded-pill bg-primary text-micro font-medium text-primary-foreground">
          {t('settings.sso.empty.previewSignIn', 'Sign in')}
        </span>
      </div>
    </div>
  );
}

/**
 * Renders the side-by-side OIDC vs LDAP empty-state cards and owner safety callout.
 *
 * @param props - See {@link SsoProtocolCardsProps}.
 * @returns Protocol selection section and safety note.
 */
export function SsoProtocolCards(props: SsoProtocolCardsProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<SsoProviderKind>(props.defaultKind ?? 'oidc');

  /**
   * Navigates to the 4-step setup wizard for the given protocol.
   *
   * @param kind - Protocol to configure.
   */
  const startSetup = (kind: SsoProviderKind): void => {
    void navigate(`/settings/people/sso/setup?kind=${kind}`);
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <GroupLabel as="h3" className="px-1">
          {t('settings.sso.empty.chooseHeading', 'Choose how people sign in')}
        </GroupLabel>

        <div
          className="grid gap-4 md:grid-cols-2"
          role="radiogroup"
          aria-label={t('settings.sso.empty.chooseHeading', 'Choose how people sign in')}
        >
          <div
            className={cn(
              'reveal flex flex-col overflow-hidden rounded-card border bg-surface transition-colors',
              selected === 'oidc'
                ? 'border-primary shadow-focus'
                : 'border-border hover:border-border-strong',
            )}
          >
            <button
              type="button"
              role="radio"
              aria-checked={selected === 'oidc'}
              onClick={() => {
                setSelected('oidc');
              }}
              className="flex grow flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
            >
              <OidcMiniPreview />
              <div className="flex grow flex-col gap-2 p-5">
                <div className="flex items-center gap-2.5">
                  <RadioMark isChosen={selected === 'oidc'} />
                  <span className="text-title font-medium text-foreground">
                    {t('settings.sso.protocols.oidcTitle', 'OpenID Connect (OIDC)')}
                  </span>
                </div>
                <p className="text-ui-sm leading-snug text-foreground-subtle">
                  {t(
                    'settings.sso.empty.oidcDescription',
                    'Adds a Continue with button under the password form. Accounts are created on first sign-in and inherit your provider 2FA.',
                  )}
                </p>
                <p className="mt-auto pt-2 text-caption text-foreground-subtle">
                  {t(
                    'settings.sso.empty.oidcExamples',
                    'Authentik, Authelia, Keycloak, Zitadel, Kanidm, Pocket ID, Google, Microsoft Entra ID',
                  )}
                </p>
              </div>
            </button>
            <div className="flex border-t border-border px-5 py-3.5">
              <Button
                variant={selected === 'oidc' ? 'primary' : 'ghost'}
                size="compact"
                onClick={() => {
                  startSetup('oidc');
                }}
                className="ml-auto"
              >
                {t('settings.sso.empty.setupOidc', 'Set up OIDC')}
                <AppIcon id="arrow-right" size={14} />
              </Button>
            </div>
          </div>

          <div
            className={cn(
              'reveal flex flex-col overflow-hidden rounded-card border bg-surface transition-colors',
              selected === 'ldap'
                ? 'border-primary shadow-focus'
                : 'border-border hover:border-border-strong',
            )}
          >
            <button
              type="button"
              role="radio"
              aria-checked={selected === 'ldap'}
              onClick={() => {
                setSelected('ldap');
              }}
              className="flex grow flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
            >
              <LdapMiniPreview />
              <div className="flex grow flex-col gap-2 p-5">
                <div className="flex items-center gap-2.5">
                  <RadioMark isChosen={selected === 'ldap'} />
                  <span className="text-title font-medium text-foreground">
                    {t('settings.sso.protocols.ldapTitle', 'LDAP / Active Directory')}
                  </span>
                </div>
                <p className="text-ui-sm leading-snug text-foreground-subtle">
                  {t(
                    'settings.sso.empty.ldapDescription',
                    'People sign in with their domain username and password in the regular form. Nebula syncs accounts every 15 minutes and keeps Nebula 2FA.',
                  )}
                </p>
                <p className="mt-auto pt-2 text-caption text-foreground-subtle">
                  {t(
                    'settings.sso.empty.ldapExamples',
                    'Active Directory, Samba AD, FreeIPA, OpenLDAP, LLDAP, Authentik LDAP, Kanidm',
                  )}
                </p>
              </div>
            </button>
            <div className="flex border-t border-border px-5 py-3.5">
              <Button
                variant={selected === 'ldap' ? 'primary' : 'ghost'}
                size="compact"
                onClick={() => {
                  startSetup('ldap');
                }}
                className="ml-auto"
              >
                {t('settings.sso.empty.setupLdap', 'Set up LDAP')}
                <AppIcon id="arrow-right" size={14} />
              </Button>
            </div>
          </div>
        </div>
      </section>

      <Note
        tone="accent"
        action={
          <Button
            size="compact"
            onClick={() => {
              startSetup(selected);
            }}
          >
            {selected === 'oidc'
              ? t('settings.sso.empty.setupOidc', 'Set up OIDC')
              : t('settings.sso.empty.setupLdap', 'Set up LDAP')}
            <AppIcon id="arrow-right" size={14} />
          </Button>
        }
      >
        <strong className="font-medium">
          {t('settings.sso.empty.ownerNoteTitle', 'Your owner password always stays active.')}
        </strong>{' '}
        {t(
          'settings.sso.empty.ownerNoteBody',
          'Only one SSO provider can be active at a time. Even if the provider goes offline or a certificate expires, you and any local-only accounts can still sign in.',
        )}
      </Note>
    </div>
  );
}
