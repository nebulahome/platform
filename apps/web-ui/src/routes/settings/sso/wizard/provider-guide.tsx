/**
 * Optional collapsible OIDC provider guides (8 providers) and LDAP directory preset selector
 * (6 presets with `FactGrid` schema preview) used in Wizard Step 1.
 */
import { useTranslation } from 'react-i18next';

import type { LdapPresetId } from '@nebulahome/contracts';
import { AppIcon, CheckMark, Chip, cn, Collapse, FactGrid, GroupLabel } from '@nebulahome/ui';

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
          {t('settings.sso.wizard.guideHeading', 'Provider guide - optional')}
        </GroupLabel>
        <span className="text-caption text-foreground-subtle">
          {t('settings.sso.wizard.anyProvider', 'Any standard OIDC provider works')}
        </span>
      </div>

      <SettingsCard className="p-0">
        <div className="flex flex-wrap gap-2 px-5 py-4">
          {OIDC_GUIDES.map((guide) => {
            const isSelected = guide.id === selectedGuide;

            return (
              <button
                key={guide.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  onSelectGuide(isSelected ? null : guide.id);
                }}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-pill border px-3 text-ui-sm transition-colors',
                  isSelected
                    ? 'border-primary/50 bg-primary-soft font-medium text-primary'
                    : 'border-border-strong bg-surface-raised text-foreground-muted hover:text-foreground',
                )}
              >
                {isSelected ? <AppIcon id="check" size={13} /> : null}
                {guide.label}
              </button>
            );
          })}
        </div>

        <Collapse isOpen={activeGuide !== null}>
          {activeGuide === null ? null : (
            <div className="divide-y divide-border border-t border-border">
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
                      'flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors hover:bg-surface-raised/60',
                      isDone && 'opacity-70',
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
                            <Chip size="small" tone="quiet">
                              {segment}
                            </Chip>
                          </span>
                        ))}
                        {step.highlight === undefined ? null : (
                          <>
                            <AppIcon
                              id="arrow-right"
                              size={11}
                              className="text-foreground-subtle"
                            />
                            <Chip size="small" tone="primary">
                              {text(step.highlight)}
                            </Chip>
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
 * Renders the 6 verified LDAP directory presets and a `FactGrid` preview of the chosen schema.
 *
 * @param props - See {@link LdapPresetPickerProps}.
 * @returns Preset selector cards and schema preview grid.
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

      <div
        role="radiogroup"
        aria-label={t('settings.sso.wizard.ldapPresetHeading', 'Directory preset')}
        className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
      >
        {LDAP_PRESETS.map((preset) => {
          const isSelected = preset.id === value;

          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => {
                onChange(preset.id);
              }}
              className={cn(
                'flex items-center justify-between gap-2 rounded-card border px-4 py-3 text-left transition-colors',
                isSelected
                  ? 'border-primary bg-primary-soft text-foreground'
                  : 'border-border bg-surface text-foreground-muted hover:border-border-strong hover:text-foreground',
              )}
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-ui font-medium text-foreground">{preset.label}</span>
                <span className="font-mono text-micro text-foreground-subtle">
                  {t('settings.sso.wizard.ldapsPort', 'LDAPS {{port}}', {
                    port: preset.defaultPort,
                  })}
                </span>
              </span>
              {isSelected ? (
                <AppIcon id="check" size={15} className="shrink-0 text-primary" />
              ) : null}
            </button>
          );
        })}
      </div>

      <FactGrid
        facts={[
          {
            label: t('settings.sso.wizard.attrLogin', 'Login'),
            value: active.attributes.username,
            isMono: true,
          },
          {
            label: t('settings.sso.wizard.attrEmail', 'Email'),
            value: active.attributes.email,
            isMono: true,
          },
          {
            label: t('settings.sso.wizard.attrGroups', 'Groups'),
            value: active.attributes.groups,
            isMono: true,
          },
          {
            label: t('settings.sso.wizard.attrId', 'Immutable ID'),
            value: active.attributes.externalId,
            isMono: true,
          },
          {
            label: t('settings.sso.wizard.attrTransport', 'Default'),
            value: t('settings.sso.wizard.ldapsPort', 'LDAPS {{port}}', {
              port: active.defaultPort,
            }),
            isMono: true,
          },
          {
            label: t('settings.sso.wizard.attrNested', 'Nested groups'),
            value: active.nestedGroups
              ? t('settings.sso.wizard.nestedEnabled', 'Supported')
              : t('settings.sso.wizard.nestedDirect', 'Direct only'),
          },
        ]}
      />
    </section>
  );
}
