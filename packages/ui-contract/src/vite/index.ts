/**
 * The browser build core both SDKs build an extension's interface with: in Node, at build time.
 */
export {
  CATALOGUE_LIMIT,
  catalogueCoverage,
  catalogueProblems,
  findCatalogues,
  LOCALES_FOLDER,
  namedCatalogues,
  readCatalogue,
  type Catalogue,
} from './catalogues.js';
export { uiEntryCode, type UiEntryParts } from './entry.js';
export { uiPlugin, type PrepareUiBuild, type UiBuild } from './plugin.js';
export { scopeCss } from './scope-css.js';
export {
  isSharedModule,
  SHARED_MODULES,
  SHARED_PREFIX,
  sharedModuleCode,
} from './shared-modules.js';
