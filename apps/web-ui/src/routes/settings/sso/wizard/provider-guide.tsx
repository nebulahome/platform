/**
 * Optional collapsible OIDC provider guides (8 providers) and unified LDAP directory preset
 * selector (6 presets with integrated 4-column schema strip) used in Wizard Step 1.
 */
import { useTranslation } from 'react-i18next';

import type { LdapPresetId } from '@nebulahome/contracts';
import { AppIcon, CheckMark, cn, Collapse, GroupLabel, ToggleChip } from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { SettingsCard } from '@/routes/settings/settings-ui';
import {
  getLdapPreset,
  LDAP_PRESETS,
  OIDC_GUIDES,
  type OidcGuideId,
} from '@/routes/settings/sso/sso-helpers';

/** Props accepted by {@link OidcProviderGuide}. */
export type OidcProviderGuideProps = {
  readonly selectedGuide: OidcGuideId | null;
  readonly checkedSteps: Readonly<Record<string, boolean>>;
  readonly onSelectGuide: (guide: OidcGuideId | null) => void;
  readonly onToggleCheck: (key: string) => void;
};

/**
 * Renders the optional 8-provider OIDC setup checklist with interactive checkmarks.
 *
 * @param props - See {@link OidcProviderGuideProps}.
 * @returns The provider guide section.
 */
export function OidcProviderGuide(props: OidcProviderGuideProps) {
  const { t } = useTranslation();
  const { selectedGuide, checkedSteps, onSelectGuide, onToggleCheck } = props;
  const activeGuide = OIDC_GUIDES.find((guide) => guide.id === selectedGuide) ?? null;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <GroupLabel as="h3">
          {t('settings.sso.wizard.guideHeading', 'Provider guide · optional')}
        </GroupLabel>
        <span className="text-caption text-foreground-subtle">
          {t('settings.sso.wizard.anyProvider', 'Any standard OIDC provider works')}
        </span>
      </div>

      <SettingsCard className="overflow-hidden">
        <div className="flex flex-wrap gap-1.5 py-3.5">
          {OIDC_GUIDES.map((guide) => {
            const isSelected = guide.id === selectedGuide;

            return (
              <ToggleChip
                key={guide.id}
                isOn={isSelected}
                label={guide.label}
                onToggle={() => {
                  onSelectGuide(isSelected ? null : guide.id);
                }}
              />
            );
          })}
        </div>

        <Collapse isOpen={activeGuide !== null}>
          {activeGuide === null ? null : (
            <div className="-mx-4 divide-y divide-border border-t border-border">
              {activeGuide.steps.map((step) => {
                const checkKey = `${activeGuide.id}:${step.id}`;
                const isDone = checkedSteps[checkKey] === true;

                return (
                  <button
                    key={checkKey}
                    type="button"
                    role="checkbox"
                    aria-checked={isDone}
                    onClick={() => {
                      onToggleCheck(checkKey);
                    }}
                    className={cn(
                      'flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-raised/60',
                      isDone && 'opacity-60',
                    )}
                  >
                    <CheckMark state={isDone} className="mt-0.5" />
                    <span className="flex min-w-0 flex-col gap-1.5">
                      <span
                        className={cn(
                          'text-ui font-medium text-foreground',
                          isDone && 'line-through',
                        )}
                      >
                        {text(step.title)}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {step.path.map((segment, index) => (
                          <span key={segment} className="flex items-center gap-1.5">
                            {index === 0 ? null : (
                              <AppIcon
                                id="chevron-right"
                                size={11}
                                className="text-foreground-subtle"
                              />
                            )}
                            <span className="inline-flex h-5.5 items-center rounded-chip border border-border bg-surface-raised px-2 font-mono text-[11.5px] whitespace-nowrap text-foreground-muted">
                              {segment}
                            </span>
                          </span>
                        ))}
                        {step.highlight === undefined ? null : (
                          <>
                            <AppIcon
                              id="arrow-right"
                              size={11}
                              className="text-foreground-subtle"
                            />
                            <span className="inline-flex h-5.5 items-center rounded-chip border border-primary/35 bg-primary-soft px-2 font-mono text-[11.5px] whitespace-nowrap text-primary">
                              {text(step.highlight)}
                            </span>
                          </>
                        )}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Collapse>
      </SettingsCard>
    </section>
  );
}

/** Props accepted by {@link LdapPresetPicker}. */
export type LdapPresetPickerProps = {
  readonly value: LdapPresetId;
  readonly onChange: (presetId: LdapPresetId) => void;
};

/**
 * Renders the 6 verified LDAP directory presets inside a single unified card with an integrated
 * 4-column schema summary strip (`Login | Email | Groups | Default`).
 *
 * @param props - See {@link LdapPresetPickerProps}.
 * @returns Unified preset selector card.
 */
export function LdapPresetPicker(props: LdapPresetPickerProps) {
  const { t } = useTranslation();
  const { value, onChange } = props;
  const active = getLdapPreset(value);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <GroupLabel as="h3">
          {t('settings.sso.wizard.ldapPresetHeading', 'Directory preset')}
        </GroupLabel>
        <span className="text-caption text-foreground-subtle">
          {t('settings.sso.wizard.ldapPresetSub', 'Pre-fills schema attributes for the next steps')}
        </span>
      </div>

      <SettingsCard className="overflow-hidden">
        <div
          aria-label={t('settings.sso.wizard.ldapPresetHeading', 'Directory preset')}
          className="flex flex-wrap gap-1.5 py-3.5"
        >
          {LDAP_PRESETS.map((preset) => (
            <ToggleChip
              key={preset.id}
              isOn={preset.id === value}
              label={preset.label}
              onToggle={() => {
                onChange(preset.id);
              }}
            />
          ))}
        </div>

        <dl className="-mx-4 grid grid-cols-2 border-t border-border bg-well sm:grid-cols-4">
          <div className="flex flex-col gap-0.75 px-4 py-2.75">
            <dt className="font-mono text-micro tracking-wider text-foreground-subtle uppercase">
              {t('settings.sso.wizard.attrLogin', 'Login')}
            </dt>
            <dd className="truncate font-mono text-mono-caption text-foreground">
              {active.attributes.username}
            </dd>
          </div>
          <div className="flex flex-col gap-0.75 border-l border-border px-4 py-2.75">
            <dt className="font-mono text-micro tracking-wider text-foreground-subtle uppercase">
              {t('settings.sso.wizard.attrEmail', 'Email')}
            </dt>
            <dd className="truncate font-mono text-mono-caption text-foreground">
              {active.attributes.email}
            </dd>
          </div>
          <div className="flex flex-col gap-0.75 border-t border-border px-4 py-2.75 sm:border-t-0 sm:border-l">
            <dt className="font-mono text-micro tracking-wider text-foreground-subtle uppercase">
              {t('settings.sso.wizard.attrGroups', 'Groups')}
            </dt>
            <dd className="truncate font-mono text-mono-caption text-foreground">
              {active.attributes.groups}
            </dd>
          </div>
          <div className="flex flex-col gap-0.75 border-t border-l border-border px-4 py-2.75 sm:border-t-0">
            <dt className="font-mono text-micro tracking-wider text-foreground-subtle uppercase">
              {t('settings.sso.wizard.attrTransport', 'Default')}
            </dt>
            <dd className="truncate font-mono text-mono-caption text-foreground">
              {t('settings.sso.wizard.ldapsPort', 'LDAPS {{port}}', {
                port: active.defaultPort,
              })}
            </dd>
          </div>
        </dl>
      </SettingsCard>
    </section>
  );
}
