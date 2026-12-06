/**
 * Which runner a pairing flow's target is run by (ROOT PLAN_INTEGRATIONS_V2.md §5.7).
 *
 * - `account`: the vendor's account module signs in, and the account is kept.
 * - `connection`: the connection's kind recognises what the owner typed, and each device becomes
 *   a typed candidate - a cloud connection signs in to its account instead, a broker connection is
 *   refused (its broker's page adds it).
 * - `edit`: the device's own connection recognises it again, and the same hardware must answer.
 *
 * Fields the owner chose to take from an account (`fromAccount`) are filled before the first step.
 */
import {
  NotFoundError,
  ValidationError,
  type PairingOwner,
  type SetupField,
} from '@nebulahome/contracts';

import type { EditedDevice } from '../persistence/devices.js';
import type { AccountService } from '../services/accounts.js';
import type { LoadedConnection, LoadedVendor } from '../services/bundles.js';
import type { DiscoveryService } from '../services/discovery.js';
import type { PairingResolver, PairingRunner } from '../services/pairing.js';

import { refuseBroker } from './broker.js';
import {
  candidatesOf,
  editCheckOf,
  fillingFromAccount,
  type ConnectionContext,
  type OnRecognised,
} from './candidates.js';
import { cloudRunner } from './cloud.js';
import { deviceRunner } from './device.js';
import { gatewayRunner } from './gateway.js';
import { serviceRunner } from './service.js';

/** What the resolver reads. */
export type PairingResolverOptions = {
  /**
   * The vendors loaded, read when asked.
   *
   * @returns Every loaded vendor.
   */
  readonly vendors: () => readonly LoadedVendor[];

  /**
   * Discovery, which asks the addresses and keeps the candidates.
   *
   * @returns It; undefined before the hub has built it.
   */
  readonly discovery: () => DiscoveryService | undefined;
  readonly accounts: AccountService;

  /** Seals what is filled or handed over beside what was typed. */
  readonly secretsKey: Buffer;

  /**
   * Reads a device whose connection is changed.
   *
   * @param deviceId - Its slug.
   * @returns It; undefined when there is no such integration device.
   */
  readonly device: (deviceId: string) => Promise<EditedDevice | undefined>;
};

/**
 * Builds the resolver the pairing engine finds each flow's runner with.
 *
 * @param options - What it reads.
 * @returns The resolver.
 */
export function createPairingResolver(options: PairingResolverOptions): PairingResolver {
  const { accounts, secretsKey } = options;

  /**
   * A loaded vendor.
   *
   * @param vendorId - Which.
   * @returns It.
   * @throws {NotFoundError} When it is not loaded.
   */
  const vendorOf = (vendorId: string): LoadedVendor => {
    const vendor = options.vendors().find((each) => each.manifest.id === vendorId);

    if (vendor === undefined) {
      throw new NotFoundError('No loaded integration has that id', { details: { vendorId } });
    }

    return vendor;
  };

  /**
   * What a connection's runner works with.
   *
   * @param vendor - The vendor.
   * @param connection - The connection.
   * @returns The context.
   * @throws {NotFoundError} While discovery is not built yet.
   */
  const contextOf = (vendor: LoadedVendor, connection: LoadedConnection): ConnectionContext => {
    const discovery = options.discovery();

    if (discovery === undefined) {
      throw new NotFoundError('The hub is still starting: try again in a moment');
    }

    return { vendor, connection, discovery, secretsKey };
  };

  /**
   * What recognises a device through a connection, by its kind.
   *
   * @param vendor - The vendor.
   * @param connection - The connection.
   * @param onRecognised - What the flow's owner makes of what is recognised.
   * @param externalId - A service device's own id, when it is being changed.
   * @returns The runner.
   * @throws {ValidationError} For a connection whose devices are not paired here.
   */
  const recognitionOf = (
    vendor: LoadedVendor,
    connection: LoadedConnection,
    onRecognised: (context: ConnectionContext) => OnRecognised,
    externalId?: string,
  ): PairingRunner => {
    switch (connection.file.kind) {
      case 'device': {
        const context = contextOf(vendor, connection);

        return deviceRunner(context, onRecognised(context));
      }

      case 'gateway': {
        const context = contextOf(vendor, connection);

        return gatewayRunner(context, onRecognised(context));
      }

      case 'service': {
        const context = contextOf(vendor, connection);

        return serviceRunner(context, onRecognised(context), externalId);
      }

      case 'cloud': {
        throw new ValidationError('A device of an account is reached by signing in to it again', {
          details: { connectionId: connection.file.id },
        });
      }

      case 'broker': {
        return refuseBroker(connection);
      }
    }
  };

  /**
   * Fills first the fields the owner chose to take from an account.
   *
   * @param runner - The runner.
   * @param vendor - The vendor.
   * @param connection - The connection whose fields they are.
   * @param fromAccount - Field key to account id.
   * @returns The runner that fills them.
   * @throws {ValidationError} When a field is not one the connection takes from an account.
   * @throws {NotFoundError} When the account is not there.
   */
  const filling = async (
    runner: PairingRunner,
    vendor: LoadedVendor,
    connection: LoadedConnection,
    fromAccount: Readonly<Record<string, string>>,
  ): Promise<PairingRunner> => {
    const fields = await Promise.all(
      Object.entries(fromAccount).map(async ([key, accountId]) => {
        const field: SetupField | undefined = connection.fields.find((each) => each.key === key);

        if (field?.fromAccount !== true) {
          throw new ValidationError(`${key} is not a field this connection takes from an account`, {
            details: { connectionId: connection.file.id, field: key },
          });
        }

        const fill = await accounts.filler(vendor.manifest.id, accountId);

        return {
          field,

          /**
           * Asks the account for the field.
           *
           * @param signal - Ends the question.
           * @returns The value, or null.
           */
          fill: async (signal: AbortSignal) =>
            fill({ connectionId: connection.file.id, field }, signal),
        };
      }),
    );

    return fillingFromAccount(runner, fields, secretsKey);
  };

  return async (target: PairingOwner, fromAccount): Promise<PairingRunner> => {
    switch (target.owner) {
      case 'account': {
        return accounts.runner(target.vendorId);
      }

      case 'connection': {
        const vendor = vendorOf(target.vendorId);
        const connection = vendor.connections.find((each) => each.file.id === target.connectionId);

        if (connection === undefined) {
          throw new NotFoundError('The integration has no such connection', {
            details: { vendorId: target.vendorId, connectionId: target.connectionId },
          });
        }

        if (!connection.file.isAddable) {
          throw new ValidationError("This connection's devices arrive by themselves", {
            details: { connectionId: connection.file.id },
          });
        }

        const runner =
          connection.file.kind === 'cloud'
            ? cloudRunner(accounts, target.vendorId)
            : recognitionOf(vendor, connection, candidatesOf);

        return filling(runner, vendor, connection, fromAccount);
      }

      case 'edit': {
        const device = await options.device(target.deviceId);

        if (device === undefined) {
          throw new NotFoundError('No integration device has that id', {
            details: { deviceId: target.deviceId },
          });
        }

        const [vendorId = '', driverId = ''] = device.kind.split('/');
        const vendor = vendorOf(vendorId);
        // One added before connections were kept: the connection that reaches its driver.
        const connection = vendor.connections.find((each) =>
          device.connectionId === null
            ? each.driverIds.includes(driverId)
            : each.file.id === device.connectionId,
        );

        if (connection === undefined) {
          throw new NotFoundError("The device's connection is not loaded", {
            details: { deviceId: device.deviceId, connectionId: device.connectionId },
          });
        }

        const runner = recognitionOf(
          vendor,
          connection,
          () =>
            editCheckOf(
              device,
              connection.fields.flatMap((field) => (field.fromAccount === true ? [field.key] : [])),
            ),
          device.externalId ?? undefined,
        );

        return filling(runner, vendor, connection, fromAccount);
      }
    }
  };
}
