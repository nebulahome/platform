/**
 * Which part of the library an edit changed, read from the audit entry every edit already writes.
 *
 * Taken from the action, never from the kind of resource alone: signing in is recorded against a
 * user, and announcing every sign-in and token refresh as accounts changed would have every open
 * browser refresh its own token - and be recorded, and announce it again.
 */
import type { LibraryKind } from '@nebulahome/contracts';

/**
 * The actions, by their `resource.` prefix, whose success changes a part of the library. What is
 * left out has an event of its own (`package.`, `backup.run`), changes nothing a list shows
 * (`entity.command`, `scene.apply`, `automation.trigger`, `area.map.fetch`), or is the person's
 * own business (`auth.`, `token.`).
 */
const PREFIXES: readonly (readonly [prefix: string, kind: LibraryKind])[] = [
  ['area.', 'areas'],
  ['tag.', 'tags'],
  ['entity.', 'entities'],
  ['device.', 'devices'],
  ['scene.', 'scenes'],
  ['alias.', 'aliases'],
  ['automation.', 'automations'],
  ['dashboard.', 'dashboards'],
  ['user.', 'people'],
  ['role.', 'people'],
  ['settings.', 'settings'],
  ['icon.', 'icons'],
  ['backup_location.', 'backups'],
  ['integration.', 'vendors'],
  ['calendar.', 'calendar'],

  // What changes accounts first, so every browser reads its own account and token again.
  ['sso.user_', 'people'],
  ['sso.identity_approve', 'people'],
  ['sso.identity_link', 'people'],
  ['sso.relink', 'people'],
  ['sso.roles_update', 'people'],
  ['sso.', 'sso'],
];

/** Failures that change what a page shows: the provider stopping or the outage cutting people out. */
const ANNOUNCED_FAILURES = new Set(['sso.provider_down', 'sso.unreachable']);

/** Actions under those prefixes that change nothing another page lists. */
const UNCHANGING = new Set([
  'entity.command',
  // `core` says it, whoever applies one.
  'scene.apply',
  'scene.try',
  'automation.trigger',
  'area.map.fetch',
  'user.password_change',

  // Every sign-in would have every open page read again.
  'sso.login',

  // A tested file sits on no calendar until one takes it, which is its own write.
  'calendar.ics_file.upload',
]);

/**
 * The part of the library an action changed.
 *
 * @param action - The audit action, `resource.verb`.
 * @returns The part, or null when it changed none that is announced.
 */
export function libraryKindOf(action: string): LibraryKind | null {
  if (UNCHANGING.has(action)) {
    return null;
  }

  return PREFIXES.find(([prefix]) => action.startsWith(prefix))?.[1] ?? null;
}

/**
 * The part of the library an audited entry changed: successes, and the few failures that change
 * what a page shows.
 *
 * @param entry - The audit entry.
 * @param entry.action - Its action, `resource.verb`.
 * @param entry.result - Whether it succeeded.
 * @returns The part, or null when nothing is announced.
 */
export function libraryKindOfEntry(entry: {
  readonly action: string;
  readonly result: string;
}): LibraryKind | null {
  return entry.result === 'success' || ANNOUNCED_FAILURES.has(entry.action)
    ? libraryKindOf(entry.action)
    : null;
}
