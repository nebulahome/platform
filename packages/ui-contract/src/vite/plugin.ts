/**
 * The Vite plugin that builds an extension's interface - a package's, an integration's cards -
 * the same way for both SDKs:
 *
 * - one entry generated from the parts the SDK names ({@link uiEntryCode}), one chunk per
 *   component and per translation catalogue;
 * - React read from the interface, never bundled ({@link sharedModuleCode});
 * - the stylesheet in one `index.css`, scoped to the extension's own elements ({@link scopeCss});
 * - what each catalogue lacks of the strings the code says reported, never refused.
 *
 * What the extension is and where its parts are is the SDK's to say, in `prepare`, which also
 * says when a build is not the interface's (a package's server) and the plugin stays out of it.
 */
import path from 'node:path';

import type { ConfigEnv, Plugin, UserConfig } from 'vite';

import { scopeOf, type ExtensionSource } from '../scope.js';

import {
  catalogueCoverage,
  findCatalogues,
  namedCatalogues,
  readCatalogue,
  type Catalogue,
} from './catalogues.js';
import { uiEntryCode, type UiEntryParts } from './entry.js';
import { scopeCss } from './scope-css.js';
import { isSharedModule, SHARED_PREFIX, sharedModuleCode } from './shared-modules.js';

/** What the SDK says of the interface it builds. */
export type UiBuild = {
  /** Whose interface it is: its stylesheet is scoped to it. */
  readonly source: ExtensionSource;

  /** Where the interface is written. */
  readonly outDir: string;

  /** The folder whose `locales` holds the translation catalogues. */
  readonly catalogueDirectory: string;

  /** The entry's parts. */
  readonly entry: UiEntryParts;
};

/**
 * Says what a build of the interface builds, once the config is read.
 *
 * @param root - The project's folder.
 * @param env - Which build.
 * @returns The interface's build, or undefined when this build is not the interface's.
 */
export type PrepareUiBuild = (root: string, env: ConfigEnv) => Promise<UiBuild | undefined>;

/** The interface's generated entry. */
const UI_ENTRY = 'virtual:nebulahome/ui';

/**
 * A string the extension's code says, as `t('clients.title', …)`: a literal key, the way the
 * catalogues can be checked against it.
 */
const SAID_KEY = /\bt\(\s*(['"`])([\w.-]+)\1\s*,/g;

/**
 * Code with its comments taken out: block comments, and line comments that start a line or
 * follow a space (so `http://` inside a string is left alone).
 *
 * @param code - A module's code.
 * @returns The same code without comments.
 */
export function withoutComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
}

/** The extension's own modules, which say its strings: not its dependencies. */
const OWN_MODULE = /^(?!.*[\\/]node_modules[\\/]).*\.[cm]?[jt]sx?$/;

/** What the plugin knows once the SDK said what it builds. */
type State = {
  readonly build: UiBuild;

  /** The catalogues, by language. */
  readonly catalogues: readonly Catalogue[];

  /** The keys the extension's code says, gathered as it is built. */
  readonly said: Set<string>;
};

/**
 * The Vite config of an interface's build.
 *
 * @param outDir - Where it is written.
 * @returns The config.
 */
function uiConfig(outDir: string): UserConfig {
  return {
    base: './',
    // A release is a production build whatever the environment says: React's production
    // runtime, which the interface lends, and its dependencies' production code.
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    oxc: { jsx: { development: false } },
    build: {
      outDir,
      emptyOutDir: true,
      cssCodeSplit: false,
      modulePreload: false,
      sourcemap: false,
      rolldownOptions: {
        input: { index: UI_ENTRY },
        preserveEntrySignatures: 'strict',
        output: {
          entryFileNames: 'index.js',
          chunkFileNames: 'chunks/[name]-[hash].js',

          /**
           * Names the stylesheet as the platform reads it, and any other asset by its hash.
           *
           * @param asset - The asset.
           * @returns Its file name.
           */
          assetFileNames: (asset) =>
            asset.names.some((name) => name.endsWith('.css'))
              ? 'index.css'
              : 'assets/[name]-[hash][extname]',
        },
      },
    },
  };
}

/**
 * The plugin that builds an extension's interface.
 *
 * @param name - The plugin's name, the SDK's own.
 * @param prepare - Says what the build builds; undefined keeps the plugin out of it.
 * @returns The plugin.
 */
export function uiPlugin(name: string, prepare: PrepareUiBuild): Plugin {
  let state: State | undefined;

  return {
    name,
    apply: 'build',
    // Before Vite's own resolver: React must be read from the interface, whichever plugin or
    // dependency imports it, never resolved to a copy in node_modules and bundled.
    enforce: 'pre',

    /**
     * Asks the SDK what is built, and sets up the interface's build.
     *
     * @param config - The config as written.
     * @param env - Which build.
     * @returns What the build needs; nothing when it is not the interface's.
     */
    async config(config, env) {
      const build = await prepare(path.resolve(config.root ?? '.'), env);

      if (build === undefined) {
        state = undefined;

        return null;
      }

      state = {
        build,
        catalogues: namedCatalogues(await findCatalogues(build.catalogueDirectory)),
        said: new Set(),
      };

      return uiConfig(build.outDir);
    },

    /**
     * Resolves the entry and the shared modules.
     *
     * @param source - What is imported.
     * @returns The resolved id, or null for the bundler to resolve.
     */
    resolveId(source) {
      if (state === undefined) {
        return null;
      }

      if (source === UI_ENTRY) {
        return `\0${UI_ENTRY}`;
      }

      return isSharedModule(source) ? `${SHARED_PREFIX}${source}` : null;
    },

    /**
     * Loads the entry and the shared modules.
     *
     * @param id - The module.
     * @returns Its code, or null for the bundler to load.
     */
    load(id) {
      if (state === undefined) {
        return null;
      }

      if (id === `\0${UI_ENTRY}`) {
        return uiEntryCode(state.build.entry, state.catalogues);
      }

      return id.startsWith(SHARED_PREFIX) ? sharedModuleCode(id.slice(SHARED_PREFIX.length)) : null;
    },

    /**
     * Notes the keys the extension's own code says, for the catalogues' report.
     *
     * @param code - The module's code.
     * @param id - The module.
     * @returns Null: the code is left as it is.
     */
    transform(code, id) {
      if (state !== undefined && OWN_MODULE.test(id)) {
        // A doc comment's example (`t('clients.title', …)`) is not a string the code says.
        for (const match of withoutComments(code).matchAll(SAID_KEY)) {
          state.said.add(match[2] ?? '');
        }
      }

      return null;
    },

    /**
     * Says, per catalogue, the strings it lacks and the keys no string uses: English stands in
     * for the first, and the second are left over from strings that changed.
     */
    async closeBundle() {
      if (state === undefined) {
        return;
      }

      for (const catalogue of state.catalogues) {
        // eslint-disable-next-line no-await-in-loop -- a catalogue per language, read once
        const { keys } = await readCatalogue(catalogue.file);
        const { missing, unknown } = catalogueCoverage(state.said, keys);
        const file = `locales/${catalogue.language}.json`;

        if (missing.length > 0) {
          this.warn(
            `${file}: ${String(missing.length)} of ${String(state.said.size)} strings are said in English (${missing.join(', ')})`,
          );
        }

        if (unknown.length > 0) {
          this.warn(`${file}: no string says ${unknown.join(', ')}`);
        }
      }
    },

    generateBundle: {
      order: 'post',

      /**
       * Scopes the stylesheet to the extension's own elements, once Vite has written it.
       *
       * @param options - The output's options.
       * @param bundle - What the build wrote.
       */
      handler(options, bundle) {
        if (state === undefined || options.format !== 'es') {
          return;
        }

        for (const file of Object.values(bundle)) {
          if (file.type === 'asset' && file.fileName.endsWith('.css')) {
            file.source = scopeCss(
              typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source),
              scopeOf(state.build.source),
            );
          }
        }
      },
    },
  };
}
