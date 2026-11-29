import { $ as CommandableCapability, J as CapabilityCommands, U as ValueOfField, Z as CapabilityState, d as EntityTypeDefinition, f as ValuesOf, ht as EntityId, i as SettingsDefinition, mt as EntityDomain, r as JsonValue, s as ArgsOf, t as JsonObject, tt as DeclaredCapabilities, u as CommandsOf, w as FormValues } from "./json.js";
import { a as TelemetryResolution, i as TelemetryPoint, n as HistorySeries, r as StateHistoryPoint } from "./history.js";
import { AnchorHTMLAttributes, ComponentType, ReactNode, RefObject } from "react";
//#region src/ui/types.d.ts
/** The package drawn. */
type PackageInfo = {
  readonly id: string;
  readonly version: string;
  readonly name: string;
};
/** One entity of the house, as the interface shows it. */
type EntityView = {
  readonly entityId: EntityId;
  readonly domain: EntityDomain;
  readonly name: string;
  readonly icon: string | null;
  readonly deviceId: string | null;
  /** Its area's key - the entity's own, else its device's - as {@link AreaView} `key` says it. */
  readonly areaId: string | null;
  /**
   * What it declares it can do, with the device's limits: a cover's tilt, a thermostat's range
   * and modes, a select's options. Since 1.2.
   */
  readonly capabilities: DeclaredCapabilities;
  readonly state: CapabilityState;
  readonly attributes: JsonObject;
  readonly isAvailable: boolean;
  readonly lastChanged: string;
  readonly unitOfMeasurement: string | null;
  readonly deviceClass: string | null;
  readonly displayPrecision: number | null;
};
/** A window of the past: between two moments (ISO 8601), or the last so many milliseconds. */
type HistoryWindow = {
  readonly from: string;
  readonly to: string;
} | {
  readonly lastMs: number;
};
/** Which entities' past `useStateHistory` reads, over which window. Since 1.2. */
type HistoryQuery = {
  /** At most 64. */
  readonly entityIds: readonly EntityId[];
  readonly window: HistoryWindow;
  /** False holds the read back. */
  readonly isEnabled?: boolean;
  /** Reads it again every so often; a window of the last so many milliseconds moves with it. */
  readonly refetchIntervalMs?: number;
};
/** Which entities' readings `useTelemetry` reads: `auto` picks the resolution by the window. */
type TelemetryQuery = HistoryQuery & {
  readonly resolution?: TelemetryResolution | 'auto';
};
/** A read of the past, as it stands. */
type History<TPoint> = {
  /** Each entity's points, oldest first; empty while it loads. */
  readonly series: HistorySeries<TPoint>;
  /** The window read, in milliseconds since the epoch; undefined before the first answer. */
  readonly window: {
    readonly from: number;
    readonly to: number;
  } | undefined;
  /** The entities whose window held more than one read returns: their oldest points are gone. */
  readonly truncated: readonly EntityId[];
  readonly isLoading: boolean;
  readonly error: Error | null;
  /** Reads it again. */
  readonly refetch: () => void;
};
/** A read of readings, and the resolution it was read at. */
type Telemetry = History<TelemetryPoint> & {
  readonly resolution: TelemetryResolution;
};
/** What kind of place an area is. */
type AreaKind = 'house' | 'floor' | 'room';
/** One area of the house: the house itself, a floor, a room. Since 1.2. */
type AreaView = {
  /** What `EntityView.areaId` names it by. */
  readonly key: string;
  readonly name: string;
  readonly kind: AreaKind;
  /** The floor a room is on, the house a floor is in; null for the house. */
  readonly parentKey: string | null;
  readonly icon: string | null;
  readonly sortOrder: number;
  /** A floor's storey: 0 the ground floor, -1 the one below; null for the rest. */
  readonly level: number | null;
  /** The house's position, when the owner has set it; null for the rest. */
  readonly latitude: number | null;
  readonly longitude: number | null;
};
/** A floor or a room to add to the house. Since 1.3. */
type AreaDraft = {
  readonly kind: 'floor' | 'room';
  readonly name: string;
  /** The house a floor is in, the floor a room is on. */
  readonly parentKey: string;
  /** A floor's storey: 0 the ground floor, -1 the one below. */
  readonly level?: number;
};
/** Changes to the house's areas, with the viewer's permissions. Since 1.3. */
type AreaActions = {
  /** Whether the viewer may change the areas (`area:write`). */
  readonly canEdit: boolean;
  /** Adds a floor or a room; its key comes from its name. */
  readonly create: (draft: AreaDraft) => Promise<AreaView>;
  readonly rename: (key: string, name: string) => Promise<void>;
  /** Moves a floor to another storey. */
  readonly setLevel: (key: string, level: number) => Promise<void>;
  /** Removes an area and everything under it. */
  readonly remove: (key: string) => Promise<void>;
};
/** How a picture is fetched. */
type PictureOptions = {
  /** A camera's still is fetched again this often; 15 seconds when not said, at least 2. */
  readonly refreshMs?: number;
  /** False holds it back. */
  readonly isEnabled?: boolean;
};
/** A camera's latest still, or an image entity's picture, as an address an `<img>` shows. */
type EntityPicture = {
  /** Null before there is one, or when the entity has none. */
  readonly url: string | null;
  readonly isLoading: boolean;
  readonly error: Error | null;
};
/** Which entities `useEntities` reads. */
type EntitiesFilter = {
  /** Whose: the package's own (the default), anyone's, or another package's by id. */
  readonly owner?: 'self' | 'any' | (string & Record<never, never>);
  readonly domain?: EntityDomain;
  readonly entityIds?: readonly EntityId[];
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
/** What sending a command takes. */
type SendCommand = <TName extends CommandableCapability>(entityId: EntityId, capability: TName, command: CapabilityCommands[TName]) => Promise<void>;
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
/** How a live topic is followed. Since 1.5. */
type LiveOptions = {
  /** False stops following it. */
  readonly isEnabled?: boolean;
};
/** A live topic of the package's server, as it stands. Since 1.5. */
type LiveState<TData> = {
  /** The last message on it: the retained one at first, if there is one; undefined until then. */
  readonly data: TData | undefined;
  /** Whether the interface's socket is open: messages sent while it is not are lost. */
  readonly isConnected: boolean;
};
/**
 * Sends the package's server a message on a topic (`ctx.live.onMessage`), over the interface's
 * socket; nothing answers it. Since 1.5.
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
/** Who is looking. */
type Viewer = {
  readonly userId: string;
  readonly username: string;
  readonly role: string;
  /**
   * Says whether the viewer holds a permission.
   *
   * @param permission - Its name: `package:configure`, `entity:control`.
   * @returns True when they do.
   */
  readonly can: (permission: string) => boolean;
};
/** The viewer's language and time zone, for `Intl`. */
type Locale = {
  readonly locale: string;
  readonly timeZone: string;
};
/** A plural's English: the form for one, and the form for any other number. */
type PluralEnglish = {
  readonly one: string;
  readonly other: string;
};
/** What fills a string's `{{placeholders}}`; `count` also picks a plural's form. */
type TranslationValues = Readonly<Record<string, string | number>>;
/**
 * Says one of the package's strings in the viewer's language.
 *
 * The key is looked up in the package's catalogue for that language (`locales/it.json`); when it
 * is not there, the English given here is said instead. A plural takes its English as
 * `{ one, other }` and the number as `count`: each language's catalogue holds the forms it needs.
 */
type Translate = (key: string, english: string | PluralEnglish, values?: TranslationValues) => string;
/** The package's strings, in the viewer's language. */
type Translation = {
  readonly t: Translate;
  /** The language they are said in, `it`: the viewer's, whether or not the package has it. */
  readonly locale: string;
};
/** Which theme the interface draws in. */
type Theme = {
  readonly scheme: 'light' | 'dark';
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
 * A sheet an entity's card may open with: its settings, or its history. Since 1.9.
 */
type EntityCardView = 'settings' | 'history';
/**
 * A place of the platform, named by what it is: its address is the platform's. An entity opens
 * as its card, over the page that is open; `view` raises one of its sheets (since 1.9).
 */
type PlatformTarget = {
  readonly kind: 'entity';
  readonly entityId: EntityId;
  readonly view?: EntityCardView;
} | {
  readonly kind: 'device';
  readonly deviceId: string;
} | {
  readonly kind: 'package';
  readonly packageId: string;
} | {
  readonly kind: 'dashboard';
  readonly dashboardId?: string;
};
/** Goes to a place of the platform. */
type PlatformNavigate = (target: PlatformTarget) => void;
/**
 * Opens an entity's card - the dialog the platform draws for every entity, with its controls,
 * history and settings - over the page that is open, as a tap on an entity anywhere in the
 * interface does. Since 1.9.
 */
type OpenEntityCard = (entityId: EntityId, options?: {
  readonly view?: EntityCardView;
}) => void;
/** What a link takes besides where it goes: an anchor's attributes, but its address. */
type LinkAttributes = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  readonly children?: ReactNode;
};
/** A link to a path of the package's page. */
type PackageLinkProps = LinkAttributes & {
  readonly to: string;
  readonly replace?: boolean;
};
/** A link to a place of the platform. */
type PlatformLinkProps = LinkAttributes & {
  readonly to: PlatformTarget;
};
/** What the header of the package's page shows. Since 1.3. */
type PageActionsProps = {
  readonly children?: ReactNode;
};
/**
 * A window of the package floating over the interface's pages, in a corner of the page beside the
 * rail: one a package, thrown from corner to corner, hidden on the package's own page and on a
 * phone. Since 1.6.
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
 * behind the header - and the package says only what it looks like. Since 1.17.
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
 * (`PageScroll`). Since 1.17.
 */
type PageLayout = 'flow' | 'fill';
/**
 * The theme a page is drawn in: `auto` is the viewer's, `dark` and `light` hold whatever theirs
 * is. Since 1.17.
 */
type PageScheme = 'auto' | 'dark' | 'light';
/**
 * A part of a `fill` page that scrolls on its own, to the page's edges, with the interface's
 * scrollbar. Since 1.17.
 */
type PageScrollProps = {
  /** The package's own classes for it - a mask that fades its top edge, a gap. */
  readonly className?: string;
  readonly children?: ReactNode;
};
/** What the foot of the page holds: the package's buttons, kept in view. Since 1.17. */
type PageBarProps = {
  readonly children?: ReactNode;
};
/**
 * What scrolls the page: the `PageScroll` around the caller, or else the page itself. Since 1.17.
 */
type PageScroller = {
  /** The element; null outside a page. */
  readonly element: HTMLElement | null;
  /** Scrolls it, as `Element.scrollTo` does; nothing outside a page. */
  readonly scrollTo: (options: ScrollToOptions) => void;
};
/**
 * The interface's colours, as drawn where the package is - its page's scheme included - each one
 * an `rgb()` or `color()` a canvas takes: `{ '--color-primary': 'rgb(124, 134, 255)' }`. Since
 * 1.17.
 */
type ThemeColors = Readonly<Record<`--color-${string}`, string>>;
/** What a toast says. Since 1.4. */
type ToastMessage = {
  /** A few words, no full stop. */
  readonly title: string;
  /** One or two lines. */
  readonly message?: string;
  /** The one thing to do about it; doing it closes the toast. */
  readonly action?: {
    readonly label: string;
    readonly onSelect: () => void;
  };
};
/**
 * Shows one of the interface's toasts, one function per kind: bottom right, three at a time, the
 * rest waiting their turn; the same toast twice is shown once. Since 1.4.
 */
type Toasts = {
  /** Confirms what was just done; stays 4 s. */
  readonly success: (message: ToastMessage) => void;
  /** Something that needs a look, not right now; stays 8 s. */
  readonly warning: (message: ToastMessage) => void;
  /** Something that failed; stays 10 s. */
  readonly error: (message: ToastMessage) => void;
  /** Something that started or changed; stays 6 s. */
  readonly info: (message: ToastMessage) => void;
};
/** What the interface lends to implement `/ui`. */
type UiHost = {
  readonly usePackage: () => PackageInfo;
  readonly useEntity: (entityId: EntityId) => EntityView | undefined;
  readonly useEntities: (filter?: EntitiesFilter) => readonly EntityView[];
  readonly useCustomEntity: <TType extends EntityTypeDefinition>(type: TType, entityId: EntityId) => CustomEntityState<TType>;
  readonly useCommand: () => SendCommand;
  readonly usePackageRpc: <TData = JsonValue>(method: string, input?: JsonValue, options?: RpcOptions) => RpcState<TData>;
  readonly usePackageCall: () => PackageCall;
  readonly usePackageMutation: <TInput extends JsonValue | undefined, TOutput = JsonValue>(method: string, options?: MutationOptions) => Mutation<TInput, TOutput>;
  readonly usePackageSettings: <TSettings extends SettingsDefinition | undefined = undefined>(settings?: TSettings) => PackageSettings<TSettings>;
  readonly useViewer: () => Viewer;
  readonly useLocale: () => Locale;
  /** Since 1.1. */
  readonly useTranslation: () => Translation;
  /** Since 1.2. */
  readonly useStateHistory: (query: HistoryQuery) => History<StateHistoryPoint>;
  /** Since 1.2. */
  readonly useTelemetry: (query: TelemetryQuery) => Telemetry;
  /** Since 1.2. */
  readonly useAreas: () => readonly AreaView[];
  /** Since 1.2. */
  readonly useEntityPicture: (entityId: EntityId, options?: PictureOptions) => EntityPicture;
  readonly useTheme: () => Theme;
  readonly usePortalContainer: () => HTMLElement | null;
  readonly usePackageRoute: () => PackageRoute;
  readonly usePackageNavigate: () => PackageNavigate;
  readonly usePlatformNavigate: () => PlatformNavigate;
  readonly PackageLink: ComponentType<PackageLinkProps>;
  readonly PlatformLink: ComponentType<PlatformLinkProps>;
  /** Since 1.3. */
  readonly PageActions: ComponentType<PageActionsProps>;
  /** Since 1.3. */
  readonly useAreaActions: () => AreaActions;
  /** Since 1.4. */
  readonly useToast: () => Toasts;
  /** Since 1.5. */
  readonly usePackageLive: <TData = JsonValue>(topic: string, options?: LiveOptions) => LiveState<TData>;
  /** Since 1.5. */
  readonly usePackageSend: () => PackageSend;
  /** Since 1.6. */
  readonly Floating: ComponentType<FloatingProps>;
  /** Since 1.9. */
  readonly useEntityCard: () => OpenEntityCard;
  /** Since 1.10. */
  readonly useClickOutside: (target: OutsideTarget, onOutside: () => void, isEnabled?: boolean) => void;
  /** Since 1.10. */
  readonly useEscape: (onEscape: () => void, isEnabled?: boolean) => void;
  /** Since 1.10. */
  readonly useNow: (everyMs?: number) => number;
  /** Since 1.17. */
  readonly PageBackdrop: ComponentType<PageBackdropProps>;
  /** Since 1.17. */
  readonly PageScroll: ComponentType<PageScrollProps>;
  /** Since 1.17. */
  readonly PageBar: ComponentType<PageBarProps>;
  /** Since 1.17. */
  readonly usePageLayout: (layout: PageLayout) => void;
  /** Since 1.17. */
  readonly usePageScheme: (scheme: PageScheme) => void;
  /** Since 1.17. */
  readonly usePageScroller: () => PageScroller;
  /** Since 1.17. */
  readonly useThemeColors: () => ThemeColors;
  /** Since 1.17. */
  readonly useUnsavedGuard: (isDirty: boolean) => void;
  /** Since 1.17. */
  readonly useReducedMotion: () => boolean;
  /** Since 1.18. */
  readonly usePageId: () => string;
};
/**
 * What a press may land in without being one outside: one element, or several that count as
 * inside together - a panel and the button that opens it. Since 1.10.
 */
type OutsideTarget = RefObject<Element | null> | readonly RefObject<Element | null>[];
//#endregion
export { UiHost as $, PageBarProps as A, RpcOptions as B, PackageLinkProps as C, PackageSettings as D, PackageSend as E, PictureOptions as F, TelemetryQuery as G, SendCommand as H, PlatformLinkProps as I, ToastMessage as J, Theme as K, PlatformNavigate as L, PageScheme as M, PageScrollProps as N, PageActionsProps as O, PageScroller as P, TranslationValues as Q, PlatformTarget as R, PackageInfo as S, PackageRoute as T, SettingsPatch as U, RpcState as V, Telemetry as W, Translate as X, Toasts as Y, Translation as Z, Mutation as _, CustomEntityState as a, OutsideTarget as b, EntityPicture as c, History as d, Viewer as et, HistoryQuery as f, Locale as g, LiveState as h, AreaView as i, PageLayout as j, PageBackdropProps as k, EntityView as l, LiveOptions as m, AreaDraft as n, EntitiesFilter as o, HistoryWindow as p, ThemeColors as q, AreaKind as r, EntityCardView as s, AreaActions as t, VisibleSettings as tt, FloatingProps as u, MutationOptions as v, PackageNavigate as w, PackageCall as x, OpenEntityCard as y, PluralEnglish as z };