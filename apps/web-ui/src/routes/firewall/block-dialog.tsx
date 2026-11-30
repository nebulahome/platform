/**
 * Blocking an address (HANDOFF_FIREWALL.md §10.3, boards FW-Block and FW-Block-Self): this address or the whole
 * range its network announces, for how long, where, and a note. Blocking the address this page is connected from
 * asks first, with "Keep it open" as the main button.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallAddressDetail } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Modal,
  Note,
  RadioGroup,
  Segmented,
  TextField,
  useNow,
} from '@nebulahome/ui';

import type { RuleDraft } from '@/firewall/api';
import { shortAddress } from '@/firewall/firewall-text';
import { shortCount } from '@/lib/format-count';
import { absoluteTime } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';

import { useFirewallActions } from './firewall-actions';

/** How long a block lasts, in milliseconds; null for always. */
const DURATION_MS = { '1h': 3_600_000, '1d': 86_400_000, '1w': 604_800_000, always: null } as const;

/**
 * The block dialog.
 *
 * @param props - The address, and what to do once closed.
 * @param props.detail - What the firewall knows of the address.
 * @param props.onClose - Closes the dialog.
 * @returns The dialog.
 */
export function BlockDialog(props: {
  readonly detail: FirewallAddressDetail;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const actions = useFirewallActions();
  const now = useNow(60_000);
  const { detail } = props;
  const [what, setWhat] = useState<'address' | 'range'>('address');
  const [duration, setDuration] = useState<RuleDraft['duration']>('1d');
  const [scope, setScope] = useState<RuleDraft['scope']>('nebula');
  const [note, setNote] = useState('');
  const [isAsking, setAsking] = useState(false);
  const [isSaving, setSaving] = useState(false);

  const target = what === 'range' && detail.range !== null ? detail.range.cidr : detail.remote;
  const span = DURATION_MS[duration];
  const facts = [
    detail.org,
    detail.country === null ? null : regionName(detail.country),
    detail.status.failedSignIns > 0
      ? t('firewall.block.failed', '{{n}} wrong passwords in 10 minutes', {
          n: detail.status.failedSignIns,
        })
      : null,
  ].filter((part): part is string => part !== null);

  /** Makes the block, unless it is the page's own address and that was not confirmed. */
  const block = (): void => {
    if (detail.isYours && !isAsking) {
      setAsking(true);
      return;
    }
    setSaving(true);
    void (async (): Promise<void> => {
      const rule = await actions.block({ kind: 'block', target, scope, duration, note });
      setSaving(false);
      if (rule !== null) props.onClose();
    })();
  };

  return (
    <Modal
      isOpen
      onClose={props.onClose}
      size="large"
      layout="card"
      lead={
        <span className="inline-flex size-11 items-center justify-center rounded-tile bg-danger-soft text-danger">
          <AppIcon id="ban" className="size-5" />
        </span>
      }
      title={t('firewall.block.title', 'Block {{address}}', {
        address: shortAddress(detail.remote),
      })}
      description={facts.join(' · ')}
      footer={
        isAsking ? (
          <>
            <Button variant="ghost" onClick={block} isBusy={isSaving}>
              {t('firewall.block.anyway', 'Block it anyway')}
            </Button>
            <Button onClick={props.onClose}>{t('firewall.block.keep', 'Keep it open')}</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={props.onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button variant="danger" onClick={block} isBusy={isSaving}>
              <AppIcon id="ban" className="size-4" />
              {t('firewall.block.block', 'Block')}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {isAsking ? (
          <Note tone="danger">
            {t(
              'firewall.block.self',
              'This is the address this page is connected from. Blocking it closes this page and every other one from here, and you would need your network or another address to come back.',
            )}
          </Note>
        ) : null}

        <RadioGroup
          label={t('firewall.block.what', 'What to block')}
          look="cards"
          value={what}
          onChange={setWhat}
          options={[
            {
              value: 'address',
              label: t('firewall.block.address', 'This address'),
              note: <span className="font-mono">{detail.remote}</span>,
            },
            ...(detail.range === null
              ? []
              : [
                  {
                    value: 'range' as const,
                    label: t('firewall.block.range', 'Its whole range'),
                    note: (
                      <>
                        <span className="font-mono">{detail.range.cidr}</span>
                        {' · '}
                        {t(
                          'firewall.block.rangeNote',
                          'the network {{org}} announces, {{n}} addresses. Home connections share networks like this one: you could block people you know.',
                          {
                            org: detail.org ?? t('firewall.block.itsOperator', 'its operator'),
                            n: shortCount(detail.range.size),
                          },
                        )}
                      </>
                    ),
                  },
                ]),
          ]}
        />

        <div className="flex flex-col gap-2">
          <span className="text-ui-sm text-foreground-muted">
            {t('firewall.block.howLong', 'For how long')}
          </span>
          <Segmented
            label={t('firewall.block.howLong', 'For how long')}
            value={duration}
            onChange={setDuration}
            options={[
              { value: '1h', label: t('firewall.duration.hour', '1 hour') },
              { value: '1d', label: t('firewall.duration.day', '1 day') },
              { value: '1w', label: t('firewall.duration.week', '1 week') },
              { value: 'always', label: t('firewall.duration.always', 'Always') },
            ]}
            className="self-start"
          />
        </div>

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

        <TextField
          label={t('firewall.block.note', 'Note · optional')}
          placeholder={t('firewall.block.notePlaceholder', 'Why, for when you look at it later')}
          value={note}
          maxLength={200}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />

        <Note tone="accent">
          {span === null
            ? t(
                'firewall.block.summaryAlways',
                '{{target}} can’t reach this server until you unblock it. Its open connections close now. The rule shows in Settings › Network › Firewall.',
                { target },
              )
            : t(
                'firewall.block.summary',
                '{{target}} can’t reach this server until {{when}}. Its open connections close now. The rule shows in Settings › Network › Firewall.',
                { target, when: absoluteTime(new Date(now + span)) },
              )}
        </Note>
      </div>
    </Modal>
  );
}
