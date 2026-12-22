/**
 * How an integration stands, in a word: what its tile's Pill says, what its page's Runtime card
 * says, and what the filter of the integrations page narrows by.
 *
 * Read from what the vendor view already carries, in the order a person needs it: a package or a
 * container it depends on not running is a fault in the house (Degraded); an account nobody
 * signed in to, or settings nobody gave, is something to do (Needs sign-in, Needs setup); with
 * devices it is Running; without any it is Idle - loaded, and waiting to be given a device. Its
 * containers are not looked at while it needs setting up: they are made from those settings. An
 * account that has run out is something to do too, even beside another that works: the devices that
 * came with it no longer answer.
 *
 * Pure, so the tile, the page and the filter agree, and a test can hold them to it.
 */
import type {
  DiscoveredDevice,
  IntegrationAccountView,
  IntegrationVendorView,
} from '@nebulahome/contracts';
import type { PillTone } from '@nebulahome/ui';

import { defineMessage, type Message, text, translate } from '@/i18n/messages';
import { addableConnections } from '@/library/connections';

/** Each standing, in the order the filter lists them. */
export const VENDOR_STATUS_KINDS = [
  'running',
  'degraded',
  'needs-sign-in',
  'needs-setup',
  'idle',
] as const;

/** One standing. */
export type VendorStatusKind = (typeof VENDOR_STATUS_KINDS)[number];

/** What each standing is called. */
export const VENDOR_STATUS_LABELS: Readonly<Record<VendorStatusKind, Message>> = {
  running: defineMessage('library.vendorStatus.running', 'Running'),
  degraded: defineMessage('library.vendorStatus.degraded', 'Degraded'),
  'needs-sign-in': defineMessage('library.vendorStatus.needsSignIn', 'Needs sign-in'),
  'needs-setup': defineMessage('library.vendorStatus.needsSetup', 'Needs setup'),
  idle: defineMessage('library.vendorStatus.idle', 'Idle'),
};

/** What each standing looks like. */
export const VENDOR_STATUS_TONES: Readonly<Record<VendorStatusKind, PillTone>> = {
  running: 'success',
  degraded: 'warning',
  'needs-sign-in': 'warning',
  'needs-setup': 'warning',
  idle: 'neutral',
};

/** How a vendor stands, and why in a line. */
export type VendorStatus = {
  readonly kind: VendorStatusKind;
  readonly label: string;
  readonly tone: PillTone;

  /** One line saying why: the problem, or what it is doing. */
  readonly detail: string;
};

/** What the standing is read from. */
type StatusInput = Pick<
  IntegrationVendorView,
  | 'needsPackage'
  | 'packageProblems'
  | 'containerStatuses'
  | 'needsAccount'
  | 'account'
  | 'accounts'
  | 'needsSetup'
  | 'deviceCount'
>;

/**
 * Says how a vendor stands.
 *
 * @param vendor - As the list serves it.
 * @returns Its standing.
 */
export function vendorStatusOf(vendor: StatusInput): VendorStatus {
  /**
   * The standing, with its name and colour.
   *
   * @param kind - Which.
   * @param detail - Why.
   * @returns The standing.
   */
  const status = (kind: VendorStatusKind, detail: string): VendorStatus => ({
    kind,
    label: text(VENDOR_STATUS_LABELS[kind]),
    tone: VENDOR_STATUS_TONES[kind],
    detail,
  });

  if (vendor.needsPackage) {
    return status(
      'degraded',
      vendor.packageProblems[0] ??
        translate('library.vendorStatus.packageItNeedsIs', 'A package it needs is not running'),
    );
  }

  // Not while it needs setting up: the supervisor makes the containers from the settings, so a
  // vendor nobody set up has none, and "its container is missing" would send the person after
  // the wrong thing.
  const container = vendor.needsSetup
    ? undefined
    : vendor.containerStatuses.find((each) => each?.state !== 'running');

  if (container !== undefined) {
    return status(
      'degraded',
      container === null
        ? translate(
            'library.vendorStatus.supervisorDidNotSay',
            'The supervisor did not say how its container stands',
          )
        : (container.error ??
            translate('library.vendorStatus.itsContainerIsState', 'Its container is {{state}}', {
              state: container.state,
            })),
    );
  }

  if (vendor.needsAccount) {
    return status(
      'needs-sign-in',
      vendor.account === null
        ? translate('library.vendorStatus.signInToItsAccount', 'Sign in to its account')
        : translate('library.vendorStatus.signInTo', 'Sign in to {{name}}', {
            name: vendor.account.name,
          }),
    );
  }

  const expired = vendor.accounts.find((account) => account.status === 'needs-sign-in');

  if (expired !== undefined) {
    return status(
      'needs-sign-in',
      translate('library.accountDialog.signInToLabel', 'Sign in to {{label}} again', {
        label: expired.label,
      }),
    );
  }

  if (vendor.needsSetup) {
    return status(
      'needs-setup',
      translate(
        'library.vendorStatus.itNeedsTheSettings',
        'It needs the settings every device shares',
      ),
    );
  }

  return vendor.deviceCount > 0
    ? status(
        'running',
        translate('library.vendorStatus.loadedAndAnswering', 'Loaded and answering'),
      )
    : status(
        'idle',
        translate('library.vendorStatus.loadedWithNoDevice', 'Loaded, with no device added yet'),
      );
}

/** What an integration is missing, as the dialog that gives it is opened. */
export type VendorStep =
  | {
      readonly kind: 'sign-in';

      /** The account to sign in to again; nothing for a new one. */
      readonly again?: IntegrationAccountView;
    }
  | { readonly kind: 'set-up' }
  | {
      readonly kind: 'add-device';

      /** A device found on the network, to go straight to it. */
      readonly found?: DiscoveredDevice;
    };

/** What whoever looks may do about it. */
export type VendorStepRights = {
  /** Sign in and give settings: `integration:configure`. */
  readonly canConfigure: boolean;

  /** Add devices: `device:write`. */
  readonly canWrite: boolean;
};

/**
 * The next thing to do for a vendor, from how it stands: its account, its settings, its first
 * device. None for one that works, for one whose fault is somewhere else, for one whose devices are
 * not added from here - Zigbee devices are paired from their page - or without the right to do it.
 *
 * @param vendor - As the list serves it.
 * @param rights - What whoever looks may do.
 * @returns The step, or null.
 */
export function nextStepOf(
  vendor: StatusInput & Pick<IntegrationVendorView, 'connections'>,
  rights: VendorStepRights,
): VendorStep | null {
  switch (vendorStatusOf(vendor).kind) {
    case 'needs-sign-in': {
      // An account that is there is signed in to again: as a new one, its devices would be left.
      const again = vendor.accounts.find((account) => account.status !== 'connected');

      return rights.canConfigure
        ? { kind: 'sign-in', ...(again === undefined ? {} : { again }) }
        : null;
    }
    case 'needs-setup':
      return rights.canConfigure ? { kind: 'set-up' } : null;
    case 'idle':
      return rights.canWrite && addableConnections(vendor).length > 0
        ? { kind: 'add-device' }
        : null;
    default:
      return null;
  }
}
