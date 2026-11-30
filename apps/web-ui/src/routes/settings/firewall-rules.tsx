/**
 * Settings › Network › Firewall › Rules (HANDOFF_FIREWALL.md §10.4, boards FWS-Settings, FWS-Rule, FWS-States):
 * the addresses, ranges and networks blocked or always allowed, filtered by kind; each with where it applies,
 * when it ends and what it stopped; a menu to edit it, add a day, make it permanent or delete it (with Undo).
 * `?rule=<id>` brings a rule into view, as "Open the rule" does.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import type { FirewallRule, FirewallRuleCheck } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  cn,
  Modal,
  Note,
  OverflowMenu,
  RadioGroup,
  Segmented,
  TextField,
  useNow,
  type MenuItem,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import {
  FIREWALL_QUERY_KEYS,
  checkFirewallRule,
  fetchFirewallRules,
  updateFirewallRule,
  type RuleDraft,
} from '@/firewall/api';
import { toMessage } from '@/lib/error-message';
import { shortCount } from '@/lib/format-count';
import { durationText, shortTime } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';
import { signalled } from '@/lib/signalled';
import { useDebounced } from '@/lib/use-debounced';
import { ruleTargetText, useFirewallActions } from '@/routes/firewall/firewall-actions';

import { SettingsSection } from './settings-ui';

/** The filter chips. */
type Filter = 'all' | 'block' | 'allow' | 'auto';

/**
 * The rules in force.
 *
 * @returns The query.
 */
export function useFirewallRules() {
  return useQuery<FirewallRule[]>({
    queryKey: FIREWALL_QUERY_KEYS.rules,
    queryFn: signalled(fetchFirewallRules),
    refetchInterval: 30_000,
  });
}

/**
 * The ring of a rule that ends: how much of its time is left.
 *
 * @param props - The rule.
 * @param props.rule - The rule.
 * @returns The icon.
 */
export function RuleMark(props: { readonly rule: FirewallRule }) {
  const { rule } = props;
  const now = useNow(60_000);
  const tone =
    rule.kind === 'allow'
      ? 'bg-success-soft text-success'
      : rule.kind === 'auto'
        ? 'bg-warning-soft text-warning'
        : 'bg-danger-soft text-danger';
  const icon =
    rule.kind === 'allow'
      ? 'shield-check'
      : rule.kind === 'auto'
        ? 'bot'
        : rule.asn === null
          ? 'ban'
          : 'network';
  const share =
    rule.until === null
      ? null
      : Math.max(
          0,
          Math.min(
            1,
            (rule.until.getTime() - now) /
              Math.max(1, rule.until.getTime() - rule.createdAt.getTime()),
          ),
        );
  return (
    <span
      className={cn(
        'relative inline-flex size-10 shrink-0 items-center justify-center rounded-full',
        tone,
      )}
    >
      {share === null ? null : (
        <svg viewBox="0 0 40 40" className="absolute inset-0 size-10 -rotate-90" aria-hidden="true">
          <circle
            cx="20"
            cy="20"
            r="18"
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.2}
            strokeWidth={2}
          />
          <circle
            cx="20"
            cy="20"
            r="18"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeDasharray={`${String(share * 113.1)} 113.1`}
            strokeLinecap="round"
          />
        </svg>
      )}
      <AppIcon id={icon} className="size-4" />
    </span>
  );
}

/**
 * The rules section.
 *
 * @returns The section.
 */
export function FirewallRules() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const canWrite = can('firewall:write');
  const actions = useFirewallActions();
  const [params] = useSearchParams();
  const highlighted = params.get('rule');
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<FirewallRule | 'new' | null>(null);
  const query = useFirewallRules();
  const rules = query.data ?? [];
  const shown = filter === 'all' ? rules : rules.filter((rule) => rule.kind === filter);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const now = useNow(60_000);

  useEffect(() => {
    highlightRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [highlighted, query.data]);

  const counts: [Filter, string, number][] = [
    ['all', t('settings.firewall.rulesAll', 'All'), rules.length],
    [
      'block',
      t('settings.firewall.rulesBlocked', 'Blocked'),
      rules.filter((rule) => rule.kind === 'block').length,
    ],
    [
      'allow',
      t('settings.firewall.rulesAllowed', 'Allowed'),
      rules.filter((rule) => rule.kind === 'allow').length,
    ],
    [
      'auto',
      t('settings.firewall.rulesAuto', 'Automatic'),
      rules.filter((rule) => rule.kind === 'auto').length,
    ],
  ];

  /**
   * A rule's menu.
   *
   * @param rule - The rule.
   * @returns Its items.
   */
  const menuOf = (rule: FirewallRule): MenuItem[] => [
    {
      label: t('settings.firewall.ruleEdit', 'Edit'),
      icon: 'pencil',
      /**
       * Does what the button says.
       */
      onSelect: () => {
        setEditing(rule);
      },
    },
    ...(rule.until === null
      ? []
      : [
          {
            label: t('settings.firewall.ruleAddDay', 'Add a day'),
            icon: 'calendar-plus' as const,
            /**
             * Does what the button says.
             */
            onSelect: () => {
              actions.extendRule(rule);
            },
          },
          {
            label: t('settings.firewall.rulePermanent', 'Make it permanent'),
            icon: 'lock' as const,
            /**
             * Does what the button says.
             */
            onSelect: () => {
              actions.blockForGood(rule.id, ruleTargetText(rule), rule.until);
            },
          },
        ]),
    {
      label: t('settings.firewall.ruleDelete', 'Delete'),
      icon: 'trash-2',
      tone: 'danger',
      /**
       * Does what the button says.
       */
      onSelect: () => {
        actions.deleteRule(rule);
      },
    },
  ];

  return (
    <SettingsSection
      label={t('settings.firewall.rules', 'Rules')}
      action={
        canWrite ? (
          <Button
            size="compact"
            onClick={() => {
              setEditing('new');
            }}
          >
            <AppIcon id="plus" className="size-3.5" />
            {t('settings.firewall.addRule', 'Add rule')}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-wrap gap-1 py-3">
        {counts.map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => {
              setFilter(value);
            }}
            className={cn(
              'inline-flex h-8 items-center gap-2 rounded-pill border px-3 text-ui-sm',
              filter === value
                ? 'border-border-strong bg-surface-raised font-medium text-foreground'
                : 'border-transparent text-foreground-muted hover:text-foreground',
            )}
          >
            {label}
            <span className="font-mono text-caption text-foreground-subtle">{count}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="m-0 border-t border-border py-5 text-ui-sm text-foreground-subtle">
          {t(
            'settings.firewall.noRules',
            'No rule yet. Block an address from System › Firewall, or add one here.',
          )}
        </p>
      ) : null}
      {shown.map((rule) => {
        const isHighlighted = rule.id === highlighted;
        const facts = [
          rule.note === '' ? null : rule.note,
          rule.target === null ? null : rule.org,
          rule.asn !== null && rule.target === null
            ? t('settings.firewall.ruleRanges', 'Network AS{{asn}} · {{n}} ranges', {
                asn: rule.asn,
                n: shortCount(rule.size),
              })
            : rule.size > 1
              ? t('settings.firewall.ruleAddresses', '{{n}} addresses', {
                  n: shortCount(rule.size),
                })
              : null,
        ].filter((part): part is string => part !== null && part !== '');
        return (
          <div
            key={rule.id}
            ref={isHighlighted ? highlightRef : undefined}
            className={cn(
              'grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3.5 border-t border-border py-3 sm:grid-cols-[40px_minmax(0,1.6fr)_minmax(120px,1fr)_100px_32px]',
              isHighlighted && '-mx-4 rounded-card bg-primary/8 px-4 ring-1 ring-primary/50',
            )}
          >
            <RuleMark rule={rule} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-ui text-foreground">{ruleTargetText(rule)}</span>
                {rule.kind === 'auto' ? (
                  <span className="rounded-pill bg-warning-soft px-2 text-caption text-warning">
                    {t('settings.firewall.rulesAuto', 'Automatic')}
                  </span>
                ) : rule.kind === 'allow' ? (
                  <span className="rounded-pill bg-success-soft px-2 text-caption text-success">
                    {t('settings.firewall.ruleAllowed', 'Allowed')}
                  </span>
                ) : rule.target === null ? (
                  <span className="rounded-pill bg-foreground/4 px-2 text-caption text-foreground-muted">
                    {t('settings.firewall.ruleNetwork', 'Network')}
                  </span>
                ) : null}
              </span>
              <span className="truncate text-caption text-foreground-subtle">
                {facts.join(' · ')}
              </span>
            </span>
            <span className="hidden flex-col gap-0.5 sm:flex">
              <span className="text-ui-sm text-foreground-muted">
                {rule.scope === 'web'
                  ? t('firewall.scope.web', 'Only the web interface')
                  : t('settings.firewall.ruleEveryPort', 'Every Nebula port')}
              </span>
              <span className="font-mono text-caption text-foreground-subtle">
                {rule.until === null
                  ? t('firewall.duration.always', 'Always')
                  : rule.until.getTime() - now < 86_400_000
                    ? t('settings.firewall.ruleLeft', '{{left}} left', {
                        left: durationText(Math.max(0, rule.until.getTime() - now)),
                      })
                    : t('settings.firewall.ruleUntil', 'Until {{when}}', {
                        when: shortTime(rule.until),
                      })}
              </span>
            </span>
            <span className="hidden font-mono text-caption text-foreground-muted sm:block">
              {rule.kind === 'allow'
                ? t('settings.firewall.ruleLetIn', '{{n}} let in', { n: shortCount(rule.hits) })
                : t('settings.firewall.ruleStopped', '{{n}} stopped', { n: shortCount(rule.hits) })}
            </span>
            {canWrite ? (
              <OverflowMenu
                items={menuOf(rule)}
                label={t('settings.firewall.ruleMenu', 'What to do with {{target}}', {
                  target: ruleTargetText(rule),
                })}
              />
            ) : (
              <span />
            )}
          </div>
        );
      })}

      {editing === null ? null : (
        <RuleDialog
          rule={editing === 'new' ? null : editing}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </SettingsSection>
  );
}

/**
 * What the target field says while the owner types.
 *
 * @param props - The check.
 * @param props.check - What the server answered.
 * @param props.kind - Block or allow.
 * @param props.onPick - Picks a network a name matched.
 * @returns The line, or nothing.
 */
function CheckLine(props: {
  readonly check: FirewallRuleCheck;
  readonly kind: RuleDraft['kind'];
  readonly onPick: (target: string) => void;
}) {
  const { t } = useTranslation();
  const { check } = props;
  if (check.networks.length > 0) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-caption text-foreground-subtle">
          {t('settings.firewall.checkNetworks', 'Networks with that name:')}
        </span>
        {check.networks.map((network) => (
          <button
            key={network.asn}
            type="button"
            onClick={() => {
              props.onPick(`AS${String(network.asn)}`);
            }}
            className="flex items-center justify-between rounded-tile px-2 py-1.5 text-left text-ui-sm text-foreground hover:bg-surface-raised"
          >
            <span>
              {network.org}{' '}
              <span className="font-mono text-caption text-foreground-subtle">
                {t('settings.firewall.asn', 'AS{{asn}}', { asn: network.asn })}
              </span>
            </span>
            <span className="text-caption text-foreground-subtle">
              {t('settings.firewall.checkRanges', '{{n}} ranges', {
                n: shortCount(network.ranges),
              })}
            </span>
          </button>
        ))}
      </div>
    );
  }
  if (check.problem === 'invalid') {
    return (
      <span className="text-caption text-danger">
        {t(
          'settings.firewall.checkInvalid',
          'Not an address, a range or a network (AS and its number).',
        )}
      </span>
    );
  }
  if (check.problem === 'home') {
    return (
      <span className="text-caption text-danger">
        {t(
          'settings.firewall.checkHome',
          'That is your network: it always gets in, so the rule could not do anything.',
        )}
      </span>
    );
  }
  const what = [
    check.canonical,
    check.org,
    check.country === null ? null : regionName(check.country),
    check.isNetwork
      ? t('settings.firewall.checkRanges', '{{n}} ranges', { n: shortCount(check.size) })
      : check.size > 1
        ? t('settings.firewall.ruleAddresses', '{{n}} addresses', { n: shortCount(check.size) })
        : null,
    check.seen.connections > 0
      ? t('settings.firewall.checkSeen', '{{n}} connections today', {
          n: shortCount(check.seen.connections),
        })
      : null,
  ].filter((part): part is string => part !== null);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-caption text-foreground-muted">{what.join(' · ')}</span>
      {check.covered === null ? null : (
        <span className="text-caption text-warning">
          {t('settings.firewall.checkCovered', 'The rule {{target}} already covers it.', {
            target: check.covered.target,
          })}
        </span>
      )}
      {check.isYours && props.kind === 'block' ? (
        <span className="text-caption text-danger">
          {t(
            'settings.firewall.checkYours',
            'This page is connected from inside it: blocking it closes this page.',
          )}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Making a rule, or changing one (board FWS-Rule).
 *
 * @param props - The rule to change, or null for a new one.
 * @param props.rule - The rule.
 * @param props.onClose - Closes the dialog.
 * @returns The dialog.
 */
function RuleDialog(props: { readonly rule: FirewallRule | null; readonly onClose: () => void }) {
  const { t } = useTranslation();
  const actions = useFirewallActions();
  const { rule } = props;
  const [kind, setKind] = useState<RuleDraft['kind']>(rule?.kind === 'allow' ? 'allow' : 'block');
  const [target, setTarget] = useState('');
  const [scope, setScope] = useState<RuleDraft['scope']>(rule?.scope ?? 'nebula');
  const [duration, setDuration] = useState<RuleDraft['duration'] | 'keep'>(
    rule === null ? 'always' : 'keep',
  );
  const [note, setNote] = useState(rule?.note ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const typed = useDebounced(target.trim(), 300);
  const check = useQuery<FirewallRuleCheck>({
    queryKey: [...FIREWALL_QUERY_KEYS.rules, 'check', kind, typed],
    /**
     * Reads it.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns What it read.
     */
    queryFn: async ({ signal }) => checkFirewallRule(kind, typed, signal),
    enabled: rule === null && typed.length >= 2,
  });
  const canSave =
    rule !== null || (typed.length >= 2 && check.data?.problem === null && target.trim() === typed);

  /** Saves the rule. */
  const save = (): void => {
    setSaving(true);
    setProblem(null);
    void (async (): Promise<void> => {
      try {
        if (rule === null) {
          const made = await actions.block({
            kind,
            target: typed,
            scope: kind === 'allow' ? 'nebula' : scope,
            duration: duration === 'keep' ? 'always' : duration,
            note: note.trim(),
          });
          if (made !== null) props.onClose();
        } else {
          const span = { '1h': 3_600_000, '1d': 86_400_000, '1w': 604_800_000 } as const;
          await updateFirewallRule(rule.id, {
            scope,
            note: note.trim(),
            ...(duration === 'keep'
              ? {}
              : { until: duration === 'always' ? null : new Date(Date.now() + span[duration]) }),
          });
          props.onClose();
        }
      } catch (error) {
        setProblem(toMessage(error));
      } finally {
        setSaving(false);
      }
    })();
  };

  return (
    <Modal
      isOpen
      onClose={props.onClose}
      size="large"
      layout="card"
      title={
        rule === null
          ? t('settings.firewall.ruleNew', 'Add a rule')
          : t('settings.firewall.ruleEditTitle', 'Edit the rule for {{target}}', {
              target: ruleTargetText(rule),
            })
      }
      footer={
        <>
          <Button variant="ghost" onClick={props.onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            variant={kind === 'block' ? 'danger' : 'primary'}
            disabled={!canSave}
            isBusy={isSaving}
            onClick={save}
          >
            {rule !== null
              ? t('common.save', 'Save')
              : kind === 'block'
                ? t('firewall.block.block', 'Block')
                : t('settings.firewall.ruleAllow', 'Always allow')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {rule === null ? (
          <>
            <Segmented
              label={t('settings.firewall.ruleKind', 'What the rule does')}
              value={kind}
              onChange={setKind}
              options={[
                { value: 'block', label: t('firewall.block.block', 'Block') },
                { value: 'allow', label: t('settings.firewall.ruleAllow', 'Always allow') },
              ]}
              className="self-start"
            />
            <div className="flex flex-col gap-2">
              <TextField
                label={t('settings.firewall.ruleTarget', 'Address, range or network')}
                placeholder={t(
                  'settings.firewall.ruleTargetHint',
                  '203.0.113.7, 203.0.113.0/24, AS9009 or a name',
                )}
                value={target}
                maxLength={60}
                className="font-mono"
                onChange={(event) => {
                  setTarget(event.target.value);
                }}
              />
              {check.data === undefined || typed.length < 2 ? null : (
                <CheckLine check={check.data} kind={kind} onPick={setTarget} />
              )}
            </div>
          </>
        ) : null}

        {kind === 'block' ? (
          <RadioGroup
            label={t('firewall.block.where', 'Where')}
            look="cards"
            value={scope}
            onChange={setScope}
            options={[
              {
                value: 'nebula',
                label: t('firewall.scope.nebula', 'Every port of Nebula'),
                note: t(
                  'firewall.scope.nebulaNote',
                  'The web interface, MQTT and the containers Nebula installed. Other programs on this computer are never touched.',
                ),
              },
              {
                value: 'web',
                label: t('firewall.scope.web', 'Only the web interface'),
                note: t('firewall.scope.webNote', 'It can still reach MQTT and the rest.'),
              },
            ]}
          />
        ) : null}

        <div className="flex flex-col gap-2">
          <span className="text-ui-sm text-foreground-muted">
            {t('firewall.block.howLong', 'For how long')}
          </span>
          <Segmented
            label={t('firewall.block.howLong', 'For how long')}
            value={duration}
            onChange={setDuration}
            options={[
              ...(rule === null
                ? []
                : [{ value: 'keep' as const, label: t('settings.firewall.ruleKeep', 'As it is') }]),
              { value: '1h' as const, label: t('firewall.duration.hour', '1 hour') },
              { value: '1d' as const, label: t('firewall.duration.day', '1 day') },
              { value: '1w' as const, label: t('firewall.duration.week', '1 week') },
              { value: 'always' as const, label: t('firewall.duration.always', 'Always') },
            ]}
            className="self-start"
          />
        </div>

        <TextField
          label={t('firewall.block.note', 'Note · optional')}
          placeholder={t('firewall.block.notePlaceholder', 'Why, for when you look at it later')}
          value={note}
          maxLength={200}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />

        {problem === null ? null : <Note tone="danger">{problem}</Note>}
      </div>
    </Modal>
  );
}
