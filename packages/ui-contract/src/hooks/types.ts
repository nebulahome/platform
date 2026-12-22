/**
 * What the hooks and links both SDKs share give, and the object the interface lends to implement
 * them ({@link UiHooksHost}). The interface's implementation is type-checked against `UiHooksHost`,
 * so the contract and the interface cannot drift apart without one of them failing to build.
 */
import type { AnchorHTMLAttributes, ComponentType, ReactNode, RefObject } from 'react';

import type {
  CapabilityCommands,
  CapabilityState,
  CommandableCapability,
  DeclaredCapabilities,
} from '../capabilities.js';
import type { EntityDomain, EntityId } from '../entities.js';
import type {
  HistorySeries,
  StateHistoryPoint,
  TelemetryPoint,
  TelemetryResolution,
} from '../history.js';
import type { JsonObject } from '../json.js';

/** One entity of the house, as the interface shows it. */
export type EntityView = {
  readonly entityId: EntityId;
  readonly domain: EntityDomain;
  readonly name: string;
  readonly icon: string | null;

  /** Its device, by the id `useDevice` takes; null for an entity of no device. */
  readonly deviceId: string | null;

  /**
   * What it is on its device - `power`, `outlet` - as its integration declares it; for a
   * package's entity, its object id. Null for an alias, a calendar, a system or a container
   * entity.
   */
  readonly key: string | null;

  /** Which repetition of its key it is, from 1; null for a key its device has once. */
  readonly index: number | null;

  /** Its area's key - the entity's own, else its device's - as {@link AreaView} `key` says it. */
  readonly areaId: string | null;

  /**
   * What it declares it can do, with the device's limits: a cover's tilt, a thermostat's range
   * and modes, a select's options.
   */
  readonly capabilities: DeclaredCapabilities;

  readonly state: CapabilityState;
  readonly attributes: JsonObject;
  readonly isAvailable: boolean;
  readonly lastChanged: string;
  /**
   * The unit its number is stored in, whatever the unit it is read in: what to compute with.
   * `useFormatReading` writes it as the house reads it.
   */
  readonly unitOfMeasurement: string | null;
  readonly deviceClass: string | null;

  /** The decimals of a number without a class, when its integration says. */
  readonly displayPrecision: number | null;
};

/** A reading, written as the interface writes it. */
export type ReadingText = {
  /** The number, in the viewer's language: "1.5"; a dash when there is none. */
  readonly figure: string;

  /** Its unit: "GB"; null when it has none. */
  readonly unit: string | null;

  /** Both: "1.5 GB", "62%". */
  readonly text: string;
};

/** Writes the numbers of entities as the whole interface does. */
export type FormatReading = {
  /**
   * Writes a number of an entity - a numeric sensor's, a thermostat's temperature - in the closest
   * unit of its scale, or in the unit and the decimals its owner chose, and in the units of the
   * house. A number a person sets, a `number` entity's, is written in its own unit. Other entities
   * have no number: left without a `value`, they are written as a dash.
   *
   * @param entity - The entity.
   * @param value - The number, as the entity stores it: in its `unitOfMeasurement`, or in °C for a
   * thermostat. Its reading now when left out.
   * @param unit - The unit to write it in, to keep the numbers of one chart alike: that of the
   * largest of them, `format(entity, largest).unit`.
   * @returns The reading.
   */
  (entity: EntityView, value?: number, unit?: string | null): ReadingText;

  /**
   * Writes how far a reading moved: 0.5 °C is 0.9 °F, where the temperature 0.5 °C is 32.9.
   *
   * @param entity - The entity.
   * @param change - The difference between two of its numbers as it stores them, whatever its sign.
   * @returns It without its sign, in the unit it reads best in; null when it rounds to nothing.
   */
  readonly change: (entity: EntityView, change: number) => ReadingText | null;
};

/**
 * One device of the house, live, as a card reads it: what it is, and its entities by their key
 * and index. A device reached more than one way is one device: its entities are those that lead.
 */
export type DeviceView = {
  /** Its id: what a `device` option holds, the slug for an integration's device. */
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;

  /** Its room's key, as {@link AreaView} `key` says it; null for a device in no room. */
  readonly areaId: string | null;

  readonly vendorId: string;
  readonly driverId: string;

  /** The model it was recognised as, or the owner picked; null when neither happened. */
  readonly model: string | null;

  /** Whether the platform reaches it now. */
  readonly isAvailable: boolean;

  /**
   * One of its entities by its key: `entity('temperature')`, or `entity('power', 2)` for the
   * second of a repeated key.
   *
   * @param key - The key its integration declares.
   * @param index - Which repetition, from 1; none for a key the device has once.
   * @returns The entity, or undefined when the device has none by that key.
   */
  readonly entity: (key: string, index?: number) => EntityView | undefined;

  /**
   * Every entity of one key: each outlet of a power strip.
   *
   * @param key - The key its integration declares.
   * @returns Them, ordered by index; empty when there is none.
   */
  readonly entities: (key: string) => readonly EntityView[];
};

/** A window of the past: between two moments (ISO 8601), or the last so many milliseconds. */
export type HistoryWindow =
  { readonly from: string; readonly to: string } | { readonly lastMs: number };

/** Which entities' past `useStateHistory` reads, over which window. */
export type HistoryQuery = {
  /** At most 64. */
  readonly entityIds: readonly EntityId[];
  readonly window: HistoryWindow;

  /** False holds the read back. */
  readonly isEnabled?: boolean;

  /** Reads it again every so often; a window of the last so many milliseconds moves with it. */
  readonly refetchIntervalMs?: number;
};

/** Which entities' readings `useTelemetry` reads: `auto` picks the resolution by the window. */
export type TelemetryQuery = HistoryQuery & {
  readonly resolution?: TelemetryResolution | 'auto';
};

/** A read of the past, as it stands. */
export type History<TPoint> = {
  /** Each entity's points, oldest first; empty while it loads. */
  readonly series: HistorySeries<TPoint>;

  /** The window read, in milliseconds since the epoch; undefined before the first answer. */
  readonly window: { readonly from: number; readonly to: number } | undefined;

  /** The entities whose window held more than one read returns: their oldest points are gone. */
  readonly truncated: readonly EntityId[];

  readonly isLoading: boolean;
  readonly error: Error | null;

  /** Reads it again. */
  readonly refetch: () => void;
};

/** A read of readings, and the resolution it was read at. */
export type Telemetry = History<TelemetryPoint> & {
  readonly resolution: TelemetryResolution;
};

/** What kind of place an area is. */
export type AreaKind = 'house' | 'floor' | 'room';

/** One area of the house: the house itself, a floor, a room. */
export type AreaView = {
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

/** A floor or a room to add to the house. */
export type AreaDraft = {
  readonly kind: 'floor' | 'room';
  readonly name: string;

  /** The house a floor is in, the floor a room is on. */
  readonly parentKey: string;

  /** A floor's storey: 0 the ground floor, -1 the one below. */
  readonly level?: number;
};

/** Changes to the house's areas, with the viewer's permissions. */
export type AreaActions = {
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
export type PictureOptions = {
  /** A camera's still is fetched again this often; 15 seconds when not said, at least 2. */
  readonly refreshMs?: number;

  /** False holds it back. */
  readonly isEnabled?: boolean;
};

/** A camera's latest still, or an image entity's picture, as an address an `<img>` shows. */
export type EntityPicture = {
  /** Null before there is one, or when the entity has none. */
  readonly url: string | null;
  readonly isLoading: boolean;
  readonly error: Error | null;
};

/** Which entities `useEntities` reads. */
export type EntitiesFilter = {
  /** Whose: the extension's own (the default), anyone's, or a package's by id. */
  readonly owner?: 'self' | 'any' | (string & Record<never, never>);
  readonly domain?: EntityDomain;
  readonly entityIds?: readonly EntityId[];
};

/** What sending a command takes. */
export type SendCommand = <TName extends CommandableCapability>(
  entityId: EntityId,
  capability: TName,
  command: CapabilityCommands[TName],
) => Promise<void>;

/** Who is looking. */
export type Viewer = {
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
export type Locale = {
  readonly locale: string;
  readonly timeZone: string;
};

/** A plural's English: the form for one, and the form for any other number. */
export type PluralEnglish = {
  readonly one: string;
  readonly other: string;
};

/** What fills a string's `{{placeholders}}`; `count` also picks a plural's form. */
export type TranslationValues = Readonly<Record<string, string | number>>;

/**
 * Says one of the extension's strings in the viewer's language.
 *
 * The key is looked up in the extension's catalogue for that language (`locales/it.json`); when it
 * is not there, the English given here is said instead. A plural takes its English as
 * `{ one, other }` and the number as `count`: each language's catalogue holds the forms it needs.
 */
export type Translate = (
  key: string,
  english: string | PluralEnglish,
  values?: TranslationValues,
) => string;

/** The extension's strings, in the viewer's language. */
export type Translation = {
  readonly t: Translate;

  /** The language they are said in, `it`: the viewer's, whether or not the extension has it. */
  readonly locale: string;
};

/** Which theme the interface draws in. */
export type Theme = {
  readonly scheme: 'light' | 'dark';
};

/** A sheet an entity's card may open with: its settings, or its history. */
export type EntityCardView = 'settings' | 'history';

/**
 * A place of the platform, named by what it is: its address is the platform's. An entity opens
 * as its card, over the page that is open; `view` raises one of its sheets.
 */
export type PlatformTarget =
  | { readonly kind: 'entity'; readonly entityId: EntityId; readonly view?: EntityCardView }
  | { readonly kind: 'device'; readonly deviceId: string }
  | { readonly kind: 'dashboard'; readonly dashboardId?: string };

/** Goes to a place of the platform. */
export type PlatformNavigate = (target: PlatformTarget) => void;

/**
 * Opens an entity's card - the dialog the platform draws for every entity, with its controls,
 * history and settings - over the page that is open, as a tap on an entity anywhere in the
 * interface does.
 */
export type OpenEntityCard = (
  entityId: EntityId,
  options?: { readonly view?: EntityCardView },
) => void;

/** What a link takes besides where it goes: an anchor's attributes, but its address. */
export type LinkAttributes = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  readonly children?: ReactNode;
};

/** A link to a place of the platform. */
export type PlatformLinkProps = LinkAttributes & {
  readonly to: PlatformTarget;
};

/**
 * The interface's colours, as drawn where the extension is - its page's scheme included - each
 * one an `rgb()` or `color()` a canvas takes: `{ '--color-primary': 'rgb(124, 134, 255)' }`.
 */
export type ThemeColors = Readonly<Record<`--color-${string}`, string>>;

/** What a toast says. */
export type ToastMessage = {
  /** A few words, no full stop. */
  readonly title: string;

  /** One or two lines. */
  readonly message?: string;

  /** The one thing to do about it; doing it closes the toast. */
  readonly action?: { readonly label: string; readonly onSelect: () => void };
};

/**
 * Shows one of the interface's toasts, one function per kind: bottom right, three at a time, the
 * rest waiting their turn; the same toast twice is shown once.
 */
export type Toasts = {
  /** Confirms what was just done; stays 4 s. */
  readonly success: (message: ToastMessage) => void;

  /** Something that needs a look, not right now; stays 8 s. */
  readonly warning: (message: ToastMessage) => void;

  /** Something that failed; stays 10 s. */
  readonly error: (message: ToastMessage) => void;

  /** Something that started or changed; stays 6 s. */
  readonly info: (message: ToastMessage) => void;
};

/**
 * What a press may land in without being one outside: one element, or several that count as
 * inside together - a panel and the button that opens it.
 */
export type OutsideTarget = RefObject<Element | null> | readonly RefObject<Element | null>[];

/** What the interface lends to implement the hooks and links both SDKs share. */
export type UiHooksHost = {
  readonly useEntity: (entityId: EntityId) => EntityView | undefined;
  readonly useEntities: (filter?: EntitiesFilter) => readonly EntityView[];
  readonly useDevice: (deviceId: string) => DeviceView | undefined;
  readonly useCommand: () => SendCommand;
  readonly useStateHistory: (query: HistoryQuery) => History<StateHistoryPoint>;
  readonly useTelemetry: (query: TelemetryQuery) => Telemetry;
  readonly useAreas: () => readonly AreaView[];
  readonly useAreaActions: () => AreaActions;
  readonly useEntityPicture: (entityId: EntityId, options?: PictureOptions) => EntityPicture;
  readonly useTranslation: () => Translation;
  readonly useLocale: () => Locale;
  readonly useFormatReading: () => FormatReading;
  readonly useTheme: () => Theme;
  readonly useThemeColors: () => ThemeColors;
  readonly useViewer: () => Viewer;
  readonly useToast: () => Toasts;
  readonly usePlatformNavigate: () => PlatformNavigate;
  readonly PlatformLink: ComponentType<PlatformLinkProps>;
  readonly usePortalContainer: () => HTMLElement | null;
  readonly useEntityCard: () => OpenEntityCard;
  readonly useClickOutside: (
    target: OutsideTarget,
    onOutside: () => void,
    isEnabled?: boolean,
  ) => void;
  readonly useEscape: (onEscape: () => void, isEnabled?: boolean) => void;
  readonly useNow: (everyMs?: number) => number;
  readonly useReducedMotion: () => boolean;
  readonly useUnsavedGuard: (isDirty: boolean) => void;
};
