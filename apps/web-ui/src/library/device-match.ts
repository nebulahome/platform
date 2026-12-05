/**
 * Which devices a `device` option lets be chosen: one test for the Add card picker, a card's
 * settings and the device field the interface lends to extensions, so all three agree.
 */
import type { DeviceView, SetupField } from '@nebulahome/contracts';

/** What a `device` field asks of a device; a filter left out asks nothing. */
export type DeviceFilter = {
  /** Only devices of this vendor. */
  readonly vendor?: string | undefined;

  /** Only devices of these drivers, by id. */
  readonly drivers?: readonly string[] | undefined;

  /** Only devices of these models. */
  readonly models?: readonly string[] | undefined;
};

/** A `device` field of a card's options. */
export type DeviceOptionField = Extract<SetupField, { type: 'device' }>;

/**
 * Whether a device is one a `device` field lets be chosen.
 *
 * @param device - The device.
 * @param filter - The field's vendor, drivers and models.
 * @returns True when it passes every filter the field sets.
 */
export function deviceMatches(
  device: Pick<DeviceView, 'vendorId' | 'driverId' | 'model'>,
  filter: DeviceFilter,
): boolean {
  return (
    (filter.vendor === undefined || device.vendorId === filter.vendor) &&
    (filter.drivers?.includes(device.driverId) ?? true) &&
    (filter.models === undefined || (device.model !== null && filter.models.includes(device.model)))
  );
}

/**
 * An integration card's options with the `vendor` its `device` fields leave out filled in: in an
 * integration's card it is the integration itself (§5.11).
 *
 * @param fields - The options, as the card declares them.
 * @param vendorId - The integration whose card it is.
 * @returns The options, each `device` field naming its vendor.
 */
export function withCardVendor(fields: readonly SetupField[], vendorId: string): SetupField[] {
  return fields.map((field) =>
    field.type === 'device' && field.vendor === undefined ? { ...field, vendor: vendorId } : field,
  );
}

/**
 * The `device` field a card is about: its first required one, else its first.
 *
 * @param fields - The card's options.
 * @returns The field, or undefined when the card asks for no device.
 */
export function deviceFieldOf(fields: readonly SetupField[]): DeviceOptionField | undefined {
  const asked = fields.filter((field): field is DeviceOptionField => field.type === 'device');

  return asked.find((field) => field.isRequired) ?? asked[0];
}
