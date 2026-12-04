/**
 * `nebula()`: the Vite plugins that build a package's two halves (PACKAGES_DOCS.md 8.1).
 *
 * - **The interface** (`vite build`): built by the interface contract's build core
 *   (`uiPlugin`), from an entry that reads the components bound in `nebula.config.ts` - one chunk
 *   per component and per translation catalogue, React read from the interface, the stylesheet
 *   scoped to `package:<id>` - into `<outDir>/ui/`.
 * - **The server** (`vite build --ssr`): the config's `server` module with every dependency inside
 *   it, for Node 22, into one `<outDir>/server/index.js`. The config's loaders are emptied there,
 *   and an import of `/ui` or `/components` refused: the interface is never part of the server.
 *
 * The manifest and the rest of a release are `buildPackage`'s, which runs both builds.
 */
import path from 'node:path';

import type { Plugin } from 'vite';

import { uiPlugin, type PrepareUiBuild } from '@nebulahome/ui-contract/vite';

import { isRecord } from '../generate/fields.js';

import { loadPackage } from './load.js';

/** What `nebula()` takes. */
export type NebulaOptions = {
  /** The package's declaration, relative to the root: `nebula.config.ts` when not said. */
  readonly config?: string;

  /** Where the release is staged: `dist` when not said. */
  readonly outDir?: string;
};

/** The plugin's name, by which `buildPackage` finds it among a config's plugins. */
export const PLUGIN_NAME = 'nebulahome:package';

/** An import of a module, as the config's loaders are written: `import('./card.js')`. */
const DYNAMIC_IMPORT = /\bimport\(\s*(['"`])[^'"`]+\1\s*\)/g;

/** The SDK's entry points that belong to the interface. */
const INTERFACE_ENTRIES = ['@nebulahome/package-sdk/ui', '@nebulahome/package-sdk/components'];

/**
 * The package's id, as its declaration says it.
 *
 * @param definition - `nebula.config.ts`'s default export.
 * @returns The id; `package` for a declaration without one, which the check refuses anyway.
 */
function packageIdOf(definition: unknown): string {
  return isRecord(definition) && typeof definition['id'] === 'string'
    ? definition['id']
    : 'package';
}

/**
 * The plugins that build a package's interface and server: the server's, by which `buildPackage`
 * finds the options, and the interface's.
 *
 * @param options - Where its config is, and where the release goes.
 * @returns The plugins, for `plugins: [react(), tailwindcss(), nebula()]`.
 */
export function nebula(options: NebulaOptions = {}): Plugin[] {
  /** The config's path, once the server's build has read it. */
  let serverConfigPath: string | undefined;

  const server: Plugin = {
    name: PLUGIN_NAME,
    apply: 'build',
    enforce: 'pre',
    api: { options },

    /**
     * Sets up the server's build; leaves the interface's to its own plugin.
     *
     * @param config - The config as written.
     * @param env - Which build.
     * @returns What the server's build needs; nothing for the interface's.
     */
    async config(config, env) {
      serverConfigPath = undefined;

      if (env.isSsrBuild !== true) {
        return null;
      }

      const root = path.resolve(config.root ?? '.');
      const outDir = path.resolve(root, options.outDir ?? 'dist');
      const { definition, configPath } = await loadPackage(
        root,
        options.config ?? 'nebula.config.ts',
      );
      const entry =
        isRecord(definition) && typeof definition['server'] === 'string'
          ? path.resolve(root, definition['server'])
          : undefined;

      if (entry === undefined) {
        throw new Error('The package declares no server, so there is no server to build');
      }

      serverConfigPath = configPath;

      return {
        build: {
          outDir: path.join(outDir, 'server'),
          emptyOutDir: true,
          target: 'node22',
          ssr: entry,
          minify: false,
          sourcemap: false,
          rolldownOptions: {
            input: entry,
            output: { entryFileNames: 'index.js', format: 'esm', codeSplitting: false },
          },
        },
        ssr: { noExternal: true, target: 'node' },
      };
    },

    /**
     * Refuses the interface in the server.
     *
     * @param source - What is imported.
     * @param importer - What imports it.
     * @returns Null, for the bundler to resolve.
     */
    resolveId(source, importer) {
      if (serverConfigPath !== undefined && INTERFACE_ENTRIES.includes(source)) {
        this.error(
          `${importer ?? 'The server'} imports ${source}: the interface is never part of the server`,
        );
      }

      return null;
    },

    /**
     * Empties the config's loaders in the server: they load components the server never draws.
     *
     * @param code - The module's code.
     * @param id - The module.
     * @returns The code without them, or null to leave it.
     */
    transform(code, id) {
      if (serverConfigPath === undefined || path.resolve(id) !== serverConfigPath) {
        return null;
      }

      return { code: code.replace(DYNAMIC_IMPORT, 'Promise.resolve(undefined)'), map: null };
    },
  };

  /**
   * Says what the interface's build builds: the components the config binds, its catalogues.
   *
   * @param root - The package's folder.
   * @param env - Which build.
   * @returns The interface's build; nothing for the server's.
   */
  const prepareUi: PrepareUiBuild = async (root, env) => {
    if (env.isSsrBuild === true) {
      return undefined;
    }

    const { definition, configPath } = await loadPackage(
      root,
      options.config ?? 'nebula.config.ts',
    );

    return {
      source: { kind: 'package', id: packageIdOf(definition) },
      outDir: path.join(path.resolve(root, options.outDir ?? 'dist'), 'ui'),
      catalogueDirectory: path.dirname(configPath),
      entry: {
        prelude: [
          `import definition from ${JSON.stringify(configPath.replaceAll('\\', '/'))};`,
          'const ui = definition.ui ?? {};',
        ],
        page: 'ui.page?.component',
        background: 'ui.background?.component',
        cards: 'ui.cards ?? {}',
        entityViews: 'ui.entityViews ?? {}',
      },
    };
  };

  return [server, uiPlugin(`${PLUGIN_NAME}-ui`, prepareUi)];
}
