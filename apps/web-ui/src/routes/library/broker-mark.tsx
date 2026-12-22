/**
 * What a broker is known by, wherever it is met: its mark, its name, its colour, and the word for how
 * it stands.
 */
import type { BrokerId, BrokerState } from '@nebulahome/contracts';
import { cn, type PillTone } from '@nebulahome/ui';

import {
  BluetoothLogo,
  InfraredLogo,
  MatterLogo,
  ModbusLogo,
  MqttLogo,
  SerialLogo,
  ThreadLogo,
} from '@/components/brand-logos';
import { translate } from '@/i18n/messages';

/**
 * How a broker stands, as a Pill says it.
 *
 * @param state - Its state.
 * @returns The tone and the word.
 */
export function brokerStateOf(state: BrokerState): {
  readonly tone: PillTone;
  readonly label: string;
} {
  switch (state) {
    case 'running':
      return { tone: 'success', label: translate('brokers.state.running', 'Running') };
    case 'starting':
      return { tone: 'neutral', label: translate('brokers.state.starting', 'Starting') };
    case 'failed':
      return { tone: 'danger', label: translate('brokers.state.failed', 'Failed') };
    case 'disabled':
      return { tone: 'neutral', label: translate('brokers.state.disabled', 'Off') };
    case 'unavailable':
      return { tone: 'neutral', label: translate('brokers.state.unavailable', 'No hardware') };
  }
}

/** The official mark each broker is drawn with, or its glyph when it has none. */
export const BROKER_GLYPHS = {
  matter: MatterLogo,
  thread: ThreadLogo,
  bluetooth: BluetoothLogo,
  mqtt: MqttLogo,
  modbus: ModbusLogo,
  serial: SerialLogo,
  infrared: InfraredLogo,
} as const;

/** The light each broker's lit square takes, in its mark's colour. */
const BROKER_GLOWS: Readonly<Record<BrokerId, string>> = {
  matter: 'matter-glow',
  thread: 'thread-glow',
  bluetooth: 'bluetooth-glow',
  mqtt: 'matter-glow',
  modbus: 'modbus-glow',
  serial: 'serial-glow',
  infrared: 'infrared-glow',
};

/** The colour each broker's tile is washed in: the light's. */
export const BROKER_TINTS: Readonly<Record<BrokerId, string>> = {
  matter: 'var(--color-violet)',
  thread: 'var(--color-thread)',
  bluetooth: 'var(--color-bluetooth)',
  mqtt: 'var(--color-violet)',
  modbus: 'var(--color-cyan)',
  serial: 'var(--color-serial)',
  infrared: 'var(--color-infrared)',
};

/**
 * What a broker is called: a mark's name as it is, a plain word in the reader's language.
 *
 * @param broker - The broker.
 * @returns Its name.
 */
export function brokerNameOf(broker: BrokerId): string {
  switch (broker) {
    case 'matter':
      return translate('library.matterTag', 'Matter');
    case 'serial':
      return translate('brokers.serial.name', 'Serial');
    case 'infrared':
      return translate('brokers.infrared.name', 'Infrared');
    case 'thread':
      return 'Thread';
    case 'bluetooth':
      return 'Bluetooth';
    case 'modbus':
      return 'Modbus';
    case 'mqtt':
      return 'MQTT';
  }
}

/**
 * The square a broker is known by.
 *
 * @param props - Which broker, its size, and whether it is lit.
 * @param props.broker - The broker; Matter when not said.
 * @param props.size - The side of the square, in pixels.
 * @param props.isLit - Lit in its colour from its corner: its page and its dialogs. Otherwise a
 *   plain square: the card. The mark keeps its own colours either way.
 * @returns The square.
 */
export function BrokerMark(props: {
  readonly broker?: BrokerId;
  readonly size: number;
  readonly isLit?: boolean;
}) {
  const { broker = 'matter', size, isLit = false } = props;
  const Glyph = BROKER_GLYPHS[broker];

  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center border border-border-strong bg-surface-raised',
        isLit ? cn('rounded-inner', BROKER_GLOWS[broker]) : 'rounded-tile',
        'text-foreground',
      )}
      /* eslint-disable-next-line react/forbid-dom-props -- the side is a value, per place. */
      style={{ width: size, height: size }}
    >
      <Glyph width={Math.round(size * 0.5)} height={Math.round(size * 0.5)} />
    </span>
  );
}
