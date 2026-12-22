/**
 * The aliases on sample data in a whole window (`pnpm preview:alias`, development only): what the
 * gallery frames, at the size the app shows it, and one alias of every type the contracts have,
 * with all of its values (`#/aliases/<type>`). Without a house nothing answers a save or a test.
 */
import type { QueryClient } from '@tanstack/react-query';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

import {
  ALIAS_TYPES,
  aliasStoredValues,
  aliasTypeParts,
  defaultAliasPart,
  entityIdSchema,
  type AliasPartDef,
  type AliasParts,
  type AliasTypeDef,
  type AliasView,
  type CapabilityName,
  type EntityView,
} from '@nebulahome/contracts';
import { Toaster } from '@nebulahome/ui';

import { applyLanguage } from '@/i18n/language';
import { typeLabel } from '@/library/alias-model';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import {
  anAlias,
  detailOf,
  listItemOf,
  SAMPLE_ALIASES,
  SAMPLE_ENTITIES,
  sampleAliasCache,
  signIn,
} from '@/testing/alias-samples';
import { anEntity } from '@/testing/fixtures';

import { AliasPages } from './gallery-aliases';

import './styles/globals.css';

signIn([
  'alias:read',
  'alias:write',
  'automation:read',
  'automation:write',
  'scene:read',
  'entity:read',
  'entity:control',
  'history:read',
]);

/**
 * Something a value could be.
 *
 * @param def - The value.
 * @returns It.
 */
function sampleValue(def: AliasPartDef): unknown {
  switch (def.kind) {
    case 'number': {
      return ((def.bounds?.min ?? 0) + (def.bounds?.max ?? 60)) / 2;
    }
    case 'boolean': {
      return true;
    }
    case 'enum': {
      return def.values?.[0] ?? 'quiet';
    }
    case 'color': {
      return { hue: 260, saturation: 70 };
    }
    case 'text': {
      return (
        { time_of_day: '07:30', date: '2026-12-24', datetime: '2026-12-24T07:30' }[
          def.capability as string
        ] ?? def.label
      );
    }
    default: {
      return null;
    }
  }
}

/**
 * An alias of a type, with every value it may have, and the entity it is.
 *
 * @param type - The type.
 * @returns Both.
 */
function ofType(type: AliasTypeDef): { readonly alias: AliasView; readonly entity: EntityView } {
  const defs = aliasTypeParts(type);
  const entityId = entityIdSchema.parse(`alias.every_${type.id}`);
  const state: Record<string, Record<string, unknown>> = {};

  for (const def of defs) {
    const value = sampleValue(def);
    const [field] = def.fields;
    const holder = (state[def.capability] ??= {});

    if (typeof value === 'object') {
      Object.assign(holder, value);
    } else if (field !== undefined) {
      holder[field] = value;
    }
  }

  const parts: AliasParts = Object.fromEntries(
    defs.map((def) => [
      def.key,
      defaultAliasPart(def) ?? { from: 'entity' as const, entity: 'camera.hall' as never },
    ]),
  );

  return {
    alias: anAlias({
      id: type.id,
      entityId,
      name: `Every ${typeLabel(type).toLowerCase()}`,
      behavesAs: type.id,
      parts,
      values: aliasStoredValues(defs, parts, {}),
    }),
    entity: anEntity({
      entityId,
      name: `Every ${typeLabel(type).toLowerCase()}`,
      domain: type.domain,
      capabilities: Object.keys(state).map((capability) => ({
        capability: capability as CapabilityName,
        params: {},
      })),
      state: state as EntityView['state'],
    }),
  };
}

/**
 * The sample house, with an alias of every type in it.
 *
 * @returns The cache.
 */
function everyType(): QueryClient {
  const cache = sampleAliasCache(false);
  const every = ALIAS_TYPES.filter((type) => type.id !== 'custom').map(ofType);

  cache.setQueryData(
    LIBRARY_QUERY_KEYS.aliases,
    [...SAMPLE_ALIASES, ...every.map((each) => each.alias)].map(listItemOf),
  );
  cache.setQueryData(LIBRARY_QUERY_KEYS.entities, [
    ...SAMPLE_ENTITIES,
    ...every.map((each) => each.entity),
  ]);

  for (const { alias } of every) {
    cache.setQueryData([...LIBRARY_QUERY_KEYS.aliases, alias.id], detailOf(alias));
  }

  return cache;
}

const HOUSE = everyType();

/**
 * The page, in the language the address asks for.
 *
 * @returns The page.
 */
function AliasLab() {
  const language = window.location.search.includes('lang=it') ? 'it' : 'en';

  useEffect(() => {
    void applyLanguage(language);
  }, [language]);

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas">
      <AliasPages at={window.location.hash.slice(1) || '/aliases'} cache={HOUSE} />
      <Toaster />
    </div>
  );
}

const root = document.getElementById('root');

if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <AliasLab />
    </StrictMode>,
  );
}
