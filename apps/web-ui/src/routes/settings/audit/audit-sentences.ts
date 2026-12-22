/**
 * What each action of the audit trail says: who did it, and what it was done to.
 *
 * One sentence for each action rather than a verb and a noun put together: Italian orders the
 * words its own way. The compiler asks for one for every action there is; what single sign-on does
 * is said by its own page (`sso-activity-text.ts`), which has more to say about it.
 */
import type { AuditAction } from '@nebulahome/contracts';

import { defineMessage, type Message } from '@/i18n/messages';

/** The actions said here: all but those of single sign-on. */
export type SaidAction = Exclude<AuditAction, `sso.${string}`>;

/** What an action that went through says. */
export const AUDIT_SENTENCES: Readonly<Record<SaidAction, Message>> = {
  'alias.create': defineMessage('audit.actions.aliasCreate', '{{who}} created the alias {{thing}}'),
  'alias.delete': defineMessage('audit.actions.aliasDelete', '{{who}} deleted the alias {{thing}}'),
  'alias.import': defineMessage(
    'audit.actions.aliasImport',
    '{{who}} imported the alias {{thing}}',
  ),
  'alias.set_value': defineMessage(
    'audit.actions.aliasSetValue',
    '{{who}} set a value of the alias {{thing}}',
  ),
  'alias.test': defineMessage('audit.actions.aliasTest', '{{who}} tried a step of an alias'),
  'alias.update': defineMessage('audit.actions.aliasUpdate', '{{who}} changed the alias {{thing}}'),
  'area.create': defineMessage('audit.actions.areaCreate', '{{who}} added the area {{thing}}'),
  'area.delete': defineMessage('audit.actions.areaDelete', '{{who}} removed the area {{thing}}'),
  'area.map.fetch': defineMessage(
    'audit.actions.areaMapFetch',
    '{{who}} downloaded the map around {{thing}}',
  ),
  'area.update': defineMessage('audit.actions.areaUpdate', '{{who}} changed the area {{thing}}'),
  'auth.login': defineMessage('audit.actions.authLogin', '{{who}} signed in'),
  'auth.logout': defineMessage('audit.actions.authLogout', '{{who}} signed out'),
  'auth.logout_all': defineMessage('audit.actions.authLogoutAll', '{{who}} signed out everywhere'),
  'auth.session_end': defineMessage(
    'audit.actions.authSessionEnd',
    '{{who}} ended another of their sessions',
  ),
  'auth.token_reuse': defineMessage(
    'audit.actions.authTokenReuse',
    'A sign-in of {{who}} was used twice, and closed',
  ),
  'auth.two_factor': defineMessage(
    'audit.actions.authTwoFactor',
    '{{who}} confirmed the sign-in with a code',
  ),
  'automation.create': defineMessage(
    'audit.actions.automationCreate',
    '{{who}} created the automation {{thing}}',
  ),
  'automation.delete': defineMessage(
    'audit.actions.automationDelete',
    '{{who}} deleted the automation {{thing}}',
  ),
  'automation.test': defineMessage(
    'audit.actions.automationTest',
    '{{who}} tried a part of the automation {{thing}}',
  ),
  'automation.transfer': defineMessage(
    'audit.actions.automationTransfer',
    '{{who}} handed over the automations of {{thing}}',
  ),
  'automation.trigger': defineMessage(
    'audit.actions.automationTrigger',
    '{{who}} ran the automation {{thing}}',
  ),
  'automation.update': defineMessage(
    'audit.actions.automationUpdate',
    '{{who}} changed the automation {{thing}}',
  ),
  'backup.archive_delete': defineMessage(
    'audit.actions.backupArchiveDelete',
    '{{who}} deleted a backup',
  ),
  'backup.archive_download': defineMessage(
    'audit.actions.backupArchiveDownload',
    '{{who}} downloaded a backup',
  ),
  'backup.archive_keep': defineMessage(
    'audit.actions.backupArchiveKeep',
    '{{who}} changed whether a backup is kept',
  ),
  'backup.archive_upload': defineMessage(
    'audit.actions.backupArchiveUpload',
    '{{who}} uploaded a backup',
  ),
  'backup.cancel': defineMessage('audit.actions.backupCancel', '{{who}} stopped a backup'),
  'backup.key_download': defineMessage(
    'audit.actions.backupKeyDownload',
    '{{who}} downloaded the backup key',
  ),
  'backup.restore': defineMessage('audit.actions.backupRestore', '{{who}} restored a backup'),
  'backup.run': defineMessage('audit.actions.backupRun', '{{who}} took a backup'),
  'backup_location.create': defineMessage(
    'audit.actions.backupLocationCreate',
    '{{who}} added the backup location {{thing}}',
  ),
  'backup_location.delete': defineMessage(
    'audit.actions.backupLocationDelete',
    '{{who}} removed the backup location {{thing}}',
  ),
  'backup_location.update': defineMessage(
    'audit.actions.backupLocationUpdate',
    '{{who}} changed the backup location {{thing}}',
  ),
  'bluetooth.device.add': defineMessage(
    'audit.actions.bluetoothDeviceAdd',
    '{{who}} added the Bluetooth device {{thing}}',
  ),
  'bluetooth.device.remove': defineMessage(
    'audit.actions.bluetoothDeviceRemove',
    '{{who}} removed the Bluetooth device {{thing}}',
  ),
  'bluetooth.proxy.install': defineMessage(
    'audit.actions.bluetoothProxyInstall',
    '{{who}} made {{thing}} a Bluetooth proxy',
  ),
  'bluetooth.proxy.remove': defineMessage(
    'audit.actions.bluetoothProxyRemove',
    '{{who}} stopped using {{thing}} as a Bluetooth proxy',
  ),
  'bluetooth.settings': defineMessage(
    'audit.actions.bluetoothSettings',
    '{{who}} changed the Bluetooth settings',
  ),
  'calendar.create': defineMessage(
    'audit.actions.calendarCreate',
    '{{who}} created the calendar {{thing}}',
  ),
  'calendar.delete': defineMessage(
    'audit.actions.calendarDelete',
    '{{who}} deleted the calendar {{thing}}',
  ),
  'calendar.editors': defineMessage(
    'audit.actions.calendarEditors',
    '{{who}} changed who can edit the calendar {{thing}}',
  ),
  'calendar.event.create': defineMessage(
    'audit.actions.calendarEventCreate',
    '{{who}} added the event {{thing}}',
  ),
  'calendar.event.delete': defineMessage(
    'audit.actions.calendarEventDelete',
    '{{who}} deleted the event {{thing}}',
  ),
  'calendar.event.update': defineMessage(
    'audit.actions.calendarEventUpdate',
    '{{who}} changed the event {{thing}}',
  ),
  'calendar.feed.create': defineMessage(
    'audit.actions.calendarFeedCreate',
    '{{who}} created the calendar link {{thing}}',
  ),
  'calendar.feed.delete': defineMessage(
    'audit.actions.calendarFeedDelete',
    '{{who}} removed the calendar link {{thing}}',
  ),
  'calendar.feed.update': defineMessage(
    'audit.actions.calendarFeedUpdate',
    '{{who}} changed the calendar link {{thing}}',
  ),
  'calendar.ics.refresh': defineMessage(
    'audit.actions.calendarIcsRefresh',
    '{{who}} read the calendar {{thing}} again',
  ),
  'calendar.ics_file.upload': defineMessage(
    'audit.actions.calendarIcsFileUpload',
    '{{who}} uploaded a calendar file',
  ),
  'calendar.model.create': defineMessage(
    'audit.actions.calendarModelCreate',
    '{{who}} created the event template {{thing}}',
  ),
  'calendar.model.delete': defineMessage(
    'audit.actions.calendarModelDelete',
    '{{who}} deleted the event template {{thing}}',
  ),
  'calendar.model.update': defineMessage(
    'audit.actions.calendarModelUpdate',
    '{{who}} changed the event template {{thing}}',
  ),
  'calendar.update': defineMessage(
    'audit.actions.calendarUpdate',
    '{{who}} changed the calendar {{thing}}',
  ),
  'compose_project.deploy': defineMessage(
    'audit.actions.composeProjectDeploy',
    '{{who}} brought up the project {{thing}}',
  ),
  'compose_project.pull': defineMessage(
    'audit.actions.composeProjectPull',
    '{{who}} updated the images of the project {{thing}}',
  ),
  'compose_project.remove': defineMessage(
    'audit.actions.composeProjectRemove',
    '{{who}} removed the project {{thing}}',
  ),
  'compose_project.start': defineMessage(
    'audit.actions.composeProjectStart',
    '{{who}} started the project {{thing}}',
  ),
  'compose_project.stop': defineMessage(
    'audit.actions.composeProjectStop',
    '{{who}} stopped the project {{thing}}',
  ),
  'container.install': defineMessage(
    'audit.actions.containerInstall',
    '{{who}} installed the container {{thing}}',
  ),
  'container.remove': defineMessage(
    'audit.actions.containerRemove',
    '{{who}} removed the container {{thing}}',
  ),
  'container.restart': defineMessage(
    'audit.actions.containerRestart',
    '{{who}} restarted the container {{thing}}',
  ),
  'container.start': defineMessage(
    'audit.actions.containerStart',
    '{{who}} started the container {{thing}}',
  ),
  'container.stop': defineMessage(
    'audit.actions.containerStop',
    '{{who}} stopped the container {{thing}}',
  ),
  'container.update': defineMessage(
    'audit.actions.containerUpdate',
    '{{who}} updated the container {{thing}}',
  ),
  'dashboard.create': defineMessage(
    'audit.actions.dashboardCreate',
    '{{who}} created the dashboard {{thing}}',
  ),
  'dashboard.delete': defineMessage(
    'audit.actions.dashboardDelete',
    '{{who}} deleted the dashboard {{thing}}',
  ),
  'dashboard.import': defineMessage(
    'audit.actions.dashboardImport',
    '{{who}} imported the dashboard {{thing}}',
  ),
  'dashboard.update': defineMessage(
    'audit.actions.dashboardUpdate',
    '{{who}} changed the dashboard {{thing}}',
  ),
  'device.create': defineMessage(
    'audit.actions.deviceCreate',
    '{{who}} added the device {{thing}}',
  ),
  'device.delete': defineMessage(
    'audit.actions.deviceDelete',
    '{{who}} removed the device {{thing}}',
  ),
  'device.describe': defineMessage(
    'audit.actions.deviceDescribe',
    '{{thing}} was set up differently, and its entities changed',
  ),
  'device.update': defineMessage(
    'audit.actions.deviceUpdate',
    '{{who}} changed the device {{thing}}',
  ),
  'entity.command': defineMessage('audit.actions.entityCommand', '{{who}} controlled {{thing}}'),
  'entity.update': defineMessage(
    'audit.actions.entityUpdate',
    '{{who}} changed the entity {{thing}}',
  ),
  'firewall.geoip.update': defineMessage(
    'audit.actions.firewallGeoipUpdate',
    '{{who}} updated the firewall’s location data',
  ),
  'firewall.off': defineMessage('audit.actions.firewallOff', '{{who}} turned off the firewall'),
  'firewall.on': defineMessage('audit.actions.firewallOn', '{{who}} turned on the firewall'),
  'firewall.rule.create': defineMessage(
    'audit.actions.firewallRuleCreate',
    '{{who}} added a firewall rule for {{thing}}',
  ),
  'firewall.rule.delete': defineMessage(
    'audit.actions.firewallRuleDelete',
    '{{who}} removed the firewall rule for {{thing}}',
  ),
  'firewall.rule.extend': defineMessage(
    'audit.actions.firewallRuleExtend',
    '{{who}} extended the firewall rule for {{thing}}',
  ),
  'firewall.rule.make_permanent': defineMessage(
    'audit.actions.firewallRuleMakePermanent',
    '{{who}} made the firewall rule for {{thing}} permanent',
  ),
  'firewall.rule.update': defineMessage(
    'audit.actions.firewallRuleUpdate',
    '{{who}} changed the firewall rule for {{thing}}',
  ),
  'firewall.settings.update': defineMessage(
    'audit.actions.firewallSettingsUpdate',
    '{{who}} changed the firewall settings',
  ),
  'firewall.trusted.update': defineMessage(
    'audit.actions.firewallTrustedUpdate',
    '{{who}} changed whom the firewall trusts',
  ),
  'icon.create': defineMessage('audit.actions.iconCreate', '{{who}} added the icon {{thing}}'),
  'icon.delete': defineMessage('audit.actions.iconDelete', '{{who}} removed the icon {{thing}}'),
  'icon.update': defineMessage('audit.actions.iconUpdate', '{{who}} changed the icon {{thing}}'),
  'infrared.button.remove': defineMessage(
    'audit.actions.infraredButtonRemove',
    '{{who}} removed the remote button {{thing}}',
  ),
  'infrared.button.save': defineMessage(
    'audit.actions.infraredButtonSave',
    '{{who}} saved the remote button {{thing}}',
  ),
  'infrared.remote.remove': defineMessage(
    'audit.actions.infraredRemoteRemove',
    '{{who}} removed the remote {{thing}}',
  ),
  'infrared.remote.save': defineMessage(
    'audit.actions.infraredRemoteSave',
    '{{who}} saved the remote {{thing}}',
  ),
  'integration.account.sign_in': defineMessage(
    'audit.actions.integrationAccountSignIn',
    '{{who}} signed in to the account of {{thing}}',
  ),
  'integration.account.sign_out': defineMessage(
    'audit.actions.integrationAccountSignOut',
    '{{who}} signed out of the account of {{thing}}',
  ),
  'integration.configure': defineMessage(
    'audit.actions.integrationConfigure',
    '{{who}} changed the settings of the integration {{thing}}',
  ),
  'integration.install': defineMessage(
    'audit.actions.integrationInstall',
    '{{who}} installed the integration {{thing}}',
  ),
  'integration.remove': defineMessage(
    'audit.actions.integrationRemove',
    '{{who}} removed the integration {{thing}}',
  ),
  'logs.recording.start': defineMessage(
    'audit.actions.logsRecordingStart',
    '{{who}} started recording every step of {{thing}}',
  ),
  'logs.recording.stop': defineMessage(
    'audit.actions.logsRecordingStop',
    '{{who}} stopped recording every step of {{thing}}',
  ),
  'matter.cancel': defineMessage(
    'audit.actions.matterCancel',
    '{{who}} stopped adding a Matter device',
  ),
  'matter.commission': defineMessage(
    'audit.actions.matterCommission',
    '{{who}} added a Matter device',
  ),
  'matter.networks.save': defineMessage(
    'audit.actions.matterNetworksSave',
    '{{who}} changed the networks given to Matter devices',
  ),
  'matter.remove': defineMessage('audit.actions.matterRemove', '{{who}} removed a Matter device'),
  'matter.restart': defineMessage('audit.actions.matterRestart', '{{who}} restarted Matter'),
  'matter.restore': defineMessage(
    'audit.actions.matterRestore',
    '{{who}} added back a Matter device',
  ),
  'modbus.device.remove': defineMessage(
    'audit.actions.modbusDeviceRemove',
    '{{who}} removed the Modbus device {{thing}}',
  ),
  'modbus.device.save': defineMessage(
    'audit.actions.modbusDeviceSave',
    '{{who}} saved the Modbus device {{thing}}',
  ),
  'modbus.settings': defineMessage(
    'audit.actions.modbusSettings',
    '{{who}} changed the Modbus settings',
  ),
  'modbus.template.remove': defineMessage(
    'audit.actions.modbusTemplateRemove',
    '{{who}} removed the Modbus template {{thing}}',
  ),
  'modbus.template.save': defineMessage(
    'audit.actions.modbusTemplateSave',
    '{{who}} saved the Modbus template {{thing}}',
  ),
  'modbus.test_write': defineMessage(
    'audit.actions.modbusTestWrite',
    '{{who}} wrote a test value to {{thing}}',
  ),
  'mqtt.client.add': defineMessage(
    'audit.actions.mqttClientAdd',
    '{{who}} added the MQTT user {{thing}}',
  ),
  'mqtt.client.remove': defineMessage(
    'audit.actions.mqttClientRemove',
    '{{who}} removed the MQTT user {{thing}}',
  ),
  'mqtt.mapping.remove': defineMessage(
    'audit.actions.mqttMappingRemove',
    '{{who}} removed an MQTT mapping',
  ),
  'mqtt.mapping.save': defineMessage(
    'audit.actions.mqttMappingSave',
    '{{who}} saved an MQTT mapping',
  ),
  'mqtt.restart': defineMessage('audit.actions.mqttRestart', '{{who}} restarted the MQTT broker'),
  'mqtt.restore': defineMessage('audit.actions.mqttRestore', '{{who}} added back an MQTT device'),
  'mqtt.settings': defineMessage('audit.actions.mqttSettings', '{{who}} changed the MQTT settings'),
  'package.configure': defineMessage(
    'audit.actions.packageConfigure',
    '{{who}} changed the settings of the package {{thing}}',
  ),
  'package.install': defineMessage(
    'audit.actions.packageInstall',
    '{{who}} installed the package {{thing}}',
  ),
  'package.remove': defineMessage(
    'audit.actions.packageRemove',
    '{{who}} removed the package {{thing}}',
  ),
  'package.restart': defineMessage(
    'audit.actions.packageRestart',
    '{{who}} restarted the package {{thing}}',
  ),
  'package.start': defineMessage(
    'audit.actions.packageStart',
    '{{who}} started the package {{thing}}',
  ),
  'package.stop': defineMessage(
    'audit.actions.packageStop',
    '{{who}} stopped the package {{thing}}',
  ),
  'package.update': defineMessage(
    'audit.actions.packageUpdate',
    '{{who}} updated the package {{thing}}',
  ),
  'role.create': defineMessage('audit.actions.roleCreate', '{{who}} created the role {{thing}}'),
  'role.delete': defineMessage('audit.actions.roleDelete', '{{who}} deleted the role {{thing}}'),
  'role.update': defineMessage('audit.actions.roleUpdate', '{{who}} changed the role {{thing}}'),
  'scene.apply': defineMessage('audit.actions.sceneApply', '{{who}} started the scene {{thing}}'),
  'scene.try': defineMessage('audit.actions.sceneTry', '{{who}} tried part of a scene'),
  'scene.create': defineMessage('audit.actions.sceneCreate', '{{who}} created the scene {{thing}}'),
  'scene.delete': defineMessage('audit.actions.sceneDelete', '{{who}} deleted the scene {{thing}}'),
  'scene.update': defineMessage('audit.actions.sceneUpdate', '{{who}} changed the scene {{thing}}'),
  'serial.console.open': defineMessage(
    'audit.actions.serialConsoleOpen',
    '{{who}} opened the console of the serial port {{thing}}',
  ),
  'serial.port.forget': defineMessage(
    'audit.actions.serialPortForget',
    '{{who}} forgot the serial port {{thing}}',
  ),
  'serial.port.release': defineMessage(
    'audit.actions.serialPortRelease',
    '{{who}} released the serial port {{thing}}',
  ),
  'serial.port.save': defineMessage(
    'audit.actions.serialPortSave',
    '{{who}} set up the serial port {{thing}}',
  ),
  'serial.settings': defineMessage(
    'audit.actions.serialSettings',
    '{{who}} changed the serial port settings',
  ),
  'settings.update': defineMessage('audit.actions.settingsUpdate', '{{who}} changed the settings'),
  'setup.complete': defineMessage('audit.actions.setupComplete', '{{who}} set up the house'),
  'system.dismiss_update': defineMessage(
    'audit.actions.systemDismissUpdate',
    '{{who}} put away the result of the last update',
  ),
  'system.restart': defineMessage('audit.actions.systemRestart', '{{who}} restarted Nebula'),
  'system.shutdown': defineMessage('audit.actions.systemShutdown', '{{who}} shut down Nebula'),
  'system.update': defineMessage('audit.actions.systemUpdate', '{{who}} started updates'),
  'tag.create': defineMessage('audit.actions.tagCreate', '{{who}} created the tag {{thing}}'),
  'tag.delete': defineMessage('audit.actions.tagDelete', '{{who}} deleted the tag {{thing}}'),
  'tag.update': defineMessage('audit.actions.tagUpdate', '{{who}} changed the tag {{thing}}'),
  'thread.dataset.reveal': defineMessage(
    'audit.actions.threadDatasetReveal',
    '{{who}} looked at the Thread network’s credentials',
  ),
  'thread.join': defineMessage('audit.actions.threadJoin', '{{who}} joined a Thread network'),
  'thread.network_key.reveal': defineMessage(
    'audit.actions.threadNetworkKeyReveal',
    '{{who}} looked at the Thread network’s key',
  ),
  'thread.remove': defineMessage(
    'audit.actions.threadRemove',
    '{{who}} removed the Thread network',
  ),
  'thread.restart': defineMessage('audit.actions.threadRestart', '{{who}} restarted Thread'),
  'thread.settings': defineMessage(
    'audit.actions.threadSettings',
    '{{who}} changed the Thread settings',
  ),
  'thread.setup': defineMessage('audit.actions.threadSetup', '{{who}} created the Thread network'),
  'token.create': defineMessage('audit.actions.tokenCreate', '{{who}} created an access token'),
  'token.revoke': defineMessage('audit.actions.tokenRevoke', '{{who}} revoked an access token'),
  'user.avatar_remove': defineMessage(
    'audit.actions.userAvatarRemove',
    '{{who}} removed the picture of {{thing}}',
  ),
  'user.avatar_set': defineMessage(
    'audit.actions.userAvatarSet',
    '{{who}} changed the picture of {{thing}}',
  ),
  'user.create': defineMessage(
    'audit.actions.userCreate',
    '{{who}} created the account of {{thing}}',
  ),
  'user.deactivate': defineMessage(
    'audit.actions.userDeactivate',
    '{{who}} turned off the account of {{thing}}',
  ),
  'user.delete': defineMessage(
    'audit.actions.userDelete',
    '{{who}} deleted the account of {{thing}}',
  ),
  'user.merge': defineMessage(
    'audit.actions.userMerge',
    '{{who}} merged two accounts into {{thing}}',
  ),
  'user.password_change': defineMessage(
    'audit.actions.userPasswordChange',
    '{{who}} changed their password',
  ),
  'user.reactivate': defineMessage(
    'audit.actions.userReactivate',
    '{{who}} turned the account of {{thing}} back on',
  ),
  'user.reset_password': defineMessage(
    'audit.actions.userResetPassword',
    '{{who}} reset the password of {{thing}}',
  ),
  'user.reset_two_factor': defineMessage(
    'audit.actions.userResetTwoFactor',
    '{{who}} turned off two-factor authentication for {{thing}}',
  ),
  'user.two_factor_disabled': defineMessage(
    'audit.actions.userTwoFactorDisabled',
    '{{who}} turned off their two-factor authentication',
  ),
  'user.two_factor_enabled': defineMessage(
    'audit.actions.userTwoFactorEnabled',
    '{{who}} turned on their two-factor authentication',
  ),
  'user.unlink': defineMessage(
    'audit.actions.userUnlink',
    '{{who}} unlinked {{thing}} from single sign-on',
  ),
  'user.update': defineMessage(
    'audit.actions.userUpdate',
    '{{who}} changed the account of {{thing}}',
  ),
};

/** What is said in its place when the entry knows more. */
export const AUDIT_SPECIAL_SENTENCES = {
  entityLock: defineMessage('audit.special.entityLock', '{{who}} locked {{thing}}'),
  entityUnlock: defineMessage('audit.special.entityUnlock', '{{who}} unlocked {{thing}}'),
  integrationUpdate: defineMessage(
    'audit.special.integrationUpdate',
    '{{who}} updated the integration {{thing}}',
  ),
  logoutAllOf: defineMessage(
    'audit.special.logoutAllOf',
    '{{who}} ended every session of {{thing}}',
  ),
  userRole: defineMessage('audit.special.userRole', '{{who}} changed the role of {{thing}}'),
} as const;

/** What an action that was refused or failed says, for those that are written down then. */
export const AUDIT_TRIED_SENTENCES: Readonly<Partial<Record<SaidAction, Message>>> = {
  'area.map.fetch': defineMessage('audit.tried.areaMapFetch', '{{who}} tried to download the map'),
  'alias.test': defineMessage(
    'audit.tried.aliasTest',
    '{{who}} tried a step of an alias, and it failed',
  ),
  'automation.test': defineMessage(
    'audit.tried.automationTest',
    '{{who}} tried a step of an automation, and it failed',
  ),
  'matter.restore': defineMessage(
    'audit.tried.matterRestore',
    '{{who}} tried to add back a Matter device',
  ),
  'modbus.test_write': defineMessage(
    'audit.tried.modbusTestWrite',
    '{{who}} tried to write to a Modbus device',
  ),
  'mqtt.client.remove': defineMessage(
    'audit.tried.mqttClientRemove',
    '{{who}} tried to remove an MQTT user',
  ),
  'mqtt.restore': defineMessage(
    'audit.tried.mqttRestore',
    '{{who}} tried to add back an MQTT device',
  ),
  'auth.login': defineMessage('audit.tried.authLogin', '{{who}} tried to sign in'),
  'auth.two_factor': defineMessage(
    'audit.tried.authTwoFactor',
    '{{who}} gave a wrong code while signing in',
  ),
  'backup.key_download': defineMessage(
    'audit.tried.backupKeyDownload',
    '{{who}} tried to download the backup key',
  ),
  'backup.restore': defineMessage('audit.tried.backupRestore', '{{who}} tried to restore a backup'),
  'backup.run': defineMessage('audit.tried.backupRun', '{{who}} tried to take a backup'),
  'compose_project.deploy': defineMessage(
    'audit.tried.composeProjectDeploy',
    '{{who}} tried to bring up the project {{thing}}',
  ),
  'compose_project.pull': defineMessage(
    'audit.tried.composeProjectPull',
    '{{who}} tried to update the images of the project {{thing}}',
  ),
  'compose_project.remove': defineMessage(
    'audit.tried.composeProjectRemove',
    '{{who}} tried to remove the project {{thing}}',
  ),
  'compose_project.start': defineMessage(
    'audit.tried.composeProjectStart',
    '{{who}} tried to start the project {{thing}}',
  ),
  'compose_project.stop': defineMessage(
    'audit.tried.composeProjectStop',
    '{{who}} tried to stop the project {{thing}}',
  ),
  'container.install': defineMessage(
    'audit.tried.containerInstall',
    '{{who}} tried to install the container {{thing}}',
  ),
  'container.remove': defineMessage(
    'audit.tried.containerRemove',
    '{{who}} tried to remove the container {{thing}}',
  ),
  'container.restart': defineMessage(
    'audit.tried.containerRestart',
    '{{who}} tried to restart the container {{thing}}',
  ),
  'container.start': defineMessage(
    'audit.tried.containerStart',
    '{{who}} tried to start the container {{thing}}',
  ),
  'container.stop': defineMessage(
    'audit.tried.containerStop',
    '{{who}} tried to stop the container {{thing}}',
  ),
  'container.update': defineMessage(
    'audit.tried.containerUpdate',
    '{{who}} tried to update the container {{thing}}',
  ),
  'integration.install': defineMessage(
    'audit.tried.integrationInstall',
    '{{who}} tried to install or update the integration {{thing}}',
  ),
  'integration.remove': defineMessage(
    'audit.tried.integrationRemove',
    '{{who}} tried to remove the integration {{thing}}',
  ),
  'matter.commission': defineMessage(
    'audit.tried.matterCommission',
    '{{who}} tried to add a Matter device',
  ),
  'package.configure': defineMessage(
    'audit.tried.packageConfigure',
    '{{who}} tried to change the settings of the package {{thing}}',
  ),
  'package.install': defineMessage(
    'audit.tried.packageInstall',
    '{{who}} tried to install the package {{thing}}',
  ),
  'package.remove': defineMessage(
    'audit.tried.packageRemove',
    '{{who}} tried to remove the package {{thing}}',
  ),
  'package.restart': defineMessage(
    'audit.tried.packageRestart',
    '{{who}} tried to restart the package {{thing}}',
  ),
  'package.start': defineMessage(
    'audit.tried.packageStart',
    '{{who}} tried to start the package {{thing}}',
  ),
  'package.stop': defineMessage(
    'audit.tried.packageStop',
    '{{who}} tried to stop the package {{thing}}',
  ),
  'package.update': defineMessage(
    'audit.tried.packageUpdate',
    '{{who}} tried to update the package {{thing}}',
  ),
  'system.restart': defineMessage('audit.tried.systemRestart', '{{who}} tried to restart Nebula'),
  'system.shutdown': defineMessage(
    'audit.tried.systemShutdown',
    '{{who}} tried to shut down Nebula',
  ),
  'system.update': defineMessage('audit.tried.systemUpdate', '{{who}} tried to start updates'),
};
