/**
 * The printer, as code: it reports on its own topic of the broker it was added with, and the hub
 * listens there until this driver claims what it hears. A declarative driver cannot be found that
 * way - its device is claimed through its connection, and an MQTT connection has nothing to ask.
 */

/** The readings, by entity key: where each is in a report. */
const READINGS = [
  { key: 'nozzle_temperature', name: 'Nozzle temperature', field: 'nozzle_temper' },
  { key: 'bed_temperature', name: 'Bed temperature', field: 'bed_temper' },
];

/**
 * The driver.
 *
 * @param sdk - What the hub hands the module.
 * @returns The integration.
 */
export default (sdk) => ({
  id: 'acme/printer',
  transport: 'mqtt',
  optionsSchema: sdk.z.object({}),
  discovery: { filter: 'device/+/report' },

  /**
   * Takes a report on `device/<serial>/report`.
   *
   * @param discovered - What the broker carried.
   * @param discovered.deviceKey - The topic it came on.
   * @param discovered.payload - The topic, its segments and the message.
   * @returns The claim, or null for anything else.
   */
  claim: ({ deviceKey, payload }) => {
    const serial = payload?.segments?.[1];

    return payload?.message?.print === undefined || typeof serial !== 'string'
      ? null
      : { deviceKey, externalId: serial, descriptor: payload };
  },

  /**
   * Its topic, and a request for everything every five minutes.
   *
   * @param claims - The printers.
   * @returns The subscriptions.
   */
  subscriptions: (claims) =>
    claims.flatMap(({ deviceKey, externalId }) => [
      { op: 'topic', args: { deviceKey, filter: ['device', externalId, 'report'] } },
      {
        op: 'publish',
        args: {
          deviceKey,
          topic: ['device', externalId, 'request'],
          payload: { pushing: { sequence_id: '0', command: 'pushall' } },
          everyMs: 300_000,
        },
      },
    ]),

  /**
   * Two temperatures.
   *
   * @param claim - The printer.
   * @returns What it is.
   */
  describe: (claim) => ({
    externalId: claim.externalId,
    name: claim.externalId,
    manufacturer: 'Acme',
    entities: READINGS.map(({ key, name }) => ({
      domain: 'sensor',
      key,
      name,
      icon: 'thermometer',
      capabilities: { sensor_numeric: {} },
      unitOfMeasurement: '°C',
      deviceClass: 'temperature',
      stateClass: 'measurement',
    })),
  }),

  /**
   * Reads the temperatures a report carries.
   *
   * @param message - What arrived.
   * @param context - The printer's entities.
   * @returns One report per temperature in it.
   */
  toState: (message, context) =>
    READINGS.flatMap(({ key, field }) => {
      const value = message.payload?.message?.print?.[field];
      const entityId = context.entities.get(key);

      return typeof value === 'number' && entityId !== undefined
        ? [{ entityId, state: { sensor_numeric: { value } }, attributes: {}, isAvailable: true }]
        : [];
    }),

  /**
   * Takes no command.
   *
   * @throws {Error} Always.
   */
  toCommand: () => {
    throw new Error('The printer takes no command');
  },
});
