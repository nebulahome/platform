/**
 * What an integration's code modules default-export: a function of the {@link BundleSdk}.
 *
 * A module cannot import the platform - an installed bundle has no `node_modules` of the
 * platform's, and a zod of its own would validate under another instance than the one `hub`
 * checks against - so `hub` hands the pieces over when it loads the vendor, and the module's
 * default export is a function of them. These helpers only type that function: each returns what
 * it is given, and the build inlines it into the module.
 *
 * ```ts
 * import { defineConnectionModule } from '@nebulahome/integration-sdk';
 *
 * export default defineConnectionModule((sdk) =>
 *   sdk.defineConnection({ identify: async (values, { signal }) => …, answer: async (…) => … }),
 * );
 * ```
 */
import type {
  AccountFactory,
  AdoptionJudgeFactory,
  ConnectionFactory,
  DiscoverySourceFactory,
  IntegrationFactory,
  StreamFactory,
  TransportFactory,
} from '@nebulahome/package-runtime';

/**
 * Types a transport module: a `connection.json`'s `transports` entry `{ "name", "module" }`. The
 * transport it builds must call itself `<vendor>/<name>`, the name the connection gives it.
 *
 * @param factory - Builds the transport from the SDK, with `sdk.defineTransport`.
 * @returns The factory, as the module's default export.
 */
export function defineTransportModule(factory: TransportFactory): TransportFactory {
  return factory;
}

/**
 * Types a code driver's module: `driver.json`'s `entry`, for a driver whose entities depend on
 * what the device says.
 *
 * @param factory - Builds the integration from the SDK.
 * @returns The factory, as the module's default export.
 */
export function defineDriverModule(factory: IntegrationFactory): IntegrationFactory {
  return factory;
}

/**
 * Types a listener module: a `connection.json`'s `find` entry `{ "module": "./find.js" }`, a
 * listener of the vendor's own for a protocol the platform does not speak - or a cloud's, which
 * lists the devices on the account.
 *
 * @param factory - Builds what listens, from the SDK.
 * @returns The factory, as the module's default export.
 */
export function defineDiscoveryModule(factory: DiscoverySourceFactory): DiscoverySourceFactory {
  return factory;
}

/**
 * Types an adoption module: a `connection.json`'s `"adopt": { "module": "./adopt.js" }`, a judge of
 * the vendor's own that says, device by device, whether the platform adds it at once - and with
 * what - or the owner adopts it.
 *
 * @param factory - Builds the judge from the SDK.
 * @returns The factory, as the module's default export.
 */
export function defineAdoptionModule(factory: AdoptionJudgeFactory): AdoptionJudgeFactory {
  return factory;
}

/**
 * Types an account module: `account.json`'s `module`, which signs in to the account the
 * vendor's devices are reached through.
 *
 * @param factory - Builds the sign-in from the SDK, with `sdk.defineAccount`.
 * @returns The factory, as the module's default export.
 */
export function defineAccountModule(factory: AccountFactory): AccountFactory {
  return factory;
}

/**
 * Types a connection module: a `connection.json`'s `"identify": { "module": "./identify.js" }`,
 * the steps that recognise the device at an address when rules cannot - a button to press, a
 * code to type, a device with no model to report.
 *
 * @param factory - Builds the steps from the SDK, with `sdk.defineConnection`.
 * @returns The factory, as the module's default export.
 */
export function defineConnectionModule(factory: ConnectionFactory): ConnectionFactory {
  return factory;
}

/**
 * Types a stream module: a `connection.json`'s `streams` entry, a camera's source. It must call
 * itself `<vendor>/<name>`.
 *
 * @param factory - Builds the source from the SDK, with `sdk.defineStreamSource`.
 * @returns The factory, as the module's default export.
 */
export function defineStreamModule(factory: StreamFactory): StreamFactory {
  return factory;
}
