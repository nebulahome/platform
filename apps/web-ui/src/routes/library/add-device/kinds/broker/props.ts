/**
 * What every broker's steps get in the Add device wizard (ROOT PLAN_INTEGRATIONS_V2.md §5.9): the
 * vendor and its `broker` connection when it opens from a vendor page, or neither when it opens
 * from the broker's own page, with what that page already picked.
 */
import type {
  ConnectionBroker,
  ConnectionView,
  IntegrationVendorView,
  ModbusFound,
  SerialPort,
} from '@nebulahome/contracts';

/** What a broker page opens the wizard with: its broker, and what it already picked. */
export type BrokerOpening =
  | { readonly broker: 'matter' | 'mqtt' | 'infrared' }
  | { readonly broker: 'bluetooth'; readonly address?: string }
  | { readonly broker: 'modbus'; readonly found?: ModbusFound }
  | { readonly broker: 'serial'; readonly port?: SerialPort };

/** What a broker's steps get. */
export type BrokerFlowProps = {
  readonly broker: ConnectionBroker;

  /** The vendor whose device is added; null from the broker's page, which has none in hand. */
  readonly vendor: IntegrationVendorView | null;

  /** The vendor's `broker` connection; null with the vendor. */
  readonly connection: ConnectionView | null;

  /** What the broker's page opened the wizard with; null from a vendor page. */
  readonly opening: BrokerOpening | null;

  /** The stepper's labels before the broker's own: "Connection", when that step was shown. */
  readonly leading: readonly string[];

  /** The dialog's footer, where each step puts its buttons. */
  readonly footer: HTMLElement | null;

  /** Leaves the broker's first step, back to the connection; absent when nothing is before it. */
  readonly onBack?: (() => void) | undefined;

  /** Shuts the wizard. */
  readonly onDone: () => void;

  /** Whether tags may be made in Details. */
  readonly canCreateTags: boolean;

  /**
   * Gives the dialog's head a line under its title: "Through Living room RM4 pro".
   *
   * @param line - The line.
   */
  readonly onLine?: ((line: string) => void) | undefined;
};
