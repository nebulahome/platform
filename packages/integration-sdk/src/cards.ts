/**
 * The browser build of an integration's cards (ROOT PLAN_INTEGRATIONS_V2.md §5.1, §5.11):
 * `src/cards/<id>/card.tsx` into `dist/<vendor>/ui/` - `index.js`, `chunks/*.js`, `index.css` -
 * the same shape as a package's interface, built by the same core (`uiPlugin`): one chunk per card
 * and per catalogue of `src/locales/`, React read from the interface, the stylesheet scoped to
 * `integration:<vendor>`.
 *
 * The author has no Vite config: the SDK runs Vite itself, with Tailwind, and resolves what a card
 * imports of the SDK - `/ui`, `/components`, `/styles.css` - and of Tailwind to the SDK's own
 * copies, so a card is built against the SDK that builds it and the author installs nothing else.
 */
import { createRequire } from 'node:module';
import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import { build, type Alias, type Plugin } from 'vite';

import type { VendorDeclaration } from '@nebulahome/package-runtime';
import { uiPlugin } from '@nebulahome/ui-contract/vite';

import { CARD_COMPONENT } from './check.js';
import { IntegrationError, type IntegrationProject } from './project.js';

/** Where the cards' interface is written, in the vendor's folder. */
export const UI_DIRECTORY = 'ui';

/** What a card may not import: a package's SDK, and the tests' helpers. */
const REFUSED = /^@nebulahome\/(?:package-sdk(?:\/|$)|integration-sdk\/testing(?:\/|$))/u;

const require = createRequire(import.meta.url);

/** The SDK's folder: this module is in its `src/` or its `dist/`. */
const SDK_ROOT = path.dirname(require.resolve('@nebulahome/integration-sdk/package.json'));

/** Whether this is the SDK's sources, as its own tests run it, rather than its build. */
const FROM_SOURCES = import.meta.url.endsWith('.ts');

/**
 * What a card's imports of the SDK and of Tailwind resolve to: this copy's own files.
 *
 * @returns The aliases.
 */
function aliases(): Alias[] {
  /**
   * One of the SDK's files.
   *
   * @param built - Its path in the build.
   * @param source - Its path in the sources.
   * @returns Its absolute path in this copy.
   */
  const own = (built: string, source: string): string =>
    path.join(SDK_ROOT, FROM_SOURCES ? source : built);

  return [
    { find: '@nebulahome/integration-sdk/ui', replacement: own('dist/ui.js', 'src/ui.ts') },
    {
      find: '@nebulahome/integration-sdk/components',
      replacement: own('dist/components.js', 'src/components.ts'),
    },
    {
      find: '@nebulahome/integration-sdk/styles.css',
      replacement: own('dist/styles.css', 'src/styles.css'),
    },
    // A dependency of the SDK, which a package manager does not lend the author's own files.
    {
      find: /^tailwindcss\//u,
      replacement: `${path.dirname(require.resolve('tailwindcss/package.json'))}/`,
    },
  ];
}

/**
 * Refuses what a card must not import.
 *
 * @returns The plugin.
 */
function refusedImports(): Plugin {
  return {
    name: 'nebulahome:card-imports',
    enforce: 'pre',

    /**
     * Refuses a package's SDK and the tests' helpers.
     *
     * @param source - What is imported.
     * @param importer - Who imports it.
     * @returns Null: what is not refused is resolved as usual.
     */
    resolveId(source, importer) {
      if (REFUSED.test(source)) {
        this.error(
          `${source} is not for a card (in ${importer ?? 'a card'}): a card is written with @nebulahome/integration-sdk/ui and /components`,
        );
      }

      return null;
    },
  };
}

/**
 * Builds the cards' interface into `dist/<vendor>/ui/`; nothing when the vendor has no cards.
 *
 * @param project - The project.
 * @param declaration - What the sources declare.
 * @returns Once written.
 * @throws {IntegrationError} When a card does not build, or imports what it must not.
 */
export async function buildCards(
  project: IntegrationProject,
  declaration: VendorDeclaration,
): Promise<void> {
  if (declaration.cards.length === 0) {
    return;
  }

  const loaders = declaration.cards.map(({ file, directory }) => {
    const component = JSON.stringify(path.join(directory, CARD_COMPONENT).replaceAll('\\', '/'));

    // The interface is handed the component, as a package's card loader hands it.
    return `${JSON.stringify(file.id)}: () => import(${component}).then((module) => module.default)`;
  });

  try {
    await build({
      root: project.root,
      // The author's own Vite config, .env files and public folder are no part of a release.
      configFile: false,
      envDir: false,
      publicDir: false,
      logLevel: 'warn',
      mode: 'production',
      resolve: { alias: aliases() },
      plugins: [
        refusedImports(),
        tailwindcss(),
        uiPlugin('nebulahome:integration-cards', () =>
          Promise.resolve({
            source: { kind: 'integration', id: project.vendorId },
            outDir: path.join(project.outputDirectory, UI_DIRECTORY),
            catalogueDirectory: project.sourceDirectory,
            entry: { cards: `{ ${loaders.join(', ')} }` },
          }),
        ),
      ],
    });
  } catch (error: unknown) {
    throw new IntegrationError([
      `The cards do not build: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
}
