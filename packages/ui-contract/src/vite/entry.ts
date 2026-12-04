/**
 * The entry of an extension's interface: the one module the interface imports, which says the
 * contract it was built against and loads each component, and each translation catalogue, from a
 * chunk of its own - so a dashboard with one of its cards loads that card and nothing else.
 *
 * `{ kind: 'nebula.ui', contract, cards, page?, background?, entityViews?, locales }`: a package
 * fills every part from its `nebula.config.ts`; an integration has cards only.
 */
import { UI_CONTRACT_VERSION } from '../host.js';

import type { Catalogue } from './catalogues.js';

/** The parts of an entry, each a JavaScript expression the entry exports as it is. */
export type UiEntryParts = {
  /** Statements before the export: the imports the expressions read. */
  readonly prelude?: readonly string[];

  /** The cards' loaders, by card id: `{ duo: () => import('./cards/duo/card.tsx') }`. */
  readonly cards: string;

  /** The page's loader; none for an extension without a page. */
  readonly page?: string;

  /** The background's loader; none for an extension without one. */
  readonly background?: string;

  /** The entity views' loaders, by entity type; none for an extension without any. */
  readonly entityViews?: string;
};

/**
 * The code of an extension's entry.
 *
 * @param parts - Its components, as expressions.
 * @param catalogues - Its translation catalogues, each loaded from a chunk of its own.
 * @returns The module.
 */
export function uiEntryCode(parts: UiEntryParts, catalogues: readonly Catalogue[]): string {
  /**
   * One property of the export, when it is there.
   *
   * @param name - Its name.
   * @param expression - Its value, or undefined for none.
   * @returns Its line, or none.
   */
  const property = (name: string, expression: string | undefined): string[] =>
    expression === undefined ? [] : [`  ${name}: ${expression},`];

  return [
    ...(parts.prelude ?? []),
    'export default {',
    "  kind: 'nebula.ui',",
    `  contract: ${JSON.stringify(UI_CONTRACT_VERSION)},`,
    ...property('page', parts.page),
    ...property('background', parts.background),
    `  cards: ${parts.cards},`,
    ...property('entityViews', parts.entityViews),
    '  locales: {',
    ...catalogues.map(
      (catalogue) =>
        `    ${JSON.stringify(catalogue.language)}: () => import(${JSON.stringify(catalogue.file.replaceAll('\\', '/'))}),`,
    ),
    '  },',
    '};',
  ].join('\n');
}
