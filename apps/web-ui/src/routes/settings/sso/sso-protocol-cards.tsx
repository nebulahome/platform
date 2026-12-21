/**
 * Empty-state protocol chooser comparing OpenID Connect (OIDC) and LDAP / Active Directory.
 *
 * Each card is a single selectable radio surface topped with a token-based glass miniature preview
 * of the resulting sign-in screen (`.sso-mini-sky` + `bg-glass` floating card). The single primary
 * call to action sits in the owner safety note underneath.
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
      className="sso-mini-sky flex h-[194px] items-center justify-center overflow-hidden border-b border-border px-4 py-4.5"
    >
      <div className="flex w-[224px] flex-col gap-[7px] rounded-[13px] border border-border-strong bg-glass p-3 shadow-float backdrop-blur-md">
        <span className="text-[11px] font-semibold text-foreground">
          {t('settings.sso.empty.previewSignIn', 'Sign in')}
        </span>
        <span className="flex h-5 items-center rounded-[6px] border border-border-strong bg-veil px-[7px] text-[10px] text-foreground-muted">
          {t('settings.sso.empty.previewUsername', 'Username')}
        </span>
        <span className="flex h-5 items-center rounded-[6px] border border-border-strong bg-veil px-[7px] text-[10px] text-foreground-muted">
          {'••••••••••'}
        </span>
        <span className="flex h-[21px] items-center justify-center rounded-pill bg-primary text-[10px] font-semibold text-primary-foreground">
          {t('settings.sso.empty.previewSignIn', 'Sign in')}
        </span>
        <span className="flex items-center gap-1.5 text-[9px] text-foreground-subtle">
          <span className="h-px flex-1 bg-border" />
          <span>{t('settings.sso.empty.previewOr', 'or')}</span>
          <span className="h-px flex-1 bg-border" />
        </span>
        <span className="flex h-[22px] items-center justify-center gap-[5px] rounded-pill border border-primary/55 bg-primary-soft text-[10px] font-medium text-foreground">
          <AppIcon id="shield-check" size={11} className="text-primary" />
          {t('settings.sso.empty.previewOidcButton', 'Continue with Casa SSO')}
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
      className="sso-mini-sky flex h-[194px] items-center justify-center overflow-hidden border-b border-border px-4 py-4.5"
    >
      <div className="flex w-[224px] flex-col gap-[7px] rounded-[13px] border border-border-strong bg-glass p-3 shadow-float backdrop-blur-md">
        <span className="text-[11px] font-semibold text-foreground">
          {t('settings.sso.empty.previewSignIn', 'Sign in')}
        </span>
        <span className="flex h-5 items-center rounded-[6px] border border-border-strong bg-veil px-[7px] text-[10px] text-foreground">
          {t('settings.sso.empty.previewDomainUser', 'anna.rossi')}
        </span>
        <span className="flex items-center gap-1 text-[9px] text-primary">
          <AppIcon id="building-2" size={9} className="shrink-0" />
          <span className="truncate">
            {t('settings.sso.empty.previewLdapHint', 'Your CASA domain account works here')}
          </span>
        </span>
        <span className="flex h-5 items-center rounded-[6px] border border-border-strong bg-veil px-[7px] text-[10px] text-foreground-muted">
          {'••••••••••'}
        </span>
        <span className="flex h-[21px] items-center justify-center rounded-pill bg-primary text-[10px] font-semibold text-primary-foreground">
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
          className="grid gap-3.5 md:grid-cols-2"
          role="radiogroup"
          aria-label={t('settings.sso.empty.chooseHeading', 'Choose how people sign in')}
        >
          <button
            type="button"
            role="radio"
            aria-checked={selected === 'oidc'}
            onClick={() => {
              setSelected('oidc');
            }}
            className={cn(
              'reveal flex flex-col overflow-hidden rounded-card border border-border bg-surface text-left transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              selected === 'oidc' ? 'sso-proto-chosen' : 'hover:border-border-strong',
            )}
          >
            <OidcMiniPreview />
            <div className="flex flex-1 flex-col gap-1.5 p-4.5">
              <div className="flex items-center gap-2.5">
                <RadioMark isChosen={selected === 'oidc'} />
                <span className="text-title font-medium text-foreground">
                  {t('settings.sso.protocols.oidcTitle', 'OpenID Connect (OIDC)')}
                </span>
              </div>
              <p className="mt-0.5 mb-1.5 text-ui-sm leading-snug text-foreground-subtle">
                {t(
                  'settings.sso.empty.oidcDescription',
                  'Adds a “Continue with …” button under the password form. Accounts are created on first sign-in and inherit your provider’s 2FA.',
                )}
              </p>
              <p className="mt-auto text-caption text-foreground-subtle">
                {t(
                  'settings.sso.empty.oidcExamples',
                  'Authentik · Authelia · Keycloak · Zitadel · Kanidm · Pocket ID · Google · Microsoft 365',
                )}
              </p>
            </div>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={selected === 'ldap'}
            onClick={() => {
              setSelected('ldap');
            }}
            className={cn(
              'reveal flex flex-col overflow-hidden rounded-card border border-border bg-surface text-left transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              selected === 'ldap' ? 'sso-proto-chosen' : 'hover:border-border-strong',
            )}
          >
            <LdapMiniPreview />
            <div className="flex flex-1 flex-col gap-1.5 p-4.5">
              <div className="flex items-center gap-2.5">
                <RadioMark isChosen={selected === 'ldap'} />
                <span className="text-title font-medium text-foreground">
                  {t('settings.sso.protocols.ldapTitle', 'LDAP / Active Directory')}
                </span>
              </div>
              <p className="mt-0.5 mb-1.5 text-ui-sm leading-snug text-foreground-subtle">
                {t(
                  'settings.sso.empty.ldapDescription',
                  'People sign in with their domain username and password in the regular form. Nebula syncs accounts every 15 minutes and keeps Nebula 2FA.',
                )}
              </p>
              <p className="mt-auto text-caption text-foreground-subtle">
                {t(
                  'settings.sso.empty.ldapExamples',
                  'Active Directory · Samba AD · FreeIPA · OpenLDAP · LLDAP · Authentik LDAP · Kanidm',
                )}
              </p>
            </div>
          </button>
        </div>
      </section>

      <Note
        tone="accent"
        action={
          <Button
            onClick={() => {
              startSetup(selected);
            }}
          >
            {selected === 'oidc'
              ? t('settings.sso.empty.setupOidc', 'Set up OpenID Connect')
              : t('settings.sso.empty.setupLdap', 'Set up LDAP')}
            <AppIcon id="arrow-right" size={15} />
          </Button>
        }
      >
        <strong className="mb-0.5 block font-medium text-foreground">
          {t('settings.sso.empty.ownerNoteTitle', 'Your owner password always stays active')}
        </strong>
        {t(
          'settings.sso.empty.ownerNoteBody',
          'Only one SSO provider can be active at a time. Even if the provider goes offline or a certificate expires, you and any local-only accounts can still sign in.',
        )}
      </Note>
    </div>
  );
}
