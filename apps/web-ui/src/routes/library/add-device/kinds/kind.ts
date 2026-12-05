/**
 * What every kind of connection's steps get from the wizard (ROOT PLAN_INTEGRATIONS_V2.md §5.9).
 * A kind is one file in this folder, registered in `index.ts`: adding a kind adds a file, and
 * nothing outside the registry switches on the kind.
 */
import type {
  ConnectionView,
  DiscoveredDevice,
  IntegrationVendorView,
} from '@nebulahome/contracts';

/** What a kind's steps get. */
export type KindProps = {
  readonly vendor: IntegrationVendorView;

  /** The connection picked, or the only one. */
  readonly connection: ConnectionView;

  /** The stepper's labels before the kind's own: "Connection", when that step was shown. */
  readonly leading: readonly string[];

  /** The dialog's footer, where each step puts its buttons. */
  readonly footer: HTMLElement | null;

  /** Leaves the kind's first step, back to the connection; absent when nothing is before it. */
  readonly onBack?: () => void;

  /** Shuts the wizard: the device is added, or there is nothing more to do. */
  readonly onDone: () => void;

  /** A device the hub found on the network, adopted from the Found tab: straight to Details. */
  readonly found?: DiscoveredDevice;

  /** Whether tags may be made in Details. */
  readonly canCreateTags: boolean;
};
