/**
 * The JSON Schemas of a bundle's files, for an editor: `src/manifest.json` and the others carry a
 * `$schema` pointing at them, and are checked and completed as they are typed.
 *
 * Generated at build from the zod schemas `hub` reads the files with - the same ones `validate`
 * runs - into `schemas/<file>.schema.json`: `manifest`, `settings`, `account`, `connection`,
 * `driver`, `options`, `profile`, `card`, and `modbus-template` for a Modbus driver's template. A JSON Schema says less than zod - a refinement, a
 * check across files - so a file the editor accepts may still be refused by `validate`; never the
 * other way round. The manifest's is the sources': without `version` and `sdk`, which the build
 * writes, and without what the catalogue stamps.
 */
import { z } from 'zod';

import { modbusTemplateSchema } from '@nebulahome/contracts';
import {
  accountDeclarationSchema,
  cardFileSchema,
  connectionFileSchema,
  driverManifestSchema,
  integrationProfileSchema,
  optionsFileSchema,
  settingsFileSchema,
  vendorManifestSchema,
} from '@nebulahome/package-runtime';

/** Each file's schema, by the name its JSON Schema is written under. */
export const BUNDLE_FILE_SCHEMAS = {
  manifest: vendorManifestSchema.omit({
    version: true,
    sdk: true,
    integrity: true,
    signature: true,
  }),
  settings: settingsFileSchema,
  account: accountDeclarationSchema,
  connection: connectionFileSchema,
  driver: driverManifestSchema,
  options: optionsFileSchema,
  profile: integrationProfileSchema,
  card: cardFileSchema,
  'modbus-template': modbusTemplateSchema,
} as const;

/** The names of the files a JSON Schema is written for. */
export type BundleFileName = keyof typeof BUNDLE_FILE_SCHEMAS;

/**
 * A schema with room for the `$schema` property: in its own properties, or in each member's for
 * a file whose grammar is a union (a connection, one member per kind).
 *
 * @param schema - The JSON Schema, or one member of it.
 * @param defs - The `$defs` a member may name, when it is one.
 * @returns The same, `$schema` allowed.
 */
function withSchemaProperty(
  schema: Record<string, unknown>,
  defs: Record<string, Record<string, unknown>> = {},
): Record<string, unknown> {
  const { properties } = schema;
  // A union is `anyOf`, or `oneOf` when keyed: a connection's kinds, and its brokers inside them.
  const union = ['oneOf', 'anyOf'].find((key) => Array.isArray(schema[key]));

  if (union !== undefined) {
    const shared = (schema['$defs'] ?? defs) as Record<string, Record<string, unknown>>;

    return {
      ...schema,
      // Each member in place, since one written once in `$defs` could not allow `$schema`.
      [union]: (schema[union] as Record<string, unknown>[]).map((member) => {
        const ref = member['$ref'];
        const named = typeof ref === 'string' ? shared[ref.replace('#/$defs/', '')] : undefined;

        return withSchemaProperty(named ?? member, shared);
      }),
    };
  }

  return properties !== null && typeof properties === 'object'
    ? {
        ...schema,
        properties: {
          $schema: {
            type: 'string',
            description: 'The JSON Schema an editor checks the file with.',
          },
          ...properties,
        },
      }
    : schema;
}

/**
 * One file's JSON Schema, with room for the `$schema` that points at it.
 *
 * @param name - The file.
 * @returns The JSON Schema.
 */
export function jsonSchemaOf(name: BundleFileName): Record<string, unknown> {
  const json = z.toJSONSchema(BUNDLE_FILE_SCHEMAS[name], {
    io: 'input',
    unrepresentable: 'any',
    // A connection's kinds share their listeners and rules: written once, in `$defs`.
    reused: 'ref',
  }) as Record<string, unknown>;

  return { ...withSchemaProperty(json), title: `NebulaHome integration: ${name}.json` };
}
