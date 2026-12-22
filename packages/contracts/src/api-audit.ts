/**
 * The audit trail as Settings › People › Audit trail reads it: who did what, and when.
 *
 * `system.audit_log` is only ever added to. An action is one of {@link AUDIT_ACTIONS}, so the
 * interface has a sentence for each and the compiler finds the ones it lacks.
 */
import { z } from 'zod';

import { pageQuerySchema } from './api-http.js';
import { timestampSchema } from './timestamp.js';

/** Everything the audit trail can say happened, as `resource.verb`. */
export const AUDIT_ACTIONS = [
  'alias.create',
  'alias.delete',
  'alias.import',
  'alias.set_value',
  'alias.test',
  'alias.update',
  'area.create',
  'area.delete',
  'area.map.fetch',
  'area.update',
  'auth.login',
  'auth.logout',
  'auth.logout_all',
  'auth.session_end',
  'auth.token_reuse',
  'auth.two_factor',
  'automation.create',
  'automation.delete',
  'automation.test',
  'automation.transfer',
  'automation.trigger',
  'automation.update',
  'backup.archive_delete',
  'backup.archive_download',
  'backup.archive_keep',
  'backup.archive_upload',
  'backup.cancel',
  'backup.key_download',
  'backup.restore',
  'backup.run',
  'backup_location.create',
  'backup_location.delete',
  'backup_location.update',
  'bluetooth.device.add',
  'bluetooth.device.remove',
  'bluetooth.proxy.install',
  'bluetooth.proxy.remove',
  'bluetooth.settings',
  'calendar.create',
  'calendar.delete',
  'calendar.editors',
  'calendar.event.create',
  'calendar.event.delete',
  'calendar.event.update',
  'calendar.feed.create',
  'calendar.feed.delete',
  'calendar.feed.update',
  'calendar.ics.refresh',
  'calendar.ics_file.upload',
  'calendar.model.create',
  'calendar.model.delete',
  'calendar.model.update',
  'calendar.update',
  'compose_project.deploy',
  'compose_project.pull',
  'compose_project.remove',
  'compose_project.start',
  'compose_project.stop',
  'container.install',
  'container.remove',
  'container.restart',
  'container.start',
  'container.stop',
  'container.update',
  'dashboard.create',
  'dashboard.delete',
  'dashboard.import',
  'dashboard.update',
  'device.create',
  'device.delete',
  'device.describe',
  'device.update',
  'entity.command',
  'entity.update',
  'firewall.geoip.update',
  'firewall.off',
  'firewall.on',
  'firewall.rule.create',
  'firewall.rule.delete',
  'firewall.rule.extend',
  'firewall.rule.make_permanent',
  'firewall.rule.update',
  'firewall.settings.update',
  'firewall.trusted.update',
  'icon.create',
  'icon.delete',
  'icon.update',
  'infrared.button.remove',
  'infrared.button.save',
  'infrared.remote.remove',
  'infrared.remote.save',
  'integration.account.sign_in',
  'integration.account.sign_out',
  'integration.configure',
  'integration.install',
  'integration.remove',
  'logs.recording.start',
  'logs.recording.stop',
  'matter.cancel',
  'matter.commission',
  'matter.networks.save',
  'matter.remove',
  'matter.restart',
  'matter.restore',
  'modbus.device.remove',
  'modbus.device.save',
  'modbus.settings',
  'modbus.template.remove',
  'modbus.template.save',
  'modbus.test_write',
  'mqtt.client.add',
  'mqtt.client.remove',
  'mqtt.mapping.remove',
  'mqtt.mapping.save',
  'mqtt.restart',
  'mqtt.restore',
  'mqtt.settings',
  'package.configure',
  'package.install',
  'package.remove',
  'package.restart',
  'package.start',
  'package.stop',
  'package.update',
  'role.create',
  'role.delete',
  'role.update',
  'scene.apply',
  'scene.try',
  'scene.create',
  'scene.delete',
  'scene.update',
  'serial.console.open',
  'serial.port.forget',
  'serial.port.release',
  'serial.port.save',
  'serial.settings',
  'settings.update',
  'setup.complete',
  'sso.access_update',
  'sso.disable',
  'sso.enable',
  'sso.hybrid_update',
  'sso.identity_approve',
  'sso.identity_exclude',
  'sso.identity_include',
  'sso.identity_link',
  'sso.identity_queue',
  'sso.login',
  'sso.login_failure',
  'sso.provider_down',
  'sso.provider_up',
  'sso.provider_update',
  'sso.relink',
  'sso.roles_update',
  'sso.sync',
  'sso.unreachable',
  'sso.update',
  'sso.user_create',
  'sso.user_deactivate',
  'sso.user_reactivate',
  'sso.user_reverify',
  'system.dismiss_update',
  'system.restart',
  'system.shutdown',
  'system.update',
  'tag.create',
  'tag.delete',
  'tag.update',
  'thread.dataset.reveal',
  'thread.join',
  'thread.network_key.reveal',
  'thread.remove',
  'thread.restart',
  'thread.settings',
  'thread.setup',
  'token.create',
  'token.revoke',
  'user.avatar_remove',
  'user.avatar_set',
  'user.create',
  'user.deactivate',
  'user.delete',
  'user.merge',
  'user.password_change',
  'user.reactivate',
  'user.reset_password',
  'user.reset_two_factor',
  'user.two_factor_disabled',
  'user.two_factor_enabled',
  'user.unlink',
  'user.update',
] as const;

/** One of {@link AUDIT_ACTIONS}. */
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** What the audit trail can be narrowed to. */
export const AUDIT_VIEWS = ['all', 'changes', 'signins', 'refused'] as const;

/** One of {@link AUDIT_VIEWS}. */
export type AuditView = (typeof AUDIT_VIEWS)[number];

/** How far back the audit trail is read; `today` is the house's day. */
export const AUDIT_PERIODS = ['today', '7d', '30d', 'all'] as const;

/** One of {@link AUDIT_PERIODS}. */
export type AuditPeriod = (typeof AUDIT_PERIODS)[number];

/** Nebula itself, among the actors an entry can be narrowed to. */
export const AUDIT_ACTOR_SYSTEM = 'system';

/** Somebody who never proved who they were. */
export const AUDIT_ACTOR_UNKNOWN = 'unknown';

/** Whose entries: a person's id, {@link AUDIT_ACTOR_SYSTEM} or {@link AUDIT_ACTOR_UNKNOWN}. */
const auditActorKeySchema = z.union([
  z.uuid(),
  z.literal(AUDIT_ACTOR_SYSTEM),
  z.literal(AUDIT_ACTOR_UNKNOWN),
]);

/** What the audit trail is narrowed to, without the page: the download's query. */
export const auditFilterSchema = z.object({
  view: z.enum(AUDIT_VIEWS).default('all'),
  period: z.enum(AUDIT_PERIODS).default('30d'),

  /** Whose, comma-separated. Absent means anyone's. */
  actors: z
    .string()
    .max(2_000)
    .transform((value) => value.split(',').filter((key) => key !== ''))
    .pipe(z.array(auditActorKeySchema).max(50))
    .optional(),

  /** The id of one piece of work, as the log has it. */
  trace: z.string().max(200).optional(),

  /** Words to find in who, what and the details. */
  q: z.string().trim().max(200).optional(),
});

/** What the audit trail is narrowed to. */
export type AuditFilter = z.output<typeof auditFilterSchema>;

/** `GET /audit`. */
export const auditQuerySchema = pageQuerySchema.extend(auditFilterSchema.shape);

/** `GET /audit`. */
export type AuditQuery = z.output<typeof auditQuerySchema>;

/** One thing that changed, before and after, already in words; null where it was not kept. */
export const auditChangeSchema = z.object({
  field: z.string().max(200),
  from: z.string().max(500).nullable(),
  to: z.string().max(500).nullable(),
});

/** One thing that changed. */
export type AuditChange = z.output<typeof auditChangeSchema>;

/** Who did it. */
export const auditActorSchema = z.object({
  /** `token` for something that acted with a person's access token. */
  type: z.enum(['user', 'token', 'system']),

  /** Their id; null for the system and for somebody who never signed in. */
  userId: z.uuid().nullable(),

  /** Their name now, or the username written down then when the account is gone. */
  name: z.string().max(200),
  avatarUrl: z.string().nullable(),
});

/** One entry of the audit trail. */
export const auditEntryViewSchema = z.object({
  id: z.uuid(),
  time: timestampSchema,
  actor: auditActorSchema,

  /** One of {@link AUDIT_ACTIONS}, or a name an older version wrote. */
  action: z.string().max(200),
  result: z.enum(['success', 'failure', 'denied']),
  resource: z.object({
    type: z.string().max(100).nullable(),
    id: z.string().max(500).nullable(),

    /** Its name now, or the one written down then; null when neither is known. */
    name: z.string().max(500).nullable(),

    /** Whether it is still there to be opened. */
    exists: z.boolean(),
  }),
  changes: z.array(auditChangeSchema).max(100),

  /** The rest that was written down, without anything secret. */
  details: z.record(z.string(), z.unknown()),
  ipAddress: z.string().nullable(),

  /** Whether the address is on the house's own network. */
  isLocal: z.boolean(),
  userAgent: z.string().nullable(),
  traceId: z.string().nullable(),
});

/** One entry of the audit trail. */
export type AuditEntryView = z.output<typeof auditEntryViewSchema>;

/** Somebody the audit trail can be narrowed to. */
export const auditActorOptionSchema = z.object({
  key: auditActorKeySchema,
  name: z.string().max(200),
  avatarUrl: z.string().nullable(),
});

/** Somebody the audit trail can be narrowed to. */
export type AuditActorOption = z.output<typeof auditActorOptionSchema>;
