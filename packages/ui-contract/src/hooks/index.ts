/**
 * The hooks and links both SDKs' interfaces are written with: a package's page, cards and views,
 * an integration's cards.
 *
 * Every hook and link here forwards to the interface's own implementation, which it lends the
 * extension at run time ({@link UiHooksHost}): the extension draws with the interface's React,
 * its data and its session. What an extension bundles of this module is these forwarders.
 */
import { createElement, type ReactElement } from 'react';

import { ENGLISH } from '../english.js';
import type { EntityId } from '../entities.js';
import type { StateHistoryPoint } from '../history.js';
import { hostMember, lentMember, UI_CONTRACT_BASE, UI_HOOKS_MODULE } from '../host.js';

import type {
  AreaActions,
  AreaView,
  DeviceView,
  EntitiesFilter,
  EntityPicture,
  EntityView,
  FormatReading,
  History,
  HistoryQuery,
  Locale,
  OpenEntityCard,
  OutsideTarget,
  PictureOptions,
  PlatformLinkProps,
  PlatformNavigate,
  SendCommand,
  Telemetry,
  TelemetryQuery,
  Theme,
  ThemeColors,
  Toasts,
  Translation,
  UiHooksHost,
  Viewer,
} from './types.js';

export type * from './types.js';

/**
 * The interface's implementation of one shared hook or link.
 *
 * @param name - The member.
 * @param since - The contract version that added it; the first, when not said.
 * @returns The implementation.
 */
function hooks<TName extends keyof UiHooksHost>(
  name: TName,
  since: string = UI_CONTRACT_BASE,
): UiHooksHost[TName] {
  return hostMember<UiHooksHost, TName>(UI_HOOKS_MODULE, name, since);
}

/**
 * One entity of the house, live.
 *
 * @param entityId - The entity.
 * @returns It, or undefined while it is not known.
 */
export function useEntity(entityId: EntityId): EntityView | undefined {
  return hooks('useEntity')(entityId);
}

/**
 * Entities of the house, live: the extension's own unless the filter says otherwise.
 *
 * @param filter - Whose, of which domain, which ids.
 * @returns Them.
 */
export function useEntities(filter?: EntitiesFilter): readonly EntityView[] {
  return hooks('useEntities')(filter);
}

/**
 * One device of the house, live: what it is, and its entities by their key and index - what a
 * card with a `device` option draws. A device reached more than one way is read as one; for an
 * integration's card, its entities are looked for first on the way the integration reaches.
 *
 * @param deviceId - The device, as a `device` option holds it.
 * @returns It, or undefined while it is not known or when it was removed.
 */
export function useDevice(deviceId: string): DeviceView | undefined {
  return hooks('useDevice')(deviceId);
}

/**
 * Sends commands, as a control does, with the viewer's permissions.
 *
 * @returns What sends one.
 */
export function useCommand(): SendCommand {
  return hooks('useCommand')();
}

/**
 * Who is looking.
 *
 * @returns The viewer, and what they may do.
 */
export function useViewer(): Viewer {
  return hooks('useViewer')();
}

/**
 * The viewer's language and time zone.
 *
 * @returns Them, for `Intl`.
 */
export function useLocale(): Locale {
  return hooks('useLocale')();
}

/**
 * Writes the readings of entities as the interface does everywhere: the closest unit of their scale,
 * or what their owner chose.
 *
 * A figure the extension works out itself - a sum, a forecast - is its own to write.
 *
 * @returns The writer: `format(entity).text`.
 */
export function useFormatReading(): FormatReading {
  return hooks('useFormatReading', '2.2')();
}

/**
 * The extension's strings in the viewer's language, from the catalogues in its `locales` folder.
 *
 * `t('clients.title', 'Clients')` says the key from the viewer's catalogue, and its English when
 * the catalogue lacks it; outside an interface that lends this - a component's unit test - every
 * string is its English.
 *
 * @returns `t`, and the language it speaks.
 */
export function useTranslation(): Translation {
  const lent = lentMember<UiHooksHost, 'useTranslation'>(UI_HOOKS_MODULE, 'useTranslation');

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
  return hooks('useStateHistory')(query);
}

/**
 * The numeric readings of some entities over a window: what a sensor's chart is drawn from. A
 * long window is read in buckets of a minute, an hour or a day, each with its lowest and highest.
 *
 * @param query - Which entities (at most 64), which window, which resolution (`auto` by default).
 * @returns Each entity's readings, oldest first, and the resolution they were read at.
 */
export function useTelemetry(query: TelemetryQuery): Telemetry {
  return hooks('useTelemetry')(query);
}

/**
 * The areas of the house: the house itself (with its position, when set), its floors and its
 * rooms, as the owner arranged them.
 *
 * @returns Them, in the owner's order.
 */
export function useAreas(): readonly AreaView[] {
  return hooks('useAreas')();
}

/**
 * Adds, renames and removes the house's floors and rooms, as the platform's areas page does, with
 * the viewer's permissions: `canEdit` says whether they hold them.
 *
 * @returns What changes the areas.
 */
export function useAreaActions(): AreaActions {
  return hooks('useAreaActions')();
}

/**
 * Shows the interface's toasts: the outcome of something the viewer just did - "Saved", "Couldn't
 * reach the printer" - from a handler, a mutation's `onError`, wherever.
 *
 * @returns One function per kind: `success`, `warning`, `error`, `info`.
 */
export function useToast(): Toasts {
  return hooks('useToast')();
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
  return hooks('useEntityPicture')(entityId, options);
}

/**
 * The theme the interface draws in, for what draws its own colours: a canvas, a chart.
 *
 * @returns Light or dark.
 */
export function useTheme(): Theme {
  return hooks('useTheme')();
}

/**
 * The interface's colours as drawn where the extension is, for a canvas or WebGL: every
 * `--color-*` token, resolved to a colour, read again when the theme changes. CSS uses the tokens
 * themselves.
 *
 * @returns Token to colour.
 */
export function useThemeColors(): ThemeColors {
  return hooks('useThemeColors')();
}

/**
 * A node inside the extension's scope, for portals: what is drawn outside it is unstyled.
 *
 * @returns The node, or null before it is there.
 */
export function usePortalContainer(): HTMLElement | null {
  return hooks('usePortalContainer')();
}

/**
 * Goes to a place of the platform.
 *
 * @returns What goes there.
 */
export function usePlatformNavigate(): PlatformNavigate {
  return hooks('usePlatformNavigate')();
}

/**
 * A link to a place of the platform.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
export function PlatformLink(props: PlatformLinkProps): ReactElement {
  return createElement(hooks('PlatformLink'), props);
}

/**
 * Opens entities' cards: the dialog the platform draws for every entity - its controls, its
 * history, its settings - over the page that is open, as a tap on an entity anywhere in the
 * interface does.
 *
 * @returns What opens one, by the entity's id, optionally on its settings or its history.
 */
export function useEntityCard(): OpenEntityCard {
  return hooks('useEntityCard')();
}

/**
 * Calls back on a press that lands outside an element - or outside every one of several, a panel
 * and the button that opens it: what closes a menu or a popover of the extension's own.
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
  hooks('useClickOutside')(target, onOutside, isEnabled);
}

/**
 * Calls back when Escape is pressed anywhere in the page.
 *
 * @param onEscape - Called on Escape.
 * @param isEnabled - Whether it listens; pass whether what it closes is open. True when not said.
 */
export function useEscape(onEscape: () => void, isEnabled?: boolean): void {
  hooks('useEscape')(onEscape, isEnabled);
}

/**
 * The time, read again at an interval: for "3 min ago" and clocks, which nothing else redraws.
 *
 * @param everyMs - How often it is read again, in milliseconds; every second when not said.
 * @returns The time of the last reading, in milliseconds since the epoch.
 */
export function useNow(everyMs?: number): number {
  return hooks('useNow')(everyMs);
}

/**
 * Says the extension holds changes not saved yet, while `isDirty` is true: closing or reloading
 * the tab then asks first, as the interface's own editors do. Moving to another page does not ask
 * - keep the draft, as they do.
 *
 * @param isDirty - Whether there is something unsaved.
 */
export function useUnsavedGuard(isDirty: boolean): void {
  hooks('useUnsavedGuard')(isDirty);
}

/**
 * Whether the viewer asked for less motion: what an animation written in script checks first (CSS
 * has `prefers-reduced-motion`).
 *
 * @returns True when motion should be kept to a minimum.
 */
export function useReducedMotion(): boolean {
  return hooks('useReducedMotion')();
}
