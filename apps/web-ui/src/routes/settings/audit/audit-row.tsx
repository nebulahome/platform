/**
 * One entry of the audit trail: who did what, and everything written down about it when opened.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { AuditEntryView } from '@nebulahome/contracts';
import { AppIcon, buttonFace, IconWell, ListRow } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Avatar } from '@/components/avatar';
import { Fact } from '@/components/fact';
import { absoluteTime, clockText } from '@/lib/format-time';
import {
  auditLine,
  auditSentence,
  changeLabel,
  thingPath,
  whereFrom,
  whoOf,
} from '@/routes/settings/audit/audit-text';

/** How far back the Logs page surely looks, in milliseconds: its 14 days count today. */
const LOG_REACH_MS = 13 * 24 * 60 * 60 * 1000;

/**
 * Whether the log may still have lines of a moment.
 *
 * @param time - The moment.
 * @returns False when it is older than the page looks.
 */
function isLogKept(time: Date): boolean {
  return Date.now() - time.getTime() < LOG_REACH_MS;
}

/** What a row needs. */
export type AuditRowProps = {
  readonly entry: AuditEntryView;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
};

/**
 * Who acted: a person's picture, or a glyph for Nebula, a token and somebody nobody knows.
 *
 * @param props - The entry.
 * @param props.entry - The entry.
 * @returns The mark.
 */
function Actor(props: { readonly entry: AuditEntryView }) {
  const { actor } = props.entry;

  if (actor.type === 'user' && actor.userId !== null) {
    return (
      <Avatar
        displayName={actor.name}
        avatarUrl={actor.avatarUrl}
        toneSeed={actor.userId}
        isDecorative
      />
    );
  }

  return (
    <IconWell size={32} shape="round">
      <AppIcon
        id={actor.type === 'system' ? 'house' : actor.type === 'token' ? 'key-round' : 'user-x'}
        size={15}
      />
    </IconWell>
  );
}

/**
 * Renders the row.
 *
 * @param props - See {@link AuditRowProps}.
 * @returns The row.
 */
export function AuditRow(props: AuditRowProps) {
  const { t } = useTranslation();
  const { entry, isOpen, onToggle } = props;
  const from = whereFrom(entry);
  const line = auditLine(entry);
  const path = thingPath(entry);
  const canReadLog = useSession((state) => state.can('logs:read'));

  return (
    <ListRow
      lead={<Actor entry={entry} />}
      title={<span className="font-normal text-foreground-muted">{auditSentence(entry)}</span>}
      subtitle={
        entry.result === 'success' ? (
          (line ?? undefined)
        ) : (
          <>
            <span className="text-danger">
              {entry.result === 'denied'
                ? t('audit.refused', 'Refused')
                : t('audit.failed', 'Failed')}
            </span>
            {line === null ? '' : ` · ${line}`}
          </>
        )
      }
      trailing={
        <time
          dateTime={entry.time.toISOString()}
          title={absoluteTime(entry.time)}
          className="text-ui-sm text-foreground-subtle tabular"
        >
          {clockText(entry.time)}
        </time>
      }
      isOpen={isOpen}
      onToggle={onToggle}
    >
      <div className="flex flex-col gap-3 pb-4">
        <dl className="overflow-hidden rounded-field border border-border">
          <Fact term={t('audit.who', 'Who')}>
            {entry.actor.type === 'token'
              ? t('audit.withToken', '{{name}}, with an access token', { name: whoOf(entry) })
              : whoOf(entry)}
          </Fact>
          {from === null ? null : <Fact term={t('audit.from', 'From')}>{from}</Fact>}
          {entry.changes.map((change) => (
            <Fact key={change.field} term={changeLabel(change)}>
              {change.from === null && change.to === null ? (
                t('audit.changed', 'Changed')
              ) : (
                <>
                  {change.from ?? '—'} <span className="text-foreground-subtle">→</span>{' '}
                  {change.to ?? '—'}
                </>
              )}
            </Fact>
          ))}
          <Fact term={t('audit.recordedAs', 'Recorded as')}>
            <span translate="no" className="font-mono text-caption">
              {entry.action}
            </span>
          </Fact>
        </dl>
        <div className="flex flex-wrap gap-2 empty:hidden">
          {path === null ? null : (
            <Link to={path} className={buttonFace({ variant: 'ghost', size: 'compact' })}>
              <AppIcon id="arrow-up-right" size={14} />
              {t('audit.open', 'Open {{name}}', { name: entry.resource.name ?? entry.resource.id })}
            </Link>
          )}
          {canReadLog && entry.traceId !== null && isLogKept(entry.time) ? (
            <Link
              to={`/settings/system/logs?view=lines&period=14d&trace=${encodeURIComponent(entry.traceId)}`}
              className={buttonFace({ variant: 'ghost', size: 'compact' })}
            >
              {t('logs.see', 'See the log')}
            </Link>
          ) : null}
        </div>
      </div>
    </ListRow>
  );
}
