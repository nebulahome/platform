/**
 * `@nebulahome/package-sdk/ui`: what a package's page, cards and entity views are written with
 * (PACKAGES_DOCS.md 6).
 *
 * Every hook and link here forwards to the interface's own implementation, which it lends the
 * package at run time: the package draws with the interface's React, its data and its session.
 * The hooks every extension shares - entities, devices, history, areas, the viewer, the theme -
 * are the interface contract's ({@link UiHooksHost}); the package's own - its methods, settings,
 * live topics, route and page frame - are lent under this SDK's own module ({@link PackageUiHost}).
 * What a package bundles of this module is these forwarders.
 */
import { createElement, type ReactElement } from 'react';

import {
  hostMember,
  lentMember,
  UI_CONTRACT_VERSION,
  type EntityId,
  type JsonValue,
} from '@nebulahome/ui-contract';

import type { EntityTypeDefinition } from '../definitions/entity-type.js';
import type { SettingsDefinition } from '../definitions/settings.js';
import { PACKAGE_UI_MODULE } from '../host.js';

import type {
  CustomEntityState,
  FloatingProps,
  LiveOptions,
  LiveState,
  Mutation,
  MutationOptions,
  PackageCall,
  PackageInfo,
  PackageLinkProps,
  PackageNavigate,
  PackageRoute,
  PackageSend,
  PackageSettings,
  PackageUiHost,
  PageActionsProps,
  PageBackdropProps,
  PageBarProps,
  PageLayout,
  PageScheme,
  PageScroller,
  PageScrollProps,
  PlatformLinkProps,
  PlatformNavigate,
  RpcOptions,
  RpcState,
} from './types.js';

export * from '@nebulahome/ui-contract/hooks';
export type {
  CardSize,
  ChangeCause,
  DeviceFieldFilter,
  EntityFieldFilter,
  ExtensionSource,
  HistorySeries,
  StateHistoryPoint,
  TelemetryPoint,
  TelemetryResolution,
} from '@nebulahome/ui-contract';
export type * from './types.js';
// The package's own, wider than the shared ones of the same name: they take a package's page too.
export type { PlatformLinkProps, PlatformNavigate, PlatformTarget } from './types.js';
export type { BackgroundProps, CardProps, EntityViewProps, PageProps } from '../props.js';

/**
 * The interface's implementation of one of `/ui`'s package-only members.
 *
 * @param name - The member.
 * @param since - The contract version that added it; the first, when not said.
 * @returns The implementation.
 */
function ui<TName extends keyof PackageUiHost>(
  name: TName,
  since: string = UI_CONTRACT_VERSION,
): PackageUiHost[TName] {
  return hostMember<PackageUiHost, TName>(PACKAGE_UI_MODULE, name, since);
}

/**
 * The package drawn.
 *
 * @returns Its id, release and name.
 */
export function usePackage(): PackageInfo {
  return ui('usePackage')();
}

/**
 * One of the package's custom entities, live and typed by its entity type.
 *
 * @param type - The entity type.
 * @param entityId - The entity.
 * @returns Its values, its availability, and a way to send it commands.
 */
export function useCustomEntity<TType extends EntityTypeDefinition>(
  type: TType,
  entityId: EntityId,
): CustomEntityState<TType> {
  return ui('useCustomEntity')(type, entityId);
}

/**
 * Reads one of the package's methods, again when the input changes.
 *
 * @param method - The method.
 * @param input - What it is handed.
 * @param options - How often, and whether at all.
 * @returns The data, the error, whether it loads, and a way to read it again.
 */
export function usePackageRpc<TData = JsonValue>(
  method: string,
  input?: JsonValue,
  options?: RpcOptions,
): RpcState<TData> {
  return ui('usePackageRpc')<TData>(method, input, options);
}

/**
 * Calls the package's methods on demand.
 *
 * @returns What calls one.
 */
export function usePackageCall(): PackageCall {
  return ui('usePackageCall')();
}

/**
 * A method that changes something: its call, whether it runs, its error. Once done, the
 * package's reads are refreshed.
 *
 * @param method - The method.
 * @param options - Which reads it refreshes.
 * @returns The mutation.
 */
export function usePackageMutation<TInput extends JsonValue | undefined, TOutput = JsonValue>(
  method: string,
  options?: MutationOptions,
): Mutation<TInput, TOutput> {
  return ui('usePackageMutation')<TInput, TOutput>(method, options);
}

/**
 * The package's settings, to show and - for whoever may configure it - to change.
 *
 * @param settings - Their declaration, for their types; plain JSON without it.
 * @returns Their values, a way to save some, and whether the viewer may.
 */
export function usePackageSettings<TSettings extends SettingsDefinition | undefined = undefined>(
  settings?: TSettings,
): PackageSettings<TSettings> {
  return ui('usePackageSettings')<TSettings>(settings);
}

/**
 * Follows a live topic of the package's server (`ctx.live.publish`), over the interface's own
 * socket: the retained message at once, then every message as it is sent, with no polling and
 * no HTTP rate limit. Every component following one topic shares one subscription.
 *
 * @param topic - The topic.
 * @param options - Whether to follow it.
 * @returns The last message, and whether the socket is open.
 */
export function usePackageLive<TData = JsonValue>(
  topic: string,
  options?: LiveOptions,
): LiveState<TData> {
  return ui('usePackageLive')<TData>(topic, options);
}

/**
 * Sends the package's server messages over the interface's socket (`ctx.live.onMessage`): for
 * what goes often and wants no answer. A call that wants one stays `usePackageCall`.
 *
 * @returns What sends one.
 */
export function usePackageSend(): PackageSend {
  return ui('usePackageSend')();
}

/**
 * The id of this open interface - its page, a card, its background, a floating window, in this
 * tab - as the package's server hears it in `ctx.live.onPresence` and in a live message's
 * `pageId`: what ties a message to the page that sent it, and a page's going to its `closed`.
 * New each time the interface mounts, and the same across its socket's reconnections. Empty
 * outside an interface - a component's unit test.
 *
 * @returns The id.
 */
export function usePageId(): string {
  const lent = lentMember<PackageUiHost, 'usePageId'>(PACKAGE_UI_MODULE, 'usePageId');

  return lent === undefined ? '' : lent();
}

/**
 * Where the package's page is.
 *
 * @returns Its path, segments and query.
 */
export function usePackageRoute(): PackageRoute {
  return ui('usePackageRoute')();
}

/**
 * Goes to a path of the package's page.
 *
 * @returns What goes there.
 */
export function usePackageNavigate(): PackageNavigate {
  return ui('usePackageNavigate')();
}

/**
 * Goes to a place of the platform, a package's page among them.
 *
 * @returns What goes there.
 */
export function usePlatformNavigate(): PlatformNavigate {
  return ui('usePlatformNavigate')();
}

/**
 * A link to a path of the package's page, from its page, a card or a view.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
export function PackageLink(props: PackageLinkProps): ReactElement {
  return createElement(ui('PackageLink'), props);
}

/**
 * A link to a place of the platform, a package's page among them.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
export function PlatformLink(props: PlatformLinkProps): ReactElement {
  return createElement(ui('PlatformLink'), props);
}

/**
 * Buttons and links drawn in the header of the package's page, in place of the platform's own:
 * the page's actions, beside its title. On a card or a view it draws nothing.
 *
 * @param props - What the header shows.
 * @returns The actions.
 */
export function PageActions(props: PageActionsProps): ReactElement {
  return createElement(ui('PageActions'), props);
}

/**
 * A window floating over the interface's pages, from the package's background, page or card -
 * drawn while the component that draws it is, so a background's outlives every page. The
 * interface gives the frame, the throwing from corner to corner and the close button; what is
 * inside is the package's own.
 *
 * @param props - Whether it is shown, what it is called, what closing it does, and what it holds.
 * @returns The window.
 */
export function Floating(props: FloatingProps): ReactElement {
  return createElement(ui('Floating'), props);
}

/**
 * Draws behind the package's page: the interface lays it across the whole page - under the rail,
 * behind the header - scrolling with it or staying put, its foot fading into the page's ground.
 * The package says only what it looks like; one at a time, the last one drawn shown. On a card
 * or a view it draws nothing.
 *
 * @param props - How tall it is, whether it scrolls, whether it fades, and what it holds.
 * @returns The backdrop.
 */
export function PageBackdrop(props: PageBackdropProps): ReactElement {
  return createElement(ui('PageBackdrop'), props);
}

/**
 * A part of a `fill` page that scrolls on its own: the rest of its parent's height, its scrolling
 * reaching the page's edges with the interface's scrollbar. In a `flow` page it is a plain box.
 *
 * @param props - The package's classes for it, and what it holds.
 * @returns The box.
 */
export function PageScroll(props: PageScrollProps): ReactElement {
  return createElement(ui('PageScroll'), props);
}

/**
 * Keeps the package's buttons in view at the foot of its page - Cancel and Save, say - in the
 * interface's bar. One at a time, the last one drawn shown; on a card or a view it draws nothing.
 *
 * @param props - What the bar holds.
 * @returns The bar.
 */
export function PageBar(props: PageBarProps): ReactElement {
  return createElement(ui('PageBar'), props);
}

/**
 * Says how the package's page takes its room, while the caller is drawn: `fill` makes it exactly
 * as tall as the room under the header (at least 320 px; on a shorter window the page scrolls),
 * `flow` - how a page starts - lets it grow. The last caller drawn wins; a card or a view is not
 * changed.
 *
 * @param layout - `flow` or `fill`.
 */
export function usePageLayout(layout: PageLayout): void {
  ui('usePageLayout')(layout);
}

/**
 * Holds the package's page in one theme, while the caller is drawn: `dark` or `light` whatever the
 * viewer's, `auto` theirs. The header, the backdrop, the bar and the package's dialogs follow; the
 * rail and the interface's own dialogs stay in the viewer's.
 *
 * @param scheme - `auto`, `dark` or `light`.
 */
export function usePageScheme(scheme: PageScheme): void {
  ui('usePageScheme')(scheme);
}

/**
 * What scrolls the page where the caller is - the `PageScroll` around it, or else the page: to
 * scroll to the top on arrival, or along while something is dragged. Never look for it among the
 * interface's elements.
 *
 * @returns The element, null outside a page, and a `scrollTo`.
 */
export function usePageScroller(): PageScroller {
  return ui('usePageScroller')();
}
