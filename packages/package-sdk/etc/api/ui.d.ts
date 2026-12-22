import { A as Translation, C as Telemetry, D as ToastMessage, E as ThemeColors, F as HistorySeries, G as EntityFieldFilter, I as StateHistoryPoint, K as ExtensionSource, L as TelemetryPoint, M as UiHooksHost, N as Viewer, O as Toasts, P as ChangeCause, R as TelemetryResolution, S as SendCommand, T as Theme, U as CardSize, V as JsonValue, W as DeviceFieldFilter, _ as OutsideTarget, _t as EntityId, a as DeviceView, b as PluralEnglish, c as EntityPicture, d as History, f as HistoryQuery, g as OpenEntityCard, h as Locale, i as AreaView, j as TranslationValues, k as Translate, l as EntityView, m as LinkAttributes, n as AreaDraft, o as EntitiesFilter, p as HistoryWindow, r as AreaKind, s as EntityCardView, t as AreaActions, u as FormatReading, v as PictureOptions, w as TelemetryQuery, x as ReadingText, y as PlatformTarget$1, z as JsonObject } from "./chunks/types.js";
import { C as FormValues, H as ValueOfField, c as EntityTypeDefinition, i as ArgsOf, l as ValuesOf, s as CommandsOf, t as SettingsDefinition } from "./chunks/settings.js";
import { n as CardProps, o as PageProps, r as EntityViewProps, t as BackgroundProps } from "./chunks/props.js";
import { ComponentType, ReactElement, ReactNode } from "react";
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
 * Writes the readings of entities as the interface does everywhere: the closest unit of their scale,
 * or what their owner chose.
 *
 * A figure the extension works out itself - a sum, a forecast - is its own to write.
 *
 * @returns The writer: `format(entity).text`.
 */
export declare function useFormatReading(): FormatReading;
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
//#region src/ui/types.d.ts
/** The package drawn. */
type PackageInfo = {
  readonly id: string;
  readonly version: string;
  readonly name: string;
};
/** One of the package's custom entities, live and typed. */
type CustomEntityState<TType extends EntityTypeDefinition> = {
  /** Its values, or undefined while it is not known. */
  readonly values: ValuesOf<TType> | undefined;
  readonly isAvailable: boolean;
  readonly lastChanged: string | null;
  /**
   * Sends it one of its type's commands.
   *
   * @param command - The command's id.
   * @param args - Its arguments.
   * @returns Once the platform took it.
   */
  readonly send: <TCommand extends CommandsOf<TType>>(command: TCommand, args: ArgsOf<TType, TCommand>) => Promise<void>;
};
/** A read of one of the package's methods. */
type RpcState<TData> = {
  readonly data: TData | undefined;
  readonly error: Error | null;
  readonly isLoading: boolean;
  /** Reads it again. */
  readonly refetch: () => void;
};
/** How a read of a method is made. */
type RpcOptions = {
  /** Reads it again every so often. */
  readonly refetchIntervalMs?: number;
  /** False holds the read back. */
  readonly isEnabled?: boolean;
};
/** How a live topic is followed. */
type LiveOptions = {
  /** False stops following it. */
  readonly isEnabled?: boolean;
};
/** A live topic of the package's server, as it stands. */
type LiveState<TData> = {
  /** The last message on it: the retained one at first, if there is one; undefined until then. */
  readonly data: TData | undefined;
  /** Whether the interface's socket is open: messages sent while it is not are lost. */
  readonly isConnected: boolean;
};
/**
 * Sends the package's server a message on a topic (`ctx.live.onMessage`), over the interface's
 * socket; nothing answers it.
 */
type PackageSend = (topic: string, data: JsonValue) => void;
/** A call of one of the package's methods, on demand. */
type PackageCall = <TData = JsonValue>(method: string, input?: JsonValue) => Promise<TData>;
/** How a mutation is made. */
type MutationOptions = {
  /** The methods whose reads it refreshes once done; all of the package's when not said. */
  readonly invalidates?: readonly string[];
};
/** A call that changes something, with its state. */
type Mutation<TInput, TOutput> = {
  /**
   * Calls the method.
   *
   * @param input - What it is handed.
   * @returns What it answered.
   */
  readonly mutate: (input: TInput) => Promise<TOutput>;
  readonly isPending: boolean;
  readonly error: Error | null;
  /** Forgets the last error. */
  readonly reset: () => void;
};
/** The keys of the settings whose field is a secret. */
type SecretKeys<TFields> = { [TKey in keyof TFields]: TFields[TKey] extends {
  readonly kind: 'secret';
} ? TKey : never; }[keyof TFields];
/** The settings as the interface reads them: a secret is whether one is saved. */
type VisibleSettings<TSettings> = TSettings extends SettingsDefinition<infer TFields> ? Omit<FormValues<TFields>, SecretKeys<TFields>> & Readonly<Record<SecretKeys<TFields>, boolean>> : JsonObject;
/** Some of the settings to save: a secret as text. */
type SettingsPatch<TSettings> = TSettings extends SettingsDefinition<infer TFields> ? { readonly [TKey in keyof TFields]?: ValueOfField<TFields[TKey]>; } : JsonObject;
/** The package's settings, to show and change. */
type PackageSettings<TSettings> = {
  /** Every setting; while they are being read, the declared defaults. */
  readonly values: VisibleSettings<TSettings>;
  /** Whether what was saved is still being read. */
  readonly isLoading: boolean;
  /**
   * Saves some of them; a change of a field that is not live restarts the package.
   *
   * @param patch - What changes.
   * @returns Once saved.
   */
  readonly update: (patch: SettingsPatch<TSettings>) => Promise<void>;
  readonly isUpdating: boolean;
  /** Whether the viewer may change them (`package:configure`). */
  readonly canEdit: boolean;
  readonly error: Error | null;
};
/** Where the package's page is: a path of its own, under the platform's address for it. */
type PackageRoute = {
  /** `/clips/42`, `/` at the page's root. */
  readonly path: string;
  readonly segments: readonly string[];
  readonly query: URLSearchParams;
};
/** Goes to a path of the package's page. */
type PackageNavigate = (to: string, options?: {
  readonly replace?: boolean;
}) => void;
/**
 * A place of the platform, named by what it is: its address is the platform's. An entity opens
 * as its card, over the page that is open; `view` raises one of its sheets. A package may also
 * name a package's page.
 */
type PlatformTarget = PlatformTarget$1 | {
  readonly kind: 'package';
  readonly packageId: string;
};
/** Goes to a place of the platform, a package's page among them. */
type PlatformNavigate = (target: PlatformTarget) => void;
/** A link to a place of the platform, a package's page among them. */
type PlatformLinkProps = LinkAttributes & {
  readonly to: PlatformTarget;
};
/** A link to a path of the package's page. */
type PackageLinkProps = LinkAttributes & {
  readonly to: string;
  readonly replace?: boolean;
};
/** What the header of the package's page shows. */
type PageActionsProps = {
  readonly children?: ReactNode;
};
/**
 * A window of the package floating over the interface's pages, in a corner of the page beside the
 * rail: one a package, thrown from corner to corner, hidden on the package's own page and on a
 * phone.
 */
type FloatingProps = {
  /** Whether it is shown. */
  readonly open: boolean;
  /** What a screen reader calls it, in the viewer's language. */
  readonly label: string;
  /** What closing it does; without it the window has no close button. */
  readonly onClose?: () => void;
  readonly children?: ReactNode;
};
/**
 * What a page draws behind itself: the interface lays it across the whole page - under the rail,
 * behind the header - and the package says only what it looks like.
 */
type PageBackdropProps = {
  /**
   * How tall it is from the page's top, in pixels: 640 when not said. Never more than the page
   * shows, so a backdrop never makes a page scroll.
   */
  readonly height?: number;
  /** Whether it scrolls with the page (`scroll`, when not said) or stays where it is (`fixed`). */
  readonly attach?: 'scroll' | 'fixed';
  /** Whether its foot fades into the page's ground: true when not said. */
  readonly fade?: boolean;
  readonly children?: ReactNode;
};
/**
 * How a page takes its room: `flow` grows with what it holds and the interface scrolls it; `fill`
 * is exactly as tall as the room under the header, and scrolls only where it says so
 * (`PageScroll`).
 */
type PageLayout = 'flow' | 'fill';
/** The theme a page is drawn in: `auto` is the viewer's, `dark` and `light` hold whatever theirs is. */
type PageScheme = 'auto' | 'dark' | 'light';
/**
 * A part of a `fill` page that scrolls on its own, to the page's edges, with the interface's
 * scrollbar.
 */
type PageScrollProps = {
  /** The package's own classes for it - a mask that fades its top edge, a gap. */
  readonly className?: string;
  readonly children?: ReactNode;
};
/** What the foot of the page holds: the package's buttons, kept in view. */
type PageBarProps = {
  readonly children?: ReactNode;
};
/** What scrolls the page: the `PageScroll` around the caller, or else the page itself. */
type PageScroller = {
  /** The element; null outside a page. */
  readonly element: HTMLElement | null;
  /** Scrolls it, as `Element.scrollTo` does; nothing outside a page. */
  readonly scrollTo: (options: ScrollToOptions) => void;
};
/**
 * What the interface lends to implement `/ui`'s package-only part, under
 * `@nebulahome/package-sdk/ui@2`. `usePlatformNavigate` and `PlatformLink` are here as well as
 * among the shared hooks: a package may also name a package's page.
 */
type PackageUiHost = {
  readonly usePackage: () => PackageInfo;
  readonly useCustomEntity: <TType extends EntityTypeDefinition>(type: TType, entityId: EntityId) => CustomEntityState<TType>;
  readonly usePackageRpc: <TData = JsonValue>(method: string, input?: JsonValue, options?: RpcOptions) => RpcState<TData>;
  readonly usePackageCall: () => PackageCall;
  readonly usePackageMutation: <TInput extends JsonValue | undefined, TOutput = JsonValue>(method: string, options?: MutationOptions) => Mutation<TInput, TOutput>;
  readonly usePackageSettings: <TSettings extends SettingsDefinition | undefined = undefined>(settings?: TSettings) => PackageSettings<TSettings>;
  readonly usePackageLive: <TData = JsonValue>(topic: string, options?: LiveOptions) => LiveState<TData>;
  readonly usePackageSend: () => PackageSend;
  readonly usePageId: () => string;
  readonly usePackageRoute: () => PackageRoute;
  readonly usePackageNavigate: () => PackageNavigate;
  readonly usePlatformNavigate: () => PlatformNavigate;
  readonly PackageLink: ComponentType<PackageLinkProps>;
  readonly PlatformLink: ComponentType<PlatformLinkProps>;
  readonly PageActions: ComponentType<PageActionsProps>;
  readonly Floating: ComponentType<FloatingProps>;
  readonly PageBackdrop: ComponentType<PageBackdropProps>;
  readonly PageScroll: ComponentType<PageScrollProps>;
  readonly PageBar: ComponentType<PageBarProps>;
  readonly usePageLayout: (layout: PageLayout) => void;
  readonly usePageScheme: (scheme: PageScheme) => void;
  readonly usePageScroller: () => PageScroller;
};
//#endregion
//#region src/ui/index.d.ts
/**
 * The package drawn.
 *
 * @returns Its id, release and name.
 */
export declare function usePackage(): PackageInfo;
/**
 * One of the package's custom entities, live and typed by its entity type.
 *
 * @param type - The entity type.
 * @param entityId - The entity.
 * @returns Its values, its availability, and a way to send it commands.
 */
export declare function useCustomEntity<TType extends EntityTypeDefinition>(type: TType, entityId: EntityId): CustomEntityState<TType>;
/**
 * Reads one of the package's methods, again when the input changes.
 *
 * @param method - The method.
 * @param input - What it is handed.
 * @param options - How often, and whether at all.
 * @returns The data, the error, whether it loads, and a way to read it again.
 */
export declare function usePackageRpc<TData = JsonValue>(method: string, input?: JsonValue, options?: RpcOptions): RpcState<TData>;
/**
 * Calls the package's methods on demand.
 *
 * @returns What calls one.
 */
export declare function usePackageCall(): PackageCall;
/**
 * A method that changes something: its call, whether it runs, its error. Once done, the
 * package's reads are refreshed.
 *
 * @param method - The method.
 * @param options - Which reads it refreshes.
 * @returns The mutation.
 */
export declare function usePackageMutation<TInput extends JsonValue | undefined, TOutput = JsonValue>(method: string, options?: MutationOptions): Mutation<TInput, TOutput>;
/**
 * The package's settings, to show and - for whoever may configure it - to change.
 *
 * @param settings - Their declaration, for their types; plain JSON without it.
 * @returns Their values, a way to save some, and whether the viewer may.
 */
export declare function usePackageSettings<TSettings extends SettingsDefinition | undefined = undefined>(settings?: TSettings): PackageSettings<TSettings>;
/**
 * Follows a live topic of the package's server (`ctx.live.publish`), over the interface's own
 * socket: the retained message at once, then every message as it is sent, with no polling and
 * no HTTP rate limit. Every component following one topic shares one subscription.
 *
 * @param topic - The topic.
 * @param options - Whether to follow it.
 * @returns The last message, and whether the socket is open.
 */
export declare function usePackageLive<TData = JsonValue>(topic: string, options?: LiveOptions): LiveState<TData>;
/**
 * Sends the package's server messages over the interface's socket (`ctx.live.onMessage`): for
 * what goes often and wants no answer. A call that wants one stays `usePackageCall`.
 *
 * @returns What sends one.
 */
export declare function usePackageSend(): PackageSend;
/**
 * The id of this open interface - its page, a card, its background, a floating window, in this
 * tab - as the package's server hears it in `ctx.live.onPresence` and in a live message's
 * `pageId`: what ties a message to the page that sent it, and a page's going to its `closed`.
 * New each time the interface mounts, and the same across its socket's reconnections. Empty
 * outside an interface - a component's unit test.
 *
 * @returns The id.
 */
export declare function usePageId(): string;
/**
 * Where the package's page is.
 *
 * @returns Its path, segments and query.
 */
export declare function usePackageRoute(): PackageRoute;
/**
 * Goes to a path of the package's page.
 *
 * @returns What goes there.
 */
export declare function usePackageNavigate(): PackageNavigate;
/**
 * Goes to a place of the platform, a package's page among them.
 *
 * @returns What goes there.
 */
export declare function usePlatformNavigate(): PlatformNavigate;
/**
 * A link to a path of the package's page, from its page, a card or a view.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
export declare function PackageLink(props: PackageLinkProps): ReactElement;
/**
 * A link to a place of the platform, a package's page among them.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
export declare function PlatformLink(props: PlatformLinkProps): ReactElement;
/**
 * Buttons and links drawn in the header of the package's page, in place of the platform's own:
 * the page's actions, beside its title. On a card or a view it draws nothing.
 *
 * @param props - What the header shows.
 * @returns The actions.
 */
export declare function PageActions(props: PageActionsProps): ReactElement;
/**
 * A window floating over the interface's pages, from the package's background, page or card -
 * drawn while the component that draws it is, so a background's outlives every page. The
 * interface gives the frame, the throwing from corner to corner and the close button; what is
 * inside is the package's own.
 *
 * @param props - Whether it is shown, what it is called, what closing it does, and what it holds.
 * @returns The window.
 */
export declare function Floating(props: FloatingProps): ReactElement;
/**
 * Draws behind the package's page: the interface lays it across the whole page - under the rail,
 * behind the header - scrolling with it or staying put, its foot fading into the page's ground.
 * The package says only what it looks like; one at a time, the last one drawn shown. On a card
 * or a view it draws nothing.
 *
 * @param props - How tall it is, whether it scrolls, whether it fades, and what it holds.
 * @returns The backdrop.
 */
export declare function PageBackdrop(props: PageBackdropProps): ReactElement;
/**
 * A part of a `fill` page that scrolls on its own: the rest of its parent's height, its scrolling
 * reaching the page's edges with the interface's scrollbar. In a `flow` page it is a plain box.
 *
 * @param props - The package's classes for it, and what it holds.
 * @returns The box.
 */
export declare function PageScroll(props: PageScrollProps): ReactElement;
/**
 * Keeps the package's buttons in view at the foot of its page - Cancel and Save, say - in the
 * interface's bar. One at a time, the last one drawn shown; on a card or a view it draws nothing.
 *
 * @param props - What the bar holds.
 * @returns The bar.
 */
export declare function PageBar(props: PageBarProps): ReactElement;
/**
 * Says how the package's page takes its room, while the caller is drawn: `fill` makes it exactly
 * as tall as the room under the header (at least 320 px; on a shorter window the page scrolls),
 * `flow` - how a page starts - lets it grow. The last caller drawn wins; a card or a view is not
 * changed.
 *
 * @param layout - `flow` or `fill`.
 */
export declare function usePageLayout(layout: PageLayout): void;
/**
 * Holds the package's page in one theme, while the caller is drawn: `dark` or `light` whatever the
 * viewer's, `auto` theirs. The header, the backdrop, the bar and the package's dialogs follow; the
 * rail and the interface's own dialogs stay in the viewer's.
 *
 * @param scheme - `auto`, `dark` or `light`.
 */
export declare function usePageScheme(scheme: PageScheme): void;
/**
 * What scrolls the page where the caller is - the `PageScroll` around it, or else the page: to
 * scroll to the top on arrival, or along while something is dragged. Never look for it among the
 * interface's elements.
 *
 * @returns The element, null outside a page, and a `scrollTo`.
 */
export declare function usePageScroller(): PageScroller;
//#endregion
export type { AreaActions, AreaDraft, AreaKind, AreaView, BackgroundProps, CardProps, CardSize, ChangeCause, CustomEntityState, DeviceFieldFilter, DeviceView, EntitiesFilter, EntityCardView, EntityFieldFilter, EntityPicture, EntityView, EntityViewProps, ExtensionSource, FloatingProps, FormatReading, History, HistoryQuery, HistorySeries, HistoryWindow, LinkAttributes, LiveOptions, LiveState, Locale, Mutation, MutationOptions, OpenEntityCard, OutsideTarget, PackageCall, PackageInfo, PackageLinkProps, PackageNavigate, PackageRoute, PackageSend, PackageSettings, PackageUiHost, PageActionsProps, PageBackdropProps, PageBarProps, PageLayout, PageProps, PageScheme, PageScrollProps, PageScroller, PictureOptions, PlatformLinkProps, PlatformNavigate, PlatformTarget, PluralEnglish, ReadingText, RpcOptions, RpcState, SendCommand, SettingsPatch, StateHistoryPoint, Telemetry, TelemetryPoint, TelemetryQuery, TelemetryResolution, Theme, ThemeColors, ToastMessage, Toasts, Translate, Translation, TranslationValues, UiHooksHost, Viewer, VisibleSettings };