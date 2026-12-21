/**
 * Setup Wizard Step 1 (`Prepare`).
 *
 * - For OIDC: displays aligned 3-column KV specs (`Redirect URI` with collapsible `Edit public
 *   URL`, `Client type`, `Scopes`, `Groups claim`) plus the optional 8-provider checklist.
 * - For LDAP: displays the unified 6-preset picker with integrated schema strip and TLS
 *   requirements.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LdapPresetId } from '@nebulahome/contracts';
import { Badge, Collapse, CopyButton, GroupLabel, Pill, TextField } from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { SettingsCard } from '@/routes/settings/settings-ui';
import {
  callbackUrlFor,
  DEFAULT_OIDC_SCOPES,
  getLdapPreset,
  GOOGLE_OIDC_SCOPES,
  type OidcGuideId,
} from '@/routes/settings/sso/sso-helpers';
import { LdapPresetPicker, OidcProviderGuide } from '@/routes/settings/sso/wizard/provider-guide';
import type { WizardState } from '@/routes/settings/sso/wizard/wizard-state';

/** Shared responsive 3-column key-value row layout. */
const KV_ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-t border-border py-3.5 first:border-t-0 sm:grid-cols-[168px_minmax(0,1fr)_auto]';

/** Props accepted by {@link StepPrepare}. */
export type StepPrepareProps = {
  readonly state: WizardState;
  readonly onChange: (patch: Partial<WizardState>) => void;
};

/**
 * Renders Step 1 of the Setup Wizard.
 *
 * @param props - See {@link StepPrepareProps}.
 * @returns Prepare step body.
 */
export function StepPrepare(props: StepPrepareProps) {
  const { t } = useTranslation();
  const { state, onChange } = props;
  const [isEditingUrl, setEditingUrl] = useState(false);

  if (state.kind === 'ldap') {
    const preset = getLdapPreset(state.ldapPreset);

    /**
     * Switches LDAP preset and populates matching schema attributes and nested-group flag.
     *
     * @param presetId - Newly chosen preset.
     */
    const pickPreset = (presetId: LdapPresetId): void => {
      const next = getLdapPreset(presetId);

      onChange({
        ldapPreset: presetId,
        nestedGroups: next.nestedGroups,
        ldapAttributes: { ...next.attributes },
        ldapPreview: null,
        connectionTest: null,
      });
    };

    return (
      <div className="flex flex-col gap-6">
        <LdapPresetPicker value={state.ldapPreset} onChange={pickPreset} />

        <section className="flex flex-col gap-3">
          <GroupLabel as="h3" className="px-1">
            {t('settings.sso.wizard.requirements', 'Requirements · {{preset}}', {
              preset: preset.label,
            })}
          </GroupLabel>
          <SettingsCard>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.wizard.reqServiceAccount', 'Service account')}
              </span>
              <span className="min-w-0 text-ui-sm text-foreground">{text(preset.bindHint)}</span>
              <span className="flex shrink-0 items-center justify-end">
                <Badge tone="neutral" size="small">
                  {t('settings.sso.wizard.readOnly', 'Read-only')}
                </Badge>
              </span>
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.wizard.reqEncryption', 'Encryption')}
              </span>
              <span className="min-w-0 text-ui-sm text-foreground">
                {t(
                  'settings.sso.wizard.reqEncryptionNote',
                  'LDAPS or StartTLS — plaintext LDAP is never permitted',
                )}
              </span>
              <span className="flex shrink-0 items-center justify-end">
                <Badge tone="accent" size="small">
                  {t('settings.sso.wizard.tlsRequired', 'TLS required')}
                </Badge>
              </span>
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.wizard.reqRootCa', 'Root CA cert')}
              </span>
              <span className="min-w-0 text-ui-sm text-foreground">{text(preset.caHint)}</span>
              <span className="flex shrink-0 items-center justify-end">
                <Badge tone="neutral" size="small">
                  {t('settings.sso.wizard.ifSelfSigned', 'If self-signed')}
                </Badge>
              </span>
            </div>
          </SettingsCard>
        </section>
      </div>
    );
  }

  const isGoogle = state.oidcGuide === 'google';
  const scopes = isGoogle ? GOOGLE_OIDC_SCOPES : DEFAULT_OIDC_SCOPES;
  const redirectUri = callbackUrlFor(state.publicUrl);

  /**
   * Selects an optional OIDC provider guide and applies Google defaults automatically.
   *
   * @param guide - Chosen guide id or null to collapse.
   */
  const pickGuide = (guide: OidcGuideId | null): void => {
    const googleSelected = guide === 'google';

    onChange({
      oidcGuide: guide,
      ...(googleSelected
        ? { scopes: GOOGLE_OIDC_SCOPES, defaultAccessPolicy: 'approve' as const }
        : { scopes: DEFAULT_OIDC_SCOPES }),
    });
  };

  /**
   * Toggles completion state for one provider-guide step checkbox.
   *
   * @param key - Composite guide+step key.
   */
  const toggleGuideCheck = (key: string): void => {
    onChange({
      guideChecks: {
        ...state.guideChecks,
        [key]: state.guideChecks[key] !== true,
      },
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <GroupLabel as="h3">
            {t('settings.sso.wizard.oidcValuesHeading', 'Values for your provider')}
          </GroupLabel>
          <button
            type="button"
            onClick={() => {
              setEditingUrl(!isEditingUrl);
            }}
            className="text-caption font-medium text-primary transition-colors hover:text-primary-hover"
          >
            {isEditingUrl
              ? t('settings.sso.wizard.doneEditingUrl', 'Done editing URL')
              : t('settings.sso.wizard.editPublicUrl', 'Edit public URL')}
          </button>
        </div>

        <SettingsCard>
          <Collapse isOpen={isEditingUrl}>
            <div className="-mx-4 border-b border-border bg-well px-4 py-3.5">
              <TextField
                label={t('settings.sso.connection.publicUrl', 'Nebula public URL')}
                value={state.publicUrl}
                onChange={(event) => {
                  onChange({ publicUrl: event.target.value });
                }}
                hint={t(
                  'settings.sso.wizard.publicUrlHint',
                  'Prefilled from your browser origin. Change if behind a reverse proxy.',
                )}
                className="max-w-lg font-mono"
              />
            </div>
          </Collapse>

          <div className={KV_ROW}>
            <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
              {t('settings.sso.wizard.redirectUri', 'Redirect URI')}
            </span>
            <span className="min-w-0 truncate font-mono text-mono-caption text-foreground">
              {redirectUri}
            </span>
            <span className="flex shrink-0 items-center justify-end">
              <CopyButton value={redirectUri} />
            </span>
          </div>

          <div className={KV_ROW}>
            <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
              {t('settings.sso.wizard.clientType', 'Client type')}
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-2 text-ui-sm text-foreground">
              <span>{t('settings.sso.wizard.confidential', 'Confidential')}</span>
              <Badge tone="neutral" size="small">
                {t('settings.sso.wizard.pkceBadge', 'Auth Code + PKCE')}
              </Badge>
            </span>
            <span aria-hidden="true" />
          </div>

          <div className={KV_ROW}>
            <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
              {t('settings.sso.connection.scopes', 'Scopes')}
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="min-w-0 truncate font-mono text-mono-caption text-foreground">
                {scopes}
              </span>
              {isGoogle ? (
                <Pill tone="accent" size="small">
                  {t('settings.sso.wizard.googleOfflinePill', 'Offline handled automatically')}
                </Pill>
              ) : null}
            </span>
            <span className="flex shrink-0 items-center justify-end">
              <CopyButton value={scopes} />
            </span>
          </div>

          <div className={KV_ROW}>
            <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
              {t('settings.sso.connection.groupsClaim', 'Groups claim')}
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-2 text-ui-sm text-foreground">
              {isGoogle ? (
                <span className="text-foreground-subtle">
                  {t(
                    'settings.sso.wizard.googleNoGroups',
                    'Not sent by Google — new users queue for approval',
                  )}
                </span>
              ) : (
                <>
                  <span className="inline-flex h-6 items-center rounded-chip border border-border bg-surface-raised px-2 py-0.5 font-mono text-caption text-foreground">
                    {state.groupsClaim}
                  </span>
                  <span className="text-ui-sm text-foreground-subtle">
                    {t('settings.sso.wizard.customizableInAdvanced', 'Customizable in Advanced')}
                  </span>
                </>
              )}
            </span>
            <span className="flex shrink-0 items-center justify-end">
              {isGoogle ? null : <CopyButton value={state.groupsClaim} />}
            </span>
          </div>
        </SettingsCard>
      </section>

      <OidcProviderGuide
        selectedGuide={state.oidcGuide}
        checkedSteps={state.guideChecks}
        onSelectGuide={pickGuide}
        onToggleCheck={toggleGuideCheck}
      />
    </div>
  );
}
