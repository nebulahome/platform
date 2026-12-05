/**
 * The platform's standard fields: what an integration asks with `{ "key": "host", "use": "host" }`
 * instead of spelling out the type, label, pattern and help itself. The platform owns their words,
 * so the interface translates them (`fields.standard.<id>.*`); the integration may add an English
 * `help` and say whether the field is required, nothing else.
 */
import { z } from 'zod';

import {
  setupFieldSchema,
  STANDARD_FIELD_IDS,
  type SetupField,
  type StandardFieldId,
} from './integration-setup.js';

/** The standard fields, by id. The label and help are the English the interface translates. */
export const STANDARD_FIELDS = {
  host: {
    type: 'text',
    label: 'Address',
    help: 'An IP address or a name, with :port when it isn’t the default one.',
    placeholder: '192.168.1.60',
    pattern: '^[A-Za-z0-9.-]+(:[0-9]{1,5})?$',
    patternMessage: 'An IP address or a name, with :port. No http:// and no path.',
    maxLength: 255,
  },
  port: { type: 'number', label: 'Port', isInteger: true, min: 1, max: 65535 },
  username: { type: 'text', label: 'User', maxLength: 128 },
  password: { type: 'secret', label: 'Password', maxLength: 512 },
  token: { type: 'secret', label: 'Token', maxLength: 512 },
  apiKey: { type: 'secret', label: 'API key', maxLength: 512 },
  serial: { type: 'text', label: 'Serial number', maxLength: 64 },
  unitId: { type: 'number', label: 'Unit id', isInteger: true, min: 1, max: 247 },
  latitude: { type: 'number', label: 'Latitude', min: -90, max: 90 },
  longitude: { type: 'number', label: 'Longitude', min: -180, max: 180 },
} as const satisfies Record<
  StandardFieldId,
  Partial<SetupField> & { type: SetupField['type']; label: string }
>;

/** A field that names a standard field: its key, and only what the integration may add. */
export const standardFieldRefSchema = z.strictObject({
  key: z.string().regex(/^[a-z][A-Za-z0-9]{0,63}$/u, 'Must be a camelCase identifier'),
  use: z.enum(STANDARD_FIELD_IDS),
  help: z.string().max(256).optional(),
  isRequired: z.boolean().optional(),
  fromAccount: z.boolean().optional(),
});

/** A field that names a standard field. */
export type StandardFieldRef = z.output<typeof standardFieldRefSchema>;

/**
 * A field as an integration may write it: spelled out, or a standard one by `use`. A spelled-out
 * field may not name a standard one: that would override the platform's type and pattern.
 */
export const declaredFieldSchema = z.union([
  standardFieldRefSchema,
  setupFieldSchema.refine((field) => field.use === undefined, {
    message: 'A field with `use` gives only key, use, help, isRequired and fromAccount',
    path: ['use'],
  }),
]);

/** A field as an integration may write it. */
export type DeclaredField = z.output<typeof declaredFieldSchema>;

/**
 * Turns a declared field into the field a form draws: a standard one gets the platform's type,
 * label, pattern and help, with the integration's help (when it gave one) in place of the
 * platform's.
 *
 * @param field - The field as declared.
 * @returns The field, spelled out.
 */
export function resolveField(field: DeclaredField): SetupField {
  // A spelled-out field has a type; a reference to a standard one never does.
  if ('type' in field) {
    return field;
  }

  const base = STANDARD_FIELDS[field.use];

  return setupFieldSchema.parse({
    ...base,
    key: field.key,
    use: field.use,
    ...(field.help === undefined ? {} : { help: field.help }),
    isRequired: field.isRequired ?? false,
    ...(field.fromAccount === undefined ? {} : { fromAccount: field.fromAccount }),
  });
}
