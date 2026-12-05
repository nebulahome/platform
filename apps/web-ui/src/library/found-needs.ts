/**
 * Whether a device the hub found on the network can be added as it is (the Found tab's Add all,
 * and its Adopt going straight to Details), or still lacks something its connection or its driver
 * needs: then it goes through the wizard's Fields and recognition like a typed address.
 */
import {
  isFieldShown,
  type DiscoveredDevice,
  type IntegrationVendorView,
  type JsonObject,
  type SetupGroup,
} from '@nebulahome/contracts';

import { initialDraft, toValues } from '@/library/setup-values';

/** A group that asks nothing. */
const EMPTY_GROUP: SetupGroup = { constants: {}, fields: [] };

/**
 * A group without the fields discovery already filled, nor those its answers rule out: an
 * inverter found on its Modbus port is not asked for its dongle's password.
 *
 * @param group - What is declared.
 * @param filled - What discovery found, in the connection's terms.
 * @returns The group, asking only for the rest.
 */
function leftToAsk(group: SetupGroup, filled: JsonObject): SetupGroup {
  return {
    ...group,
    fields: group.fields.filter(
      (field) =>
        !(field.key in filled) &&
        (field.shownWhen === undefined ||
          !(field.shownWhen.key in filled) ||
          isFieldShown(group, field, filled)),
    ),
  };
}

/**
 * Whether a found device cannot be added as it is: it says it has a password, or its connection
 * or its driver asks for something required that discovery did not fill and that has no default.
 *
 * @param device - The device found.
 * @param vendor - Its vendor.
 * @returns True when it has to go through Fields first.
 */
export function needsFields(device: DiscoveredDevice, vendor: IntegrationVendorView): boolean {
  const connection = vendor.connections.find((each) => each.id === device.connectionId);
  const driver = vendor.drivers.find((each) => each.id === device.kind);
  const groups = [
    leftToAsk(
      // The API stores the connection's constants itself; only the fields are asked.
      connection === undefined ? EMPTY_GROUP : { constants: {}, fields: connection.fields },
      device.transportConfig,
    ),
    driver?.options ?? EMPTY_GROUP,
  ];

  return (
    device.notes.includes('password') ||
    groups.some(
      (group) => Object.keys(toValues(group, initialDraft(group), 'complete').errors).length > 0,
    )
  );
}
