/**
 * `@nebulahome/package-sdk/ui`: what a package's page, cards and entity views are written with
 * (PACKAGES_DOCS.md 6).
 *
 * Every hook and link here forwards to the interface's own implementation, which it lends the
 * package at run time ({@link UiHost}): the package draws with the interface's React, its data
 * and its session. What a package bundles of this module is these forwarders.
 */
import { createElement, type ReactElement } from 'react';

import type { EntityTypeDefinition } from '../definitions/entity-type.js';
import type { SettingsDefinition } from '../definitions/settings.js';
import type { EntityId } from '../entities.js';
import type { StateHistoryPoint } from '../history.js';
import { hostMember, lentMember, UI_MODULE } from '../host.js';
import type { JsonValue } from '../json.js';

import { ENGLISH } from './english.js';
import type {
  AreaActions,
  AreaView,
  CustomEntityState,
  EntitiesFilter,
  EntityPicture,
  EntityView,
  FloatingProps,
  History,
  HistoryQuery,
  LiveOptions,
  LiveState,
  Locale,
  Mutation,
  MutationOptions,
  OpenEntityCard,
  OutsideTarget,
  PackageCall,
  PackageInfo,
  PackageLinkProps,
  PackageNavigate,
  PackageRoute,
  PackageSend,
  PageActionsProps,
  PackageSettings,
  PageBackdropProps,
  PageBarProps,
  PageLayout,
  PageScheme,
  PageScroller,
  PageScrollProps,
  PictureOptions,
  PlatformLinkProps,
  PlatformNavigate,
  RpcOptions,
  RpcState,
  SendCommand,
  Telemetry,
  TelemetryQuery,
  Theme,
  ThemeColors,
  Toasts,
  Translation,
  UiHost,
  Viewer,
} from './types.js';

export type {
  AreaActions,
  AreaDraft,
  AreaKind,
  AreaView,
  CustomEntityState,
  EntitiesFilter,
  EntityCardView,
  EntityPicture,
  EntityView,
  FloatingProps,
  History,
  HistoryQuery,
  HistoryWindow,
  LiveOptions,
  LiveState,
  Locale,
  Mutation,
  MutationOptions,
  OpenEntityCard,
  OutsideTarget,
  PackageCall,
  PackageInfo,
  PackageLinkProps,
  PackageNavigate,
  PackageRoute,
  PackageSend,
  PackageSettings,
  PageActionsProps,
  PageBackdropProps,
  PageBarProps,
  PageLayout,
  PageScheme,
  PageScroller,
  PageScrollProps,
  PictureOptions,
  PlatformLinkProps,
  PlatformNavigate,
  PlatformTarget,
  PluralEnglish,
  RpcOptions,
  RpcState,
  SendCommand,
  SettingsPatch,
  Telemetry,
  TelemetryQuery,
  Theme,
  ThemeColors,
  ToastMessage,
  Toasts,
  Translate,
  Translation,
  TranslationValues,
  UiHost,
  Viewer,
  VisibleSettings,
} from './types.js';
export type { BackgroundProps, CardProps, EntityViewProps, PageProps } from '../props.js';
export type {
  ChangeCause,
  HistorySeries,
  StateHistoryPoint,
  TelemetryPoint,
  TelemetryResolution,
} from '../history.js';

/**
 * The interface's implementation of one member of `/ui`.
 *
 * @param name - The member.
 * @param since - The SDK version that added it.
 * @returns The implementation.
 */
function ui<TName extends keyof UiHost>(name: TName, since: string): UiHost[TName] {
  return hostMember(UI_MODULE, name, since);
}

/**
 * The package drawn.
 *
 * @returns Its id, release and name.
 */
export function usePackage(): PackageInfo {
  return ui('usePackage', '1.0')();
}

/**
 * One entity of the house, live.
 *
 * @param entityId - The entity.
 * @returns It, or undefined while it is not known.
 */
export function useEntity(entityId: EntityId): EntityView | undefined {
  return ui('useEntity', '1.0')(entityId);
}

/**
 * Entities of the house, live: the package's own unless the filter says otherwise.
 *
 * @param filter - Whose, of which domain, which ids.
 * @returns Them.
 */
export function useEntities(filter?: EntitiesFilter): readonly EntityView[] {
  return ui('useEntities', '1.0')(filter);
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
  return ui('useCustomEntity', '1.0')(type, entityId);
}

/**
 * Sends commands, as a control does, with the viewer's permissions.
 *
 * @returns What sends one.
 */
export function useCommand(): SendCommand {
  return ui('useCommand', '1.0')();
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
  return ui('usePackageRpc', '1.0')<TData>(method, input, options);
}

/**
 * Calls the package's methods on demand.
 *
 * @returns What calls one.
 */
export function usePackageCall(): PackageCall {
  return ui('usePackageCall', '1.0')();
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
  return ui('usePackageMutation', '1.0')<TInput, TOutput>(method, options);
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
  return ui('usePackageSettings', '1.0')<TSettings>(settings);
}

/**
 * Who is looking.
 *
 * @returns The viewer, and what they may do.
 */
export function useViewer(): Viewer {
  return ui('useViewer', '1.0')();
}

/**
 * The viewer's language and time zone.
 *
 * @returns Them, for `Intl`.
 */
export function useLocale(): Locale {
  return ui('useLocale', '1.0')();
}

/**
 * The package's strings in the viewer's language, from the catalogues in its `locales` folder
 * (PACKAGES_DOCS.md 6.5).
 *
 * `t('clients.title', 'Clients')` says the key from the viewer's catalogue, and its English when
 * the catalogue lacks it; outside an interface that lends this - a component's unit test - every
 * string is its English.
 *
 * @returns `t`, and the language it speaks.
 */
export function useTranslation(): Translation {
  const lent = lentMember(UI_MODULE, 'useTranslation');

  return lent === undefined ? ENGLISH : lent();
}

/**
 * The recorded changes of some entities over a window, live as the window moves: what a chart of
 * an on/off thing, an activity list or a replay of a day is drawn from. Read with the viewer's
 * permissions: an entity they may not read has no points.
 *
 * @param query - Which entities (at most 64), which window, how often to read it again.
 * @returns Each entity's changes, oldest first, and whether the read is still on its way.
 */
export function useStateHistory(query: HistoryQuery): History<StateHistoryPoint> {
  return ui('useStateHistory', '1.2')(query);
}

/**
 * The numeric readings of some entities over a window: what a sensor's chart is drawn from. A
 * long window is read in buckets of a minute, an hour or a day, each with its lowest and highest.
 *
 * @param query - Which entities (at most 64), which window, which resolution (`auto` by default).
 * @returns Each entity's readings, oldest first, and the resolution they were read at.
 */
export function useTelemetry(query: TelemetryQuery): Telemetry {
  return ui('useTelemetry', '1.2')(query);
}

/**
 * The areas of the house: the house itself (with its position, when set), its floors and its
 * rooms, as the owner arranged them.
 *
 * @returns Them, in the owner's order.
 */
export function useAreas(): readonly AreaView[] {
  return ui('useAreas', '1.2')();
}

/**
 * Adds, renames and removes the house's floors and rooms, as the platform's areas page does, with
 * the viewer's permissions: `canEdit` says whether they hold them. Since 1.3.
 *
 * @returns What changes the areas.
 */
export function useAreaActions(): AreaActions {
  return ui('useAreaActions', '1.3')();
}

/**
 * Shows the interface's toasts: the outcome of something the viewer just did - "Saved", "Couldn't
 * reach the printer" - from a handler, a mutation's `onError`, wherever. Since 1.4.
 *
 * @returns One function per kind: `success`, `warning`, `error`, `info`.
 */
export function useToast(): Toasts {
  return ui('useToast', '1.4')();
}

/**
 * Follows a live topic of the package's server (`ctx.live.publish`), over the interface's own
 * socket: the retained message at once, then every message as it is sent, with no polling and
 * no HTTP rate limit. Every component following one topic shares one subscription. Since 1.5.
 *
 * @param topic - The topic.
 * @param options - Whether to follow it.
 * @returns The last message, and whether the socket is open.
 */
export function usePackageLive<TData = JsonValue>(
  topic: string,
  options?: LiveOptions,
): LiveState<TData> {
  return ui('usePackageLive', '1.5')<TData>(topic, options);
}

/**
 * Sends the package's server messages over the interface's socket (`ctx.live.onMessage`): for
 * what goes often and wants no answer. A call that wants one stays `usePackageCall`. Since 1.5.
 *
 * @returns What sends one.
 */
export function usePackageSend(): PackageSend {
  return ui('usePackageSend', '1.5')();
}

/**
 * The id of this open interface - its page, a card, its background, a floating window, in this
 * tab - as the package's server hears it in `ctx.live.onPresence` and in a live message's
 * `pageId`: what ties a message to the page that sent it, and a page's going to its `closed`.
 * New each time the interface mounts, and the same across its socket's reconnections. Empty on an
 * interface before 1.18, which tells the server of no pages. Since 1.18.
 *
 * @returns The id.
 */
export function usePageId(): string {
  const lent = lentMember(UI_MODULE, 'usePageId');

  return lent === undefined ? '' : lent();
}

/**
 * A camera's latest still, fetched again every so often, or an image entity's picture, fetched
 * again when it changes: an address an `<img>` shows, let go of when a newer one replaces it.
 *
 * @param entityId - A `camera.*` or an `image.*` entity.
 * @param options - How often a still is fetched again, and whether at all.
 * @returns The address, or null before there is one.
 */
export function useEntityPicture(entityId: EntityId, options?: PictureOptions): EntityPicture {
  return ui('useEntityPicture', '1.2')(entityId, options);
}

/**
 * The theme the interface draws in, for what draws its own colours: a canvas, a chart.
 *
 * @returns Light or dark.
 */
export function useTheme(): Theme {
  return ui('useTheme', '1.0')();
}

/**
 * A node inside the package's scope, for portals: what is drawn outside it is unstyled.
 *
 * @returns The node, or null before it is there.
 */
export function usePortalContainer(): HTMLElement | null {
  return ui('usePortalContainer', '1.0')();
}

/**
 * Where the package's page is.
 *
 * @returns Its path, segments and query.
 */
export function usePackageRoute(): PackageRoute {
  return ui('usePackageRoute', '1.0')();
}

/**
 * Goes to a path of the package's page.
 *
 * @returns What goes there.
 */
export function usePackageNavigate(): PackageNavigate {
  return ui('usePackageNavigate', '1.0')();
}

/**
 * Goes to a place of the platform.
 *
 * @returns What goes there.
 */
export function usePlatformNavigate(): PlatformNavigate {
  return ui('usePlatformNavigate', '1.0')();
}

/**
 * A link to a path of the package's page, from its page, a card or a view.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
export function PackageLink(props: PackageLinkProps): ReactElement {
  return createElement(ui('PackageLink', '1.0'), props);
}

/**
 * A link to a place of the platform.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
export function PlatformLink(props: PlatformLinkProps): ReactElement {
  return createElement(ui('PlatformLink', '1.0'), props);
}

/**
 * Buttons and links drawn in the header of the package's page, in place of the platform's own:
 * the page's actions, beside its title. On a card or a view it draws nothing. Since 1.3.
 *
 * @param props - What the header shows.
 * @returns The actions.
 */
export function PageActions(props: PageActionsProps): ReactElement {
  return createElement(ui('PageActions', '1.3'), props);
}

/**
 * A window floating over the interface's pages, from the package's background, page or card -
 * drawn while the component that draws it is, so a background's outlives every page. The
 * interface gives the frame, the throwing from corner to corner and the close button; what is
 * inside is the package's own. Since 1.6.
 *
 * @param props - Whether it is shown, what it is called, what closing it does, and what it holds.
 * @returns The window.
 */
export function Floating(props: FloatingProps): ReactElement {
  return createElement(ui('Floating', '1.6'), props);
}

/**
 * Opens entities' cards: the dialog the platform draws for every entity - its controls, its
 * history, its settings - over the page that is open, as a tap on an entity anywhere in the
 * interface does. Since 1.9.
 *
 * @returns What opens one, by the entity's id, optionally on its settings or its history.
 */
export function useEntityCard(): OpenEntityCard {
  return ui('useEntityCard', '1.9')();
}

/**
 * Calls back on a press that lands outside an element - or outside every one of several, a panel
 * and the button that opens it: what closes a menu or a popover of the package's own. Since 1.10.
 *
 * @param target - The element's ref, or a list of refs.
 * @param onOutside - Called on a press outside.
 * @param isEnabled - Whether it listens; pass whether what it closes is open. True when not said.
 */
export function useClickOutside(
  target: OutsideTarget,
  onOutside: () => void,
  isEnabled?: boolean,
): void {
  ui('useClickOutside', '1.10')(target, onOutside, isEnabled);
}

/**
 * Calls back when Escape is pressed anywhere in the page. Since 1.10.
 *
 * @param onEscape - Called on Escape.
 * @param isEnabled - Whether it listens; pass whether what it closes is open. True when not said.
 */
export function useEscape(onEscape: () => void, isEnabled?: boolean): void {
  ui('useEscape', '1.10')(onEscape, isEnabled);
}

/**
 * The time, read again at an interval: for "3 min ago" and clocks, which nothing else redraws.
 * Since 1.10.
 *
 * @param everyMs - How often it is read again, in milliseconds; every second when not said.
 * @returns The time of the last reading, in milliseconds since the epoch.
 */
export function useNow(everyMs?: number): number {
  return ui('useNow', '1.10')(everyMs);
}

/**
 * Draws behind the package's page: the interface lays it across the whole page - under the rail,
 * behind the header - scrolling with it or staying put, its foot fading into the page's ground.
 * The package says only what it looks like; one at a time, the last one drawn shown. On a card
 * or a view it draws nothing. Since 1.17.
 *
 * @param props - How tall it is, whether it scrolls, whether it fades, and what it holds.
 * @returns The backdrop.
 */
export function PageBackdrop(props: PageBackdropProps): ReactElement {
  return createElement(ui('PageBackdrop', '1.17'), props);
}

/**
 * A part of a `fill` page that scrolls on its own: the rest of its parent's height, its scrolling
 * reaching the page's edges with the interface's scrollbar. In a `flow` page it is a plain box.
 * Since 1.17.
 *
 * @param props - The package's classes for it, and what it holds.
 * @returns The box.
 */
export function PageScroll(props: PageScrollProps): ReactElement {
  return createElement(ui('PageScroll', '1.17'), props);
}

/**
 * Keeps the package's buttons in view at the foot of its page - Cancel and Save, say - in the
 * interface's bar. One at a time, the last one drawn shown; on a card or a view it draws nothing.
 * Since 1.17.
 *
 * @param props - What the bar holds.
 * @returns The bar.
 */
export function PageBar(props: PageBarProps): ReactElement {
  return createElement(ui('PageBar', '1.17'), props);
}

/**
 * Says how the package's page takes its room, while the caller is drawn: `fill` makes it exactly
 * as tall as the room under the header (at least 320 px; on a shorter window the page scrolls),
 * `flow` - how a page starts - lets it grow. The last caller drawn wins; a card or a view is not
 * changed. Since 1.17.
 *
 * @param layout - `flow` or `fill`.
 */
export function usePageLayout(layout: PageLayout): void {
  ui('usePageLayout', '1.17')(layout);
}

/**
 * Holds the package's page in one theme, while the caller is drawn: `dark` or `light` whatever the
 * viewer's, `auto` theirs. The header, the backdrop, the bar and the package's dialogs follow; the
 * rail and the interface's own dialogs stay in the viewer's. Since 1.17.
 *
 * @param scheme - `auto`, `dark` or `light`.
 */
export function usePageScheme(scheme: PageScheme): void {
  ui('usePageScheme', '1.17')(scheme);
}

/**
 * What scrolls the page where the caller is - the `PageScroll` around it, or else the page: to
 * scroll to the top on arrival, or along while something is dragged. Never look for it among the
 * interface's elements. Since 1.17.
 *
 * @returns The element, null outside a page, and a `scrollTo`.
 */
export function usePageScroller(): PageScroller {
  return ui('usePageScroller', '1.17')();
}

/**
 * The interface's colours as drawn where the package is, for a canvas or WebGL: every `--color-*`
 * token, resolved to a colour, read again when the theme changes. CSS uses the tokens themselves.
 * Since 1.17.
 *
 * @returns Token to colour.
 */
export function useThemeColors(): ThemeColors {
  return ui('useThemeColors', '1.17')();
}

/**
 * Says the package holds changes not saved yet, while `isDirty` is true: closing or reloading the
 * tab then asks first, as the interface's own editors do. Moving to another page does not ask -
 * keep the draft, as they do. Since 1.17.
 *
 * @param isDirty - Whether there is something unsaved.
 */
export function useUnsavedGuard(isDirty: boolean): void {
  ui('useUnsavedGuard', '1.17')(isDirty);
}

/**
 * Whether the viewer asked for less motion: what an animation written in script checks first (CSS
 * has `prefers-reduced-motion`). Since 1.17.
 *
 * @returns True when motion should be kept to a minimum.
 */
export function useReducedMotion(): boolean {
  return ui('useReducedMotion', '1.17')();
}
