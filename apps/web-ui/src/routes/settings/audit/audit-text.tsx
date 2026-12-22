/**
 * An entry of the audit trail in words: the sentence, the line under it, and where its thing opens.
 */
import type { ReactNode } from 'react';

import type { AuditChange, AuditEntryView } from '@nebulahome/contracts';

import { i18n } from '@/i18n/instance';
import { text, translate, type Message } from '@/i18n/messages';
import { entityPath } from '@/routes/library/entity/entity-path';
import {
  AUDIT_SENTENCES,
  AUDIT_SPECIAL_SENTENCES,
  AUDIT_TRIED_SENTENCES,
  type SaidAction,
} from '@/routes/settings/audit/audit-sentences';
import { SETTINGS_INDEX } from '@/routes/settings/settings-index';
import { describeActivity } from '@/routes/settings/sso/sso-activity-text';
import { describeUserAgent } from '@/settings/user-agent';

/** Stands for who did it while the sentence is said: a character no name has. */
const WHO_MARK = '\uE000';

/** Stands for what it was done to. */
const THING_MARK = '\uE001';

/** Where a sentence is cut, keeping the marks. */
const MARKS = /([\uE000\uE001])/u;

/** An id nobody can read. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

/**
 * Whether an action has a sentence here.
 *
 * @param action - The action.
 * @returns True when it does.
 */
function isSaid(action: string): action is SaidAction {
  return Object.hasOwn(AUDIT_SENTENCES, action);
}

/**
 * The sentence for an entry: the one that knows the most about it.
 *
 * @param entry - The entry.
 * @returns The sentence; null for an action this page does not know.
 */
function sentenceOf(entry: AuditEntryView): Message | null {
  const { action, details, resource, actor } = entry;

  if (!isSaid(action)) {
    return null;
  }

  if (entry.result !== 'success') {
    return AUDIT_TRIED_SENTENCES[action] ?? AUDIT_SENTENCES[action];
  }

  if (action === 'entity.command' && details['capability'] === 'lock') {
    // Opening the latch lets in as unlocking does.
    return details['command'] === 'lock'
      ? AUDIT_SPECIAL_SENTENCES.entityLock
      : AUDIT_SPECIAL_SENTENCES.entityUnlock;
  }

  if (action === 'user.update' && entry.changes.some((change) => change.field === 'role')) {
    return AUDIT_SPECIAL_SENTENCES.userRole;
  }

  if (action === 'auth.logout_all' && resource.type === 'user' && resource.id !== actor.userId) {
    return AUDIT_SPECIAL_SENTENCES.logoutAllOf;
  }

  if (
    action === 'integration.install' &&
    (details['action'] === 'updated' || details['isAutomatic'] === true)
  ) {
    return AUDIT_SPECIAL_SENTENCES.integrationUpdate;
  }

  return AUDIT_SENTENCES[action];
}

/**
 * Who did it, as a sentence starts.
 *
 * @param entry - The entry.
 * @returns Their name; "Nebula" for what it did on its own.
 */
export function whoOf(entry: AuditEntryView): string {
  return entry.actor.type === 'system' ? 'Nebula' : entry.actor.name;
}

/**
 * What it was done to.
 *
 * @param entry - The entry.
 * @returns Its name, or its id when that says something.
 */
function thingOf(entry: AuditEntryView): string {
  const { id, name } = entry.resource;

  return (
    name ??
    (id === null || UUID.test(id) ? translate('audit.unnamed', 'something that is gone') : id)
  );
}

/**
 * Says what happened.
 *
 * @param entry - The entry.
 * @returns The sentence, with who and what standing out.
 */
export function auditSentence(entry: AuditEntryView): ReactNode {
  if (entry.action.startsWith('sso.')) {
    return describeActivity(
      {
        id: entry.id,
        occurredAt: entry.time,
        action: entry.action,
        category: 'system',
        severity: entry.result === 'success' ? 'info' : 'error',
        summary: entry.action,
        actorUsername: whoOf(entry),
        targetUsername: entry.resource.name,
        details: entry.details,
      },
      translate('settings.sso.activity.theProvider', 'The provider'),
      i18n.t,
    ).text;
  }

  const sentence = sentenceOf(entry);
  const strong = 'font-medium text-foreground';

  if (sentence === null) {
    return (
      <>
        <b className={strong}>{whoOf(entry)}</b> · <span translate="no">{entry.action}</span>
      </>
    );
  }

  // The names are put in as elements, so the sentence is said around two marks and cut at them.
  return text(sentence, { who: WHO_MARK, thing: THING_MARK })
    .split(MARKS)
    .map((part, index) =>
      part === WHO_MARK || part === THING_MARK ? (
        // eslint-disable-next-line react/no-array-index-key -- parts of one sentence never move
        <b key={index} className={strong}>
          {part === WHO_MARK ? whoOf(entry) : thingOf(entry)}
        </b>
      ) : (
        part
      ),
    );
}

/**
 * What a changed part is called.
 *
 * @param change - The change.
 * @returns A setting's name as its page gives it, the few parts everything has, or the part's own
 * name.
 */
export function changeLabel(change: AuditChange): string {
  switch (change.field) {
    case 'name': {
      return translate('audit.field.name', 'Name');
    }
    case 'role': {
      return translate('audit.field.role', 'Role');
    }
    case 'version': {
      return translate('audit.field.version', 'Version');
    }
    default: {
      const setting = SETTINGS_INDEX.find((entry) => entry.id === change.field);

      return setting === undefined ? change.field : text(setting.title);
    }
  }
}

/**
 * Says where it was done from.
 *
 * @param entry - The entry.
 * @returns "Chrome on Windows, at home (192.168.1.24)"; null when nothing was written down.
 */
export function whereFrom(entry: AuditEntryView): string | null {
  const place =
    entry.ipAddress === null
      ? null
      : entry.isLocal
        ? translate('audit.atHome', 'at home ({{address}})', { address: entry.ipAddress })
        : translate('audit.fromInternet', 'from the internet ({{address}})', {
            address: entry.ipAddress,
          });
  const device = entry.userAgent === null ? null : describeUserAgent(entry.userAgent);

  return device === null && place === null
    ? null
    : [device, place].filter((part) => part !== null).join(', ');
}

/**
 * Why it did not go through, when that was written down.
 *
 * @param entry - The entry.
 * @returns The reason, as the server wrote it.
 */
function reasonOf(entry: AuditEntryView): string | null {
  for (const key of ['error', 'message', 'reason']) {
    const value = entry.details[key];

    if (typeof value === 'string' && value !== '') {
      return value;
    }
  }

  return null;
}

/** The parts whose change speaks for itself under the sentence. */
const SAID_FIELDS: ReadonlySet<string> = new Set(['name', 'role', 'version']);

/**
 * The line under the sentence: what changed, or why it did not go through, or where from.
 *
 * @param entry - The entry.
 * @returns The line.
 */
export function auditLine(entry: AuditEntryView): string | null {
  if (entry.result !== 'success') {
    return reasonOf(entry) ?? whereFrom(entry);
  }

  const [only] = entry.changes;

  if (only === undefined) {
    return whereFrom(entry);
  }

  const said =
    entry.changes.length > 1
      ? translate('audit.changes', {
          count: entry.changes.length,
          defaultValue_one: '{{count}} change',
          defaultValue_other: '{{count}} changes',
        })
      : only.to === null && only.from === null
        ? changeLabel(only)
        : // The sentence says a new role or version; a setting has to be named.
          `${SAID_FIELDS.has(only.field) ? '' : `${changeLabel(only)}: `}${only.from ?? '—'} → ${only.to ?? '—'}`;

  return entry.details['isAutomatic'] === true
    ? translate('audit.byItself', '{{change}}, on its own', { change: said })
    : said;
}

/**
 * Where what an entry is about opens.
 *
 * @param entry - The entry.
 * @returns Its path; null when it is gone or has no page of its own.
 */
export function thingPath(entry: AuditEntryView): string | null {
  const { type, id, exists } = entry.resource;

  if (id === null || (entry.result === 'success' && /\.(?:remove|delete)$/u.test(entry.action))) {
    return null;
  }

  switch (type) {
    case 'container': {
      return `/containers/${encodeURIComponent(id)}`;
    }
    case 'integration': {
      return `/integrations/${encodeURIComponent(id)}`;
    }
    case 'settings': {
      return null;
    }
    default: {
      break;
    }
  }

  if (!exists) {
    return null;
  }

  switch (type) {
    case 'user': {
      return `/settings/people/users/${id}`;
    }
    case 'device': {
      return `/devices/${id}`;
    }
    case 'entity': {
      return entityPath(id);
    }
    case 'automation': {
      return `/automations/${id}`;
    }
    case 'package': {
      return `/packages/${encodeURIComponent(id)}`;
    }
    default: {
      return null;
    }
  }
}
