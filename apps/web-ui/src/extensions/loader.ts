/**
 * Loads what an extension adds to the interface - a package's page, background, cards and entity
 * views, an integration's cards - from the build installed: its entry, its components and its
 * stylesheet (PACKAGES_DOCS.md 6.1, ROOT PLAN_INTEGRATIONS_V2.md §5.11).
 *
 * The entry is what the SDK's build generates - `{ kind: 'nebula.ui', contract, page, background,
 * cards, entityViews, locales }`, an integration's with its cards and locales only, each component
 * behind a loader of its own chunk, the contract the one its forwarders were written against - so a
 * dashboard with one of an extension's cards loads that card and nothing else of it. Loaded when
 * something of the extension is first drawn, and kept: every card of it on a dashboard shares one
 * import. The build is in the address, so an update is a new address - loaded fresh, its
 * stylesheet put in place of the old one - while the old module stays in memory until the next
 * reload, where it does nothing.
 */
import type { ComponentType } from 'react';

import type { IntegrationVendorView, SupportedLocale } from '@nebulahome/contracts';
import { scopeOf, UI_CONTRACT_VERSION, type ExtensionSource } from '@nebulahome/ui-contract';

import { extensionFileUrl } from '@/extensions/api';
import { importModule } from '@/extensions/import-module';
import { addCatalogueSource, type CatalogueTree } from '@/i18n/language';
import { translate } from '@/i18n/messages';

/** What loading an extension's interface needs of it. */
export type LoadableExtension = ExtensionSource & {
  /** The build installed: in every address, so another build is loaded fresh. */
  readonly build: string;

  /** Its entry and stylesheet, as files of the build; null for one that adds nothing. */
  readonly ui: { readonly entry: string; readonly styles?: string | undefined } | null;
};

/** Where an integration's build puts its cards' entry and stylesheet: always the same files. */
const INTEGRATION_UI = { entry: 'ui/index.js', styles: 'ui/index.css' } as const;

/**
 * An integration, as its cards are loaded.
 *
 * @param vendor - The integration, as the catalogue lists it.
 * @returns What the loader reads; `ui` null for one without cards.
 */
export function integrationExtensionOf(
  vendor: Pick<IntegrationVendorView, 'id' | 'ui'>,
): LoadableExtension {
  return {
    kind: 'integration',
    id: vendor.id,
    build: vendor.ui?.build ?? '',
    ui: vendor.ui === null ? null : INTEGRATION_UI,
  };
}

/** A loader of one of an extension's components: its chunk, imported. */
type ComponentLoader = () => Promise<unknown>;

/** An extension's interface, as its entry declares it. */
export type ExtensionUiEntry = {
  /** The interface contract it was built against, `2.0`. */
  readonly contract: string;

  /** A package's page; an integration has none. */
  readonly page: ComponentLoader | undefined;

  /** What a package draws on every page; an integration draws nothing there. */
  readonly background: ComponentLoader | undefined;

  readonly cards: Readonly<Record<string, ComponentLoader>>;
  readonly entityViews: Readonly<Record<string, ComponentLoader>>;

  /** Its translation catalogues, by language. */
  readonly locales: Readonly<Record<string, CatalogueModuleLoader>>;
};

/** A loader of one of an extension's catalogues: its chunk, imported. */
type CatalogueModuleLoader = () => Promise<unknown>;

/**
 * The namespace an extension's strings are in.
 *
 * @param source - The extension.
 * @returns `package/<id>`, `integration/<id>`.
 */
export function extensionNamespace(source: ExtensionSource): string {
  return `${source.kind}/${source.id}`;
}

/** Which of an extension's components. */
export type ExtensionComponentTarget =
  | { readonly kind: 'page' }
  | { readonly kind: 'background' }
  | { readonly kind: 'card'; readonly cardId: string }
  | { readonly kind: 'entityView'; readonly type: string };

/** One of an extension's components, ready to draw with the props its target is given. */
export type ExtensionComponent = ComponentType<never>;

/** The imports made so far, by extension and build. */
const loaded = new Map<string, Promise<ExtensionUiEntry>>();

/**
 * Says whether a value is a record.
 *
 * @param value - The value.
 * @returns True for a non-null object.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/**
 * Says whether every value of a record is a loader.
 *
 * @param value - The record.
 * @returns True when it is one, of loaders.
 */
function isLoaders(value: unknown): value is Readonly<Record<string, ComponentLoader>> {
  return isRecord(value) && Object.values(value).every((each) => typeof each === 'function');
}

/**
 * Says whether a value can be drawn: a function component, or one React wrapped (`memo`).
 *
 * @param value - The value.
 * @returns True when it is a component.
 */
function isComponent(value: unknown): value is ExtensionComponent {
  return typeof value === 'function' || (isRecord(value) && '$$typeof' in value);
}

/**
 * Puts an extension's stylesheet in the page, in place of an older build's.
 *
 * @param found - The extension.
 * @param entry - Its interface's entry, which the stylesheet is named beside.
 * @param styles - Its stylesheet, as the manifest names it.
 */
function placeStylesheet(found: LoadableExtension, entry: string, styles: string): void {
  const href = extensionFileUrl(found, entry, styles);
  const selector = `link[data-extension="${CSS.escape(scopeOf(found))}"]`;
  const existing = document.head.querySelector<HTMLLinkElement>(selector);

  if (existing !== null) {
    if (existing.getAttribute('href') !== href) {
      existing.setAttribute('href', href);
    }

    return;
  }

  const link = document.createElement('link');

  link.rel = 'stylesheet';
  link.href = href;
  // Not the scope attribute itself: the extension's scoped rules must not match its own link.
  link.dataset['extension'] = scopeOf(found);
  document.head.append(link);
}

/**
 * Reads an extension's entry, refusing what this interface cannot draw.
 *
 * @param id - Whose, for the sentences.
 * @param value - What its module exports by default.
 * @returns The entry.
 * @throws {Error} For a module that is no entry, or one built against another contract major.
 */
function entryOf(id: string, value: unknown): ExtensionUiEntry {
  if (
    !isRecord(value) ||
    value['kind'] !== 'nebula.ui' ||
    typeof value['contract'] !== 'string' ||
    (value['page'] !== undefined && typeof value['page'] !== 'function') ||
    (value['background'] !== undefined && typeof value['background'] !== 'function') ||
    !isLoaders(value['cards']) ||
    (value['entityViews'] !== undefined && !isLoaders(value['entityViews'])) ||
    !isLoaders(value['locales'])
  ) {
    throw new Error(
      translate(
        'extensions.loader.notBuiltWithSdk',
        'The interface of {{id}} was not built with a NebulaHome SDK',
        { id },
      ),
    );
  }

  /**
   * A version's major.
   *
   * @param version - `2.0`.
   * @returns `2`.
   */
  const major = (version: string): number => Number(version.split('.')[0]);

  // The interface implements one contract major: an older build forwards to modules it no longer
  // lends, a newer one to members it has yet to.
  if (major(value['contract']) !== major(UI_CONTRACT_VERSION)) {
    throw new Error(
      translate(
        'extensions.loader.otherContract',
        'The interface of {{id}} was built for interface contract {{needed}}; this interface implements {{version}}',
        { id, needed: value['contract'], version: UI_CONTRACT_VERSION },
      ),
    );
  }

  return {
    contract: value['contract'],
    page: typeof value['page'] === 'function' ? (value['page'] as ComponentLoader) : undefined,
    background:
      typeof value['background'] === 'function'
        ? (value['background'] as ComponentLoader)
        : undefined,
    cards: value['cards'],
    entityViews: isLoaders(value['entityViews']) ? value['entityViews'] : {},
    locales: value['locales'],
  };
}

/**
 * Reads an extension's catalogue for a language.
 *
 * @param entry - The extension's entry.
 * @param locale - The language.
 * @returns The catalogue, or undefined when the extension has none for it.
 */
async function catalogueOf(
  entry: ExtensionUiEntry,
  locale: SupportedLocale,
): Promise<CatalogueTree | undefined> {
  const load = entry.locales[locale];

  if (load === undefined) {
    return undefined;
  }

  const module = await load();
  const catalogue = isRecord(module) ? module['default'] : undefined;

  // The build checked it: an object of strings, nested.
  return isRecord(catalogue) ? (catalogue as CatalogueTree) : undefined;
}

/**
 * Imports an extension's entry, once per build.
 *
 * @param found - The extension, at the build installed.
 * @returns What it adds.
 * @throws {Error} For an extension that adds nothing to the interface, or a module that is not one.
 */
export async function loadExtensionUi(found: LoadableExtension): Promise<ExtensionUiEntry> {
  const { ui } = found;

  if (ui === null) {
    throw new Error(
      translate('extensions.loader.addsNothing', '{{id}} adds nothing to the interface', {
        id: found.id,
      }),
    );
  }

  const key = `${scopeOf(found)}@${found.build}`;
  const cached = loaded.get(key);

  if (cached !== undefined) {
    return cached;
  }

  const loading = (async (): Promise<ExtensionUiEntry> => {
    // What the interface lends first: the extension's module reads it as it is evaluated.
    const { installPackageHost } = await import('@/extensions/shared-modules');

    installPackageHost();

    if (ui.styles !== undefined) {
      placeStylesheet(found, ui.entry, ui.styles);
    }

    const module = await importModule(extensionFileUrl(found, ui.entry, ui.entry));
    const entry = entryOf(found.id, module['default']);

    // Before anything of it is drawn, so its first strings are already in the reader's language.
    await addCatalogueSource(extensionNamespace(found), async (locale) =>
      catalogueOf(entry, locale),
    );

    return entry;
  })();

  loaded.set(key, loading);
  // A failed import is tried again next time rather than remembered.
  loading.catch(() => {
    loaded.delete(key);
  });

  return loading;
}

/**
 * Loads one of an extension's components.
 *
 * @param found - The extension, at the build installed.
 * @param target - Which component.
 * @returns It; null when the extension draws none by that name.
 * @throws {Error} When its entry or its chunk cannot be loaded, or the chunk holds no component.
 */
export async function loadExtensionComponent(
  found: LoadableExtension,
  target: ExtensionComponentTarget,
): Promise<ExtensionComponent | null> {
  const entry = await loadExtensionUi(found);
  let loader: ComponentLoader | undefined;

  switch (target.kind) {
    case 'page':
      loader = entry.page;
      break;
    case 'background':
      loader = entry.background;
      break;
    case 'card':
      loader = entry.cards[target.cardId];
      break;
    case 'entityView':
      loader = entry.entityViews[target.type];
      break;
  }

  if (loader === undefined) {
    return null;
  }

  const module = await loader();
  const component = isRecord(module) && 'default' in module ? module['default'] : module;

  if (!isComponent(component)) {
    throw new Error(
      translate(
        'extensions.loader.notAComponent',
        'The module of {{id}} for this is not a component',
        { id: found.id },
      ),
    );
  }

  return component;
}
