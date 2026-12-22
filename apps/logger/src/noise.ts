/**
 * Lines that sound like problems and are not.
 *
 * Each is written at every start or stop of a healthy house. Left as they are, the Logs page would
 * open on problems after every update, and nobody looks twice at a page that cries wolf. They are
 * kept, as ordinary lines. Add one only with the reason it is harmless.
 */

/** One harmless line. */
type Noise = {
  /** Who writes it. */
  readonly service: string;
  readonly message: RegExp;
};

const NOISE: readonly Noise[] = [
  // Postgres ends its workers and its clients when it is asked to stop, and calls each one FATAL.
  { service: 'postgres', message: /due to administrator command/u },
  // TimescaleDB's scheduler looks into the template database at each start, and leaves.
  { service: 'postgres', message: /background worker .* trying to connect to template/u },
  // A service asks before the database is up, and asks again: it says so itself if it matters.
  { service: 'postgres', message: /the database system is (?:starting up|shutting down)/u },
  // This service asks before the first start has made its role, and asks again. Were it to last, no
  // line would reach the page at all.
  { service: 'postgres', message: /password authentication failed for user "nebula_logger"/u },
  // Alpine has none, and Postgres says so once, when it makes the database.
  { service: 'postgres', message: /no usable system locales were found/u },
  // The bus's password is in a file of its own, read by the bus alone, and it listens on loopback.
  { service: 'nats', message: /Plaintext passwords detected/u },
  // How the platform uses matter.js, said at each start: a fabric of its own, without Bluetooth.
  { service: 'hub', message: /^Using (?:development values|test vendor ID) /u },
  { service: 'hub', message: /^BLE is not enabled on this platform/u },
  // Its list of vendors, downloaded again when it is needed, is left open at every stop.
  { service: 'hub', message: /^Storage "vendors" was not closed before process exit/u },
];

/**
 * Whether a line only sounds like a problem.
 *
 * @param service - Who wrote it.
 * @param message - What it says.
 * @returns True when it is one of the harmless ones.
 */
export function isNoise(service: string, message: string): boolean {
  return NOISE.some((noise) => noise.service === service && noise.message.test(message));
}
