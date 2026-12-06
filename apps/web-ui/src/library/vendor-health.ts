/**
 * The health strip of an integration's page: Runtime, Connection, Devices, Updates - each a
 * standing, a word and one line, read from what the page already has.
 *
 * What is not known is not said: the hub does not tell how long a vendor has been loaded, so
 * Runtime says how it stands without an uptime; a vendor nobody installed - a copy under
 * development, read from the hub's development folder - is updated by rebuilding it, and says so.
 *
 * Pure, so the page draws what a test can hold it to.
 */
import type { DeviceView, IntegrationVendorView } from '@nebulahome/contracts';
import type { HealthTone } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { connectionLabel } from '@/library/connections';
import { vendorStatusOf } from '@/library/vendor-status';

/**
 * Whether a vendor adds its devices by itself: every one of its connections is automatic (a
 * cloud, a bridge's children), so the owner never adds one by hand.
 *
 * @param vendor - The vendor.
 * @returns True when no connection waits on the owner.
 */
export function addsDevicesByItself(vendor: Pick<IntegrationVendorView, 'connections'>): boolean {
  return (
    vendor.connections.length > 0 &&
    vendor.connections.every((connection) => connection.adoption === 'automatic')
  );
}

/** One card of the strip, before it is drawn. */
export type HealthLine = {
  readonly tone: HealthTone;
  readonly value: string;
  readonly detail: string;
};

/**
 * How the vendor itself stands.
 *
 * @param vendor - The vendor.
 * @param deviceCount - How many devices the page found under it: newer than the vendor's count.
 * @returns The Runtime card.
 */
export function runtimeHealth(vendor: IntegrationVendorView, deviceCount: number): HealthLine {
  const status = vendorStatusOf({ ...vendor, deviceCount });

  return {
    tone: status.kind === 'running' ? 'success' : status.kind === 'idle' ? 'neutral' : 'warning',
    value: status.label,
    // The package's own sentence is the Connection card's: said once, where it breaks.
    detail: vendor.needsPackage
      ? translate('library.vendorHealth.waitingForAPackage', 'Waiting for a package it needs')
      : status.detail,
  };
}

/**
 * How the vendor reaches its devices, and whether it can.
 *
 * @param vendor - The vendor.
 * @returns The Connection card.
 */
export function connectionHealth(vendor: IntegrationVendorView): HealthLine {
  if (vendor.needsPackage) {
    return {
      tone: 'danger',
      value: translate('library.vendorHealth.notConnected', 'Not connected'),
      detail:
        vendor.packageProblems[0] ??
        translate('library.vendorHealth.packageItNeedsIs', 'A package it needs is not running'),
    };
  }

  if (vendor.needsAccount) {
    return {
      tone: 'warning',
      value: translate('library.vendorHealth.signedOut', 'Signed out'),
      detail:
        vendor.account === null
          ? translate('library.vendorHealth.noAccountSignedIn', 'No account signed in')
          : translate('library.vendorHealth.noNameSignedIn', 'No {{name}} signed in', {
              name: vendor.account.name,
            }),
    };
  }

  const detail = vendor.discoverySources.includes('mdns')
    ? translate('library.vendorHealth.discoveryOverMdns', 'Discovery over mDNS')
    : vendor.discoverySources.includes('module')
      ? translate('library.vendorHealth.findsItsDevicesBy', 'Finds its devices by its own scan')
      : addsDevicesByItself(vendor)
        ? translate(
            'library.vendorHealth.itsDevicesArePaired',
            'Its devices are paired on the bridge',
          )
        : translate('library.vendorHealth.eachDeviceAddedBy', 'Each device added by its address');

  // Its connections by name, when it declares them: "Local network · Matter".
  const named =
    vendor.connections.length === 0
      ? null
      : [...new Set(vendor.connections.map((connection) => connectionLabel(connection)))].join(
          ' · ',
        );

  return vendor.internetRequired
    ? {
        tone: 'success',
        value: named ?? translate('library.vendorHealth.cloud', 'Cloud'),
        detail: translate(
          'library.vendorHealth.throughTheInternet',
          'Through the internet · {{detail}}',
          { detail: detail.toLowerCase() },
        ),
      }
    : {
        tone: 'success',
        value: named ?? translate('library.vendorHealth.localNetwork', 'Local network'),
        detail,
      };
}

/**
 * How the vendor's devices are doing, and whether more were found.
 *
 * @param vendor - The vendor.
 * @param devices - The devices added under it.
 * @param foundCount - How many of its devices were found on the network and not added.
 * @returns The Devices card.
 */
export function devicesHealth(
  vendor: Pick<IntegrationVendorView, 'connections'>,
  devices: readonly Pick<DeviceView, 'state'>[],
  foundCount: number,
): HealthLine {
  const found = foundCount === 0 ? null : `${String(foundCount)} more found on the network`;

  if (devices.length === 0) {
    return {
      tone: foundCount === 0 ? 'neutral' : 'info',
      value: translate('library.vendorHealth.noneYet', 'None yet'),
      detail:
        found ??
        (addsDevicesByItself(vendor)
          ? translate(
              'library.vendorHealth.devicePairedOnThe',
              'A device paired on the bridge appears here',
            )
          : translate('library.vendorHealth.addOneByIts', 'Add one by its address')),
    };
  }

  const failing = devices.filter((device) => device.state === 'failed').length;
  const reporting = devices.filter((device) => device.state === 'running').length;
  const total = String(devices.length);

  if (failing > 0) {
    return {
      tone: 'warning',
      value: translate(
        'library.vendorHealth.failingOfTotalFailing',
        '{{failing}} of {{total}} failing',
        { failing: String(failing), total },
      ),
      detail: found ?? `${String(reporting)} reporting`,
    };
  }

  return {
    tone: foundCount === 0 ? 'success' : 'info',
    value: translate(
      'library.vendorHealth.reportingOfTotalReporting',
      '{{reporting}} of {{total}} reporting',
      { reporting: String(reporting), total },
    ),
    detail:
      found ??
      (reporting === devices.length
        ? translate('library.vendorHealth.everyDeviceAnswers', 'Every device answers')
        : translate('library.vendorHealth.someAreStarting', 'Some are starting')),
  };
}

/**
 * Whether a newer release of the vendor is waiting.
 *
 * @param vendor - The vendor.
 * @returns The Updates card.
 */
export function updatesHealth(vendor: IntegrationVendorView): HealthLine {
  if (vendor.origin === 'development') {
    return {
      tone: 'neutral',
      value: translate('library.vendorHealth.inDevelopment', 'In development'),
      detail: translate('library.vendorHealth.updatedByRebuildingIt', 'Updated by rebuilding it'),
    };
  }

  if (vendor.update?.hasUpdate === true && vendor.update.latestVersion !== null) {
    return {
      tone: 'info',
      value: `${vendor.update.latestVersion} ready`,
      detail: translate('library.vendorHealth.installedVersion', 'Installed {{version}}', {
        version: vendor.version,
      }),
    };
  }

  if (vendor.update?.hasNewBuild === true) {
    return {
      tone: 'info',
      value: translate('library.vendorHealth.newBuild', 'New build'),
      detail: translate(
        'library.vendorHealth.anotherBuildOfThe',
        'Another build of the same version',
      ),
    };
  }

  if (vendor.update === null) {
    return {
      tone: 'neutral',
      value: `v${vendor.version}`,
      detail: translate('library.vendorHealth.indexCannotBeAsked', 'The index cannot be asked'),
    };
  }

  return {
    tone: 'success',
    value: translate('library.vendorHealth.upToDate', 'Up to date'),
    detail: translate('library.vendorHealth.versionIsTheLatest', '{{version}} is the latest', {
      version: vendor.version,
    }),
  };
}
