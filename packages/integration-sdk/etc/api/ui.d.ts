import { A as Translation, B as CardSize, C as Telemetry, D as ToastMessage, E as ThemeColors, F as HistorySeries, H as EntityFieldFilter, I as StateHistoryPoint, L as TelemetryPoint, M as UiHooksHost, N as Viewer, O as Toasts, P as ChangeCause, R as TelemetryResolution, S as SendCommand, T as Theme, U as ExtensionSource, V as DeviceFieldFilter, W as EntityId, _ as PictureOptions, a as DeviceView, b as PlatformTarget, c as EntityPicture, d as HistoryQuery, f as HistoryWindow, g as OutsideTarget, h as OpenEntityCard, i as AreaView, j as TranslationValues, k as Translate, l as EntityView, m as Locale, n as AreaDraft, o as EntitiesFilter, p as LinkAttributes, r as AreaKind, s as EntityCardView, t as AreaActions, u as History, v as PlatformLinkProps, w as TelemetryQuery, x as PluralEnglish, y as PlatformNavigate, z as CardProps } from "./chunks/types.js";
import { ReactElement } from "react";
//#region ../ui-contract/dist/hooks/index.d.ts
/**
 * One entity of the house, live.
 *
 * @param entityId - The entity.
 * @returns It, or undefined while it is not known.
 */
export declare function useEntity(entityId: EntityId): EntityView | undefined;
/**
 * Entities of the house, live: the extension's own unless the filter says otherwise.
 *
 * @param filter - Whose, of which domain, which ids.
 * @returns Them.
 */
export declare function useEntities(filter?: EntitiesFilter): readonly EntityView[];
/**
 * One device of the house, live: what it is, and its entities by their key and index - what a
 * card with a `device` option draws. A device reached more than one way is read as one; for an
 * integration's card, its entities are looked for first on the way the integration reaches.
 *
 * @param deviceId - The device, as a `device` option holds it.
 * @returns It, or undefined while it is not known or when it was removed.
 */
export declare function useDevice(deviceId: string): DeviceView | undefined;
/**
 * Sends commands, as a control does, with the viewer's permissions.
 *
 * @returns What sends one.
 */
export declare function useCommand(): SendCommand;
/**
 * Who is looking.
 *
 * @returns The viewer, and what they may do.
 */
export declare function useViewer(): Viewer;
/**
 * The viewer's language and time zone.
 *
 * @returns Them, for `Intl`.
 */
export declare function useLocale(): Locale;
/**
 * The extension's strings in the viewer's language, from the catalogues in its `locales` folder.
 *
 * `t('clients.title', 'Clients')` says the key from the viewer's catalogue, and its English when
 * the catalogue lacks it; outside an interface that lends this - a component's unit test - every
 * string is its English.
 *
 * @returns `t`, and the language it speaks.
 */
export declare function useTranslation(): Translation;
/**
 * The recorded changes of some entities over a window, live as the window moves: what a chart of
 * an on/off thing, an activity list or a replay of a day is drawn from. Read with the viewer's
 * permissions: an entity they may not read has no points.
 *
 * @param query - Which entities (at most 64), which window, how often to read it again.
 * @returns Each entity's changes, oldest first, and whether the read is still on its way.
 */
export declare function useStateHistory(query: HistoryQuery): History<StateHistoryPoint>;
/**
 * The numeric readings of some entities over a window: what a sensor's chart is drawn from. A
 * long window is read in buckets of a minute, an hour or a day, each with its lowest and highest.
 *
 * @param query - Which entities (at most 64), which window, which resolution (`auto` by default).
 * @returns Each entity's readings, oldest first, and the resolution they were read at.
 */
export declare function useTelemetry(query: TelemetryQuery): Telemetry;
/**
 * The areas of the house: the house itself (with its position, when set), its floors and its
 * rooms, as the owner arranged them.
 *
 * @returns Them, in the owner's order.
 */
export declare function useAreas(): readonly AreaView[];
/**
 * Adds, renames and removes the house's floors and rooms, as the platform's areas page does, with
 * the viewer's permissions: `canEdit` says whether they hold them.
 *
 * @returns What changes the areas.
 */
export declare function useAreaActions(): AreaActions;
/**
 * Shows the interface's toasts: the outcome of something the viewer just did - "Saved", "Couldn't
 * reach the printer" - from a handler, a mutation's `onError`, wherever.
 *
 * @returns One function per kind: `success`, `warning`, `error`, `info`.
 */
export declare function useToast(): Toasts;
/**
 * A camera's latest still, fetched again every so often, or an image entity's picture, fetched
 * again when it changes: an address an `<img>` shows, let go of when a newer one replaces it.
 *
 * @param entityId - A `camera.*` or an `image.*` entity.
 * @param options - How often a still is fetched again, and whether at all.
 * @returns The address, or null before there is one.
 */
export declare function useEntityPicture(entityId: EntityId, options?: PictureOptions): EntityPicture;
/**
 * The theme the interface draws in, for what draws its own colours: a canvas, a chart.
 *
 * @returns Light or dark.
 */
export declare function useTheme(): Theme;
/**
 * The interface's colours as drawn where the extension is, for a canvas or WebGL: every
 * `--color-*` token, resolved to a colour, read again when the theme changes. CSS uses the tokens
 * themselves.
 *
 * @returns Token to colour.
 */
export declare function useThemeColors(): ThemeColors;
/**
 * A node inside the extension's scope, for portals: what is drawn outside it is unstyled.
 *
 * @returns The node, or null before it is there.
 */
export declare function usePortalContainer(): HTMLElement | null;
/**
 * Goes to a place of the platform.
 *
 * @returns What goes there.
 */
export declare function usePlatformNavigate(): PlatformNavigate;
/**
 * A link to a place of the platform.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
export declare function PlatformLink(props: PlatformLinkProps): ReactElement;
/**
 * Opens entities' cards: the dialog the platform draws for every entity - its controls, its
 * history, its settings - over the page that is open, as a tap on an entity anywhere in the
 * interface does.
 *
 * @returns What opens one, by the entity's id, optionally on its settings or its history.
 */
export declare function useEntityCard(): OpenEntityCard;
/**
 * Calls back on a press that lands outside an element - or outside every one of several, a panel
 * and the button that opens it: what closes a menu or a popover of the extension's own.
 *
 * @param target - The element's ref, or a list of refs.
 * @param onOutside - Called on a press outside.
 * @param isEnabled - Whether it listens; pass whether what it closes is open. True when not said.
 */
export declare function useClickOutside(target: OutsideTarget, onOutside: () => void, isEnabled?: boolean): void;
/**
 * Calls back when Escape is pressed anywhere in the page.
 *
 * @param onEscape - Called on Escape.
 * @param isEnabled - Whether it listens; pass whether what it closes is open. True when not said.
 */
export declare function useEscape(onEscape: () => void, isEnabled?: boolean): void;
/**
 * The time, read again at an interval: for "3 min ago" and clocks, which nothing else redraws.
 *
 * @param everyMs - How often it is read again, in milliseconds; every second when not said.
 * @returns The time of the last reading, in milliseconds since the epoch.
 */
export declare function useNow(everyMs?: number): number;
/**
 * Says the extension holds changes not saved yet, while `isDirty` is true: closing or reloading
 * the tab then asks first, as the interface's own editors do. Moving to another page does not ask
 * - keep the draft, as they do.
 *
 * @param isDirty - Whether there is something unsaved.
 */
export declare function useUnsavedGuard(isDirty: boolean): void;
/**
 * Whether the viewer asked for less motion: what an animation written in script checks first (CSS
 * has `prefers-reduced-motion`).
 *
 * @returns True when motion should be kept to a minimum.
 */
export declare function useReducedMotion(): boolean;
//#endregion
export type { AreaActions, AreaDraft, AreaKind, AreaView, CardProps, CardSize, ChangeCause, DeviceFieldFilter, DeviceView, EntitiesFilter, EntityCardView, EntityFieldFilter, EntityPicture, EntityView, ExtensionSource, History, HistoryQuery, HistorySeries, HistoryWindow, LinkAttributes, Locale, OpenEntityCard, OutsideTarget, PictureOptions, PlatformLinkProps, PlatformNavigate, PlatformTarget, PluralEnglish, SendCommand, StateHistoryPoint, Telemetry, TelemetryPoint, TelemetryQuery, TelemetryResolution, Theme, ThemeColors, ToastMessage, Toasts, Translate, Translation, TranslationValues, UiHooksHost, Viewer };