/**
 * Connections as a person reads them: the ways an integration's devices are reached (ROOT
 * PLAN_INTEGRATIONS_V2.md §5.3). An integration may name a connection itself, in English; when it
 * does not, the platform's own translated name for its kind (or its broker) stands in.
 */
import type {
  ConnectionBroker,
  ConnectionKind,
  ConnectionView,
  IntegrationVendorView,
} from '@nebulahome/contracts';
import type { UiIconId } from '@nebulahome/ui';

import { defineMessage, text, type Message } from '@/i18n/messages';

/** What a connection of each kind is called when its integration gives it no name. */
const KIND_NAMES: Readonly<Record<Exclude<ConnectionKind, 'broker'>, Message>> = {
  device: defineMessage('connections.kind.device', 'Local network'),
  gateway: defineMessage('connections.kind.gateway', 'Bridge'),
  service: defineMessage('connections.kind.service', 'Service'),
  cloud: defineMessage('connections.kind.cloud', 'Cloud'),
};

/** What each of the platform's brokers is called. */
const BROKER_NAMES: Readonly<Record<ConnectionBroker, Message>> = {
  matter: defineMessage('connections.broker.matter', 'Matter'),
  bluetooth: defineMessage('connections.broker.bluetooth', 'Bluetooth'),
  modbus: defineMessage('connections.broker.modbus', 'Modbus'),
  mqtt: defineMessage('connections.broker.mqtt', 'MQTT'),
  serial: defineMessage('connections.broker.serial', 'Serial port'),
  infrared: defineMessage('connections.broker.infrared', 'Infrared'),
};

/**
 * A connection's name: the integration's own, else the platform's for its broker or its kind.
 *
 * @param connection - The connection.
 * @returns "Local network", "Matter", "Hue Bridge".
 */
export function connectionLabel(
  connection: Pick<ConnectionView, 'name' | 'kind' | 'broker'>,
): string {
  if (connection.name !== null) {
    return connection.name;
  }

  if (connection.kind === 'broker') {
    return connection.broker === null
      ? text(KIND_NAMES.device)
      : text(BROKER_NAMES[connection.broker]);
  }

  return text(KIND_NAMES[connection.kind]);
}

/** What each kind of connection is, in a line, for the wizard's Connection step. */
const KIND_NOTES: Readonly<Record<Exclude<ConnectionKind, 'broker'>, Message>> = {
  device: defineMessage(
    'connections.note.device',
    'Over Wi-Fi or Ethernet, straight to the device.',
  ),
  gateway: defineMessage(
    'connections.note.gateway',
    'Through its bridge, which brings every device it knows.',
  ),
  service: defineMessage(
    'connections.note.service',
    'A service on the internet, with nothing to plug in.',
  ),
  cloud: defineMessage(
    'connections.note.cloud',
    'Every device on your account, through the cloud. Needs the internet.',
  ),
};

/** What each broker is, in a line. */
const BROKER_NOTES: Readonly<Record<ConnectionBroker, Message>> = {
  matter: defineMessage(
    'connections.note.matter',
    'For a device already set up for Matter. You need its pairing code.',
  ),
  bluetooth: defineMessage(
    'connections.note.bluetooth',
    'Straight to the devices the house can hear. No hub or cloud needed.',
  ),
  modbus: defineMessage(
    'connections.note.modbus',
    'A meter or an inverter with a network port or a Modbus adapter.',
  ),
  mqtt: defineMessage('connections.note.mqtt', 'Through the house’s MQTT broker.'),
  serial: defineMessage(
    'connections.note.serial',
    'A device plugged into one of the house’s serial ports.',
  ),
  infrared: defineMessage(
    'connections.note.infrared',
    'A remote control learnt by an infrared blaster.',
  ),
};

/** The icon of each kind of connection. */
const KIND_ICONS: Readonly<Record<Exclude<ConnectionKind, 'broker'>, UiIconId>> = {
  device: 'network',
  gateway: 'router',
  service: 'globe',
  cloud: 'cloud',
};

/** The icon of each broker. */
const BROKER_ICONS: Readonly<Record<ConnectionBroker, UiIconId>> = {
  matter: 'waypoints',
  bluetooth: 'bluetooth',
  modbus: 'cable',
  mqtt: 'rss',
  serial: 'usb',
  infrared: 'radio',
};

/**
 * What a connection is, in a line.
 *
 * @param connection - The connection.
 * @returns "Over Wi-Fi or Ethernet, straight to the device."
 */
export function connectionNote(connection: Pick<ConnectionView, 'kind' | 'broker'>): string {
  return connection.kind === 'broker'
    ? text(connection.broker === null ? KIND_NOTES.device : BROKER_NOTES[connection.broker])
    : text(KIND_NOTES[connection.kind]);
}

/**
 * A connection's icon.
 *
 * @param connection - The connection.
 * @returns Its icon.
 */
export function connectionIcon(connection: Pick<ConnectionView, 'kind' | 'broker'>): UiIconId {
  return connection.kind === 'broker'
    ? connection.broker === null
      ? KIND_ICONS.device
      : BROKER_ICONS[connection.broker]
    : KIND_ICONS[connection.kind];
}

/**
 * What a connection is called in a link: its name the same in every language, so a filter kept in
 * an address reads the same for whoever opens it. Connections with the same key fall together.
 *
 * @param connection - The connection.
 * @returns The integration's own name (English), else its broker or kind: "matter", "device".
 */
export function connectionKey(
  connection: Pick<ConnectionView, 'name' | 'kind' | 'broker'>,
): string {
  return (
    connection.name ??
    (connection.kind === 'broker' ? (connection.broker ?? 'device') : connection.kind)
  );
}

/**
 * The connection of a vendor that reaches a device, by the id the device stores.
 *
 * @param vendor - The device's vendor, when it is installed.
 * @param connectionId - The device's connection id; null for a device that has none.
 * @returns The connection, or undefined when the vendor no longer declares it.
 */
export function connectionOf(
  vendor: Pick<IntegrationVendorView, 'connections'> | undefined,
  connectionId: string | null,
): ConnectionView | undefined {
  return connectionId === null
    ? undefined
    : vendor?.connections.find((connection) => connection.id === connectionId);
}

/**
 * The connections the Add device wizard offers: those a person adds devices through.
 *
 * @param vendor - The vendor.
 * @returns Its addable connections, in the integration's order.
 */
export function addableConnections(
  vendor: Pick<IntegrationVendorView, 'connections'>,
): readonly ConnectionView[] {
  return vendor.connections.filter((connection) => connection.isAddable);
}
