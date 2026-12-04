/**
 * What `/ui`'s package-only hooks and links give, and the object the interface lends to implement
 * them ({@link PackageUiHost}); the hooks both SDKs share are `@nebulahome/ui-contract`'s. The
 * interface's implementation is type-checked against `PackageUiHost`, so the SDK and the
 * interface cannot drift apart without one of them failing to build.
 */
import type { ComponentType, ReactNode } from 'react';

import type { EntityId, JsonObject, JsonValue } from '@nebulahome/ui-contract';
import type {
  LinkAttributes,
  PlatformTarget as SharedPlatformTarget,
} from '@nebulahome/ui-contract/hooks';

import type {
  ArgsOf,
  CommandsOf,
  EntityTypeDefinition,
  ValuesOf,
} from '../definitions/entity-type.js';
import type { SettingsDefinition } from '../definitions/settings.js';
import type { FormValues, ValueOfField } from '../fields.js';

/** The package drawn. */
export type PackageInfo = {
  readonly id: string;
  readonly version: string;
  readonly name: string;
};

/** One of the package's custom entities, live and typed. */
export type CustomEntityState<TType extends EntityTypeDefinition> = {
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
  readonly send: <TCommand extends CommandsOf<TType>>(
    command: TCommand,
    args: ArgsOf<TType, TCommand>,
  ) => Promise<void>;
};

/** A read of one of the package's methods. */
export type RpcState<TData> = {
  readonly data: TData | undefined;
  readonly error: Error | null;
  readonly isLoading: boolean;

  /** Reads it again. */
  readonly refetch: () => void;
};

/** How a read of a method is made. */
export type RpcOptions = {
  /** Reads it again every so often. */
  readonly refetchIntervalMs?: number;

  /** False holds the read back. */
  readonly isEnabled?: boolean;
};

/** How a live topic is followed. */
export type LiveOptions = {
  /** False stops following it. */
  readonly isEnabled?: boolean;
};

/** A live topic of the package's server, as it stands. */
export type LiveState<TData> = {
  /** The last message on it: the retained one at first, if there is one; undefined until then. */
  readonly data: TData | undefined;

  /** Whether the interface's socket is open: messages sent while it is not are lost. */
  readonly isConnected: boolean;
};

/**
 * Sends the package's server a message on a topic (`ctx.live.onMessage`), over the interface's
 * socket; nothing answers it.
 */
export type PackageSend = (topic: string, data: JsonValue) => void;

/** A call of one of the package's methods, on demand. */
export type PackageCall = <TData = JsonValue>(method: string, input?: JsonValue) => Promise<TData>;

/** How a mutation is made. */
export type MutationOptions = {
  /** The methods whose reads it refreshes once done; all of the package's when not said. */
  readonly invalidates?: readonly string[];
};

/** A call that changes something, with its state. */
export type Mutation<TInput, TOutput> = {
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
type SecretKeys<TFields> = {
  [TKey in keyof TFields]: TFields[TKey] extends { readonly kind: 'secret' } ? TKey : never;
}[keyof TFields];

/** The settings as the interface reads them: a secret is whether one is saved. */
export type VisibleSettings<TSettings> =
  TSettings extends SettingsDefinition<infer TFields>
    ? Omit<FormValues<TFields>, SecretKeys<TFields>> &
        Readonly<Record<SecretKeys<TFields>, boolean>>
    : JsonObject;

/** Some of the settings to save: a secret as text. */
export type SettingsPatch<TSettings> =
  TSettings extends SettingsDefinition<infer TFields>
    ? { readonly [TKey in keyof TFields]?: ValueOfField<TFields[TKey]> }
    : JsonObject;

/** The package's settings, to show and change. */
export type PackageSettings<TSettings> = {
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
export type PackageRoute = {
  /** `/clips/42`, `/` at the page's root. */
  readonly path: string;

  readonly segments: readonly string[];
  readonly query: URLSearchParams;
};

/** Goes to a path of the package's page. */
export type PackageNavigate = (to: string, options?: { readonly replace?: boolean }) => void;

/**
 * A place of the platform, named by what it is: its address is the platform's. An entity opens
 * as its card, over the page that is open; `view` raises one of its sheets. A package may also
 * name a package's page.
 */
export type PlatformTarget =
  SharedPlatformTarget | { readonly kind: 'package'; readonly packageId: string };

/** Goes to a place of the platform, a package's page among them. */
export type PlatformNavigate = (target: PlatformTarget) => void;

/** A link to a place of the platform, a package's page among them. */
export type PlatformLinkProps = LinkAttributes & {
  readonly to: PlatformTarget;
};

/** A link to a path of the package's page. */
export type PackageLinkProps = LinkAttributes & {
  readonly to: string;
  readonly replace?: boolean;
};

/** What the header of the package's page shows. */
export type PageActionsProps = {
  readonly children?: ReactNode;
};

/**
 * A window of the package floating over the interface's pages, in a corner of the page beside the
 * rail: one a package, thrown from corner to corner, hidden on the package's own page and on a
 * phone.
 */
export type FloatingProps = {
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
export type PageBackdropProps = {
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
export type PageLayout = 'flow' | 'fill';

/** The theme a page is drawn in: `auto` is the viewer's, `dark` and `light` hold whatever theirs is. */
export type PageScheme = 'auto' | 'dark' | 'light';

/**
 * A part of a `fill` page that scrolls on its own, to the page's edges, with the interface's
 * scrollbar.
 */
export type PageScrollProps = {
  /** The package's own classes for it - a mask that fades its top edge, a gap. */
  readonly className?: string;

  readonly children?: ReactNode;
};

/** What the foot of the page holds: the package's buttons, kept in view. */
export type PageBarProps = {
  readonly children?: ReactNode;
};

/** What scrolls the page: the `PageScroll` around the caller, or else the page itself. */
export type PageScroller = {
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
export type PackageUiHost = {
  readonly usePackage: () => PackageInfo;
  readonly useCustomEntity: <TType extends EntityTypeDefinition>(
    type: TType,
    entityId: EntityId,
  ) => CustomEntityState<TType>;
  readonly usePackageRpc: <TData = JsonValue>(
    method: string,
    input?: JsonValue,
    options?: RpcOptions,
  ) => RpcState<TData>;
  readonly usePackageCall: () => PackageCall;
  readonly usePackageMutation: <TInput extends JsonValue | undefined, TOutput = JsonValue>(
    method: string,
    options?: MutationOptions,
  ) => Mutation<TInput, TOutput>;
  readonly usePackageSettings: <TSettings extends SettingsDefinition | undefined = undefined>(
    settings?: TSettings,
  ) => PackageSettings<TSettings>;
  readonly usePackageLive: <TData = JsonValue>(
    topic: string,
    options?: LiveOptions,
  ) => LiveState<TData>;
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
