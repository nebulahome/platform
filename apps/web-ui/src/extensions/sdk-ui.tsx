/**
 * The interface's implementation of the interface contract's hooks and of
 * `@nebulahome/package-sdk/ui`'s own (PACKAGES_DOCS.md 6): what a package's page, cards and entity
 * views, and an integration's cards, reach through their SDK's hooks and links.
 *
 * An extension's component is drawn inside {@link ExtensionScope}, which says whose it is; every
 * hook reads that first, so `usePackageRpc('clients')` calls the package drawn and no other,
 * `useEntities()` lists its own entities, and `useDevice` reads a device reached more than one way
 * through an integration's own way first. The data is the interface's: the same query cache the
 * pages read, the same live readings the socket delivers - a package's card changes when the
 * dashboard around it does, from one socket, with nothing of its own polling.
 *
 * {@link UI_HOOKS_HOST} is checked against the contract's `UiHooksHost` and
 * {@link PACKAGE_UI_HOST} against the SDK's `PackageUiHost`, so a hook either declares and the
 * interface does not implement fails this build, not a package at run time.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';

import {
  resolveDisplayLocale,
  type EntityView as ApiEntityView,
  type IntegrationSetup,
  type JsonObject,
  type JsonValue,
} from '@nebulahome/contracts';
import type {
  EntityTypeDefinition,
  JsonValue as SdkJsonValue,
  SettingsDefinition,
} from '@nebulahome/package-sdk';
import type {
  CustomEntityState,
  DeviceView,
  EntitiesFilter,
  EntityPicture,
  EntityView,
  FormatReading,
  FloatingProps,
  LiveOptions,
  LiveState,
  Locale,
  Mutation,
  MutationOptions,
  OpenEntityCard,
  PackageCall,
  PackageLinkProps,
  PackageNavigate,
  PackageRoute,
  PackageSend,
  PageActionsProps,
  PackageSettings,
  PageBackdropProps,
  PageBarProps,
  PictureOptions,
  PlatformLinkProps,
  PlatformNavigate,
  PluralEnglish,
  RpcOptions,
  RpcState,
  SendCommand,
  Theme,
  ThemeColors,
  Toasts,
  Translation,
  TranslationValues,
  PackageUiHost,
  Viewer,
} from '@nebulahome/package-sdk/ui';
import { toast, useClickOutside, useEscape, useNow } from '@nebulahome/ui';
import type { ExtensionSource } from '@nebulahome/ui-contract';
import type { UiHooksHost } from '@nebulahome/ui-contract/hooks';

import { useSession } from '@/auth/session-store';
import { callPackage, configurePackage, fetchPackage, PACKAGE_QUERY_KEYS } from '@/extensions/api';
import { FloatingWindow } from '@/extensions/floating/floating-window';
import { extensionNamespace } from '@/extensions/loader';
import { packageAppPath, packagePathOf, platformPath } from '@/extensions/package-paths';
import { PackagePageActions } from '@/extensions/page-actions';
import {
  FramePageBackdrop,
  FramePageBar,
  FramePageScroll,
  useFrameUnsavedGuard,
  useFramePageLayout,
  useFramePageScheme,
  useFramePageScroller,
  useThemeColorsAt,
} from '@/extensions/page-frame';
import { useAreaActions, useAreas } from '@/extensions/sdk-areas';
import { deviceViewOf } from '@/extensions/sdk-devices';
import { useStateHistory, useTelemetry } from '@/extensions/sdk-history';
import { usePictureOf } from '@/extensions/sdk-pictures';
import { signalled } from '@/lib/signalled';
import { useMediaQuery } from '@/lib/use-media-query';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { commandEntity, fetchDevices, fetchEntities, LIBRARY_QUERY_KEYS } from '@/library/api';
import { NO_READING } from '@/library/entity-reading';
import {
  CELSIUS,
  formatChange,
  formatReading,
  formatSetting,
  settingChange,
  type ReadingEntity,
  type ReadingText,
} from '@/library/reading-format';
import { useLive, type LiveReading } from '@/live/live-store';
import { newPageId, packageLive } from '@/live/package-live';
import { usePreferences } from '@/settings/preferences';

/** Whose component is being drawn: a package's, or an integration's card. */
export type ExtensionScopeValue = ExtensionSource & {
  readonly name: string;

  /** Its version, which `usePackage` tells a package. */
  readonly version: string;
};

/** The extension whose component is being drawn; null outside one. */
const ExtensionScopeContext = createContext<ExtensionScopeValue | null>(null);

/** The node inside the package's scope its portals go to; null before it is there. */
const PortalContext = createContext<HTMLElement | null>(null);

/** The open interface being drawn, as the package's server hears it; empty outside one. */
const PageIdContext = createContext('');

/**
 * Says whose component the children are, and where their portals go; and, while a package's is
 * drawn, holds it open as one page of the package (`ctx.live.onPresence`), named anew each mount.
 * An integration has no server of its own to hear that: its scope opens nothing.
 *
 * @param props - The extension, the portal node, and the component.
 * @param props.value - The extension.
 * @param props.portal - A node inside the extension's scope.
 * @param props.children - Its component.
 * @returns The providers.
 */
export function ExtensionScope(props: {
  readonly value: ExtensionScopeValue;
  readonly portal: HTMLElement | null;
  readonly children?: ReactNode;
}) {
  const [pageId] = useState(newPageId);
  const { kind, id } = props.value;

  useEffect(
    () => (kind === 'package' ? packageLive.open(id, pageId) : undefined),
    [kind, id, pageId],
  );

  return (
    <ExtensionScopeContext value={props.value}>
      <PageIdContext value={pageId}>
        <PortalContext value={props.portal}>{props.children}</PortalContext>
      </PageIdContext>
    </ExtensionScopeContext>
  );
}

/**
 * Calls one of a package's methods with what a package's component hands it: the SDK's JSON,
 * read-only, which the API sends as it is.
 *
 * @param packageId - The package.
 * @param method - The method.
 * @param input - What it is handed.
 * @param signal - Cancels the request.
 * @returns What it answered.
 */
async function call(
  packageId: string,
  method: string,
  input: SdkJsonValue,
  signal?: AbortSignal,
): Promise<JsonValue> {
  return callPackage(packageId, method, input as JsonValue, signal);
}

/**
 * The extension whose component is being drawn.
 *
 * @returns It.
 * @throws {Error} Outside an extension's component, where the hooks have nobody to speak for.
 */
function useExtension(): ExtensionScopeValue {
  const { t } = useTranslation();

  const scope = useContext(ExtensionScopeContext);

  if (scope === null) {
    throw new Error(
      t(
        'extensions.sdkUi.hookOutsideExtension',
        'An extension’s hook was called outside an extension’s component',
      ),
    );
  }

  return scope;
}

/**
 * The package whose component is being drawn.
 *
 * @returns It.
 * @throws {Error} Outside a package's component - an integration's card included - where the
 *   package's hooks have nobody to speak for.
 */
function usePackage(): ExtensionScopeValue {
  const { t } = useTranslation();

  const scope = useContext(ExtensionScopeContext);

  if (scope?.kind !== 'package') {
    throw new Error(
      t(
        'packages.sdkUi.packageHookWasCalled',
        'A package hook was called outside a package’s component',
      ),
    );
  }

  return scope;
}

/**
 * An entity as a package sees it, with the newest reading laid over what the API answered.
 *
 * @param entity - As the API answered.
 * @param reading - What the socket said since, if anything.
 * @param devices - Each entity's device id, as `useDevice` takes it; an entity names its device by
 * its row, which no card can use. Absent while the devices are not read: the entity has none yet.
 * @returns The entity as it stands.
 */
export function viewOf(
  entity: ApiEntityView,
  reading: LiveReading | undefined,
  devices?: ReadonlyMap<string, string>,
): EntityView {
  const lastChanged = reading?.changedAt ?? entity.lastChanged ?? entity.lastUpdated;

  return {
    entityId: entity.entityId,
    domain: entity.domain as EntityView['domain'],
    name: entity.name,
    icon: entity.icon,
    deviceId: devices?.get(entity.entityId) ?? null,
    key: entity.key,
    index: entity.index,
    areaId: entity.areaKey,
    capabilities: Object.fromEntries(
      entity.capabilities.map((declared) => [declared.capability, declared.params]),
    ),
    state: reading?.state ?? entity.state ?? {},
    attributes: reading?.attributes ?? entity.attributes,
    isAvailable: reading?.isAvailable ?? entity.isAvailable,
    lastChanged: lastChanged === null ? '' : new Date(lastChanged).toISOString(),
    unitOfMeasurement: entity.unitOfMeasurement,
    deviceClass: entity.deviceClass,
    displayPrecision: entity.displayPrecision ?? null,
  };
}

/**
 * Each entity's device, by the device's public id: what a card hands `useDevice`.
 *
 * @returns Entity id to device id; empty while the devices are not read.
 */
function useDeviceIds(): ReadonlyMap<string, string> {
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
  }).data;

  return useMemo(
    () =>
      new Map(
        (devices ?? []).flatMap((device) => device.entityIds.map((id) => [id, device.id] as const)),
      ),
    [devices],
  );
}

/**
 * Every entity this person may read, live, with whose each is.
 *
 * @returns The entities, with the newest readings, and their owners.
 */
function useLiveEntities(): readonly { readonly view: EntityView; readonly source: string }[] {
  const readings = useLive((state) => state.readings);
  const devices = useDeviceIds();
  const entities = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.entities,
    queryFn: signalled(fetchEntities),
  });

  return (entities.data ?? []).map((entity) => ({
    view: viewOf(entity, readings[entity.entityId], devices),
    source: entity.source,
  }));
}

/**
 * A camera's still or an image entity's picture, fetched again when an image's revision changes.
 *
 * @param entityId - The entity.
 * @param options - How often a still is fetched again, and whether at all.
 * @returns The picture's address, once fetched.
 */
function useEntityPicture(entityId: string, options?: PictureOptions): EntityPicture {
  const revision = useEntity(entityId)?.state.image?.revision ?? null;

  return usePictureOf(entityId, revision, options);
}

/**
 * One entity of the house, live. It follows its own row and reading only, so a card is drawn
 * again when its entity changes rather than when any entity does.
 *
 * @param entityId - The entity.
 * @returns It, or undefined while it is not known.
 */
function useEntity(entityId: string): EntityView | undefined {
  const reading = useLive((state) => state.readings[entityId]);
  const devices = useDeviceIds();
  const entity = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.entities,

    /**
     * Reads the entities.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request.
     * @returns The entities.
     */
    queryFn: async ({ signal }) => fetchEntities(signal),

    /**
     * Picks the one entity.
     *
     * @param entities - Every entity.
     * @returns It, if it is among them.
     */
    select: (entities) => entities.find((candidate) => candidate.entityId === entityId),
  }).data;

  return entity === undefined ? undefined : viewOf(entity, reading, devices);
}

/**
 * One device of the house, live, with its entities by key and index.
 *
 * @param deviceId - The device, by its id.
 * @returns It, or undefined while it is not known or once it is removed.
 */
function useDevice(deviceId: string): DeviceView | undefined {
  const readings = useLive((state) => state.readings);
  const devices = useDeviceIds();
  const device = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,

    /**
     * Reads the devices.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request.
     * @returns The devices.
     */
    queryFn: async ({ signal }) => fetchDevices(signal),

    /**
     * Picks the one device.
     *
     * @param devices - Every device.
     * @returns It, if it is among them.
     */
    select: (devices) => devices.find((candidate) => candidate.id === deviceId),
  }).data;
  const entities = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.entities,
    queryFn: signalled(fetchEntities),
  }).data;
  const scope = useContext(ExtensionScopeContext);
  // An integration's card reads a device reached more than one way through its own way first
  // (§5.11 twin resolution); a package's prefers none.
  const preferVendor = scope?.kind === 'integration' ? scope.id : null;

  return device === undefined
    ? undefined
    : deviceViewOf(device, entities ?? [], preferVendor, (entity) =>
        viewOf(entity, readings[entity.entityId], devices),
      );
}

/**
 * Entities of the house, live: the drawn extension's own unless the filter says otherwise - a
 * package's, those it reports; an integration's, those of its devices.
 *
 * @param filter - Whose, of which domain, which ids.
 * @returns The entities.
 */
function useEntities(filter?: EntitiesFilter): readonly EntityView[] {
  const scope = useExtension();
  const owner = filter?.owner ?? 'self';
  const isOwnDevices = scope.kind === 'integration' && owner === 'self';
  // An integration's device reports its entities under the device's id, not the integration's.
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
    enabled: isOwnDevices,
  }).data;
  const ownDevices = new Set(
    isOwnDevices
      ? (devices ?? []).filter((device) => device.vendorId === scope.id).map((device) => device.id)
      : [],
  );
  const source = owner === 'self' ? scope.id : owner;
  const ids = filter?.entityIds === undefined ? undefined : new Set(filter.entityIds);

  return useLiveEntities()
    .filter(
      (entity) =>
        (isOwnDevices
          ? ownDevices.has(entity.source)
          : source === 'any' || entity.source === source) &&
        (filter?.domain === undefined || entity.view.domain === filter.domain) &&
        (ids === undefined || ids.has(entity.view.entityId)),
    )
    .map((entity) => entity.view);
}

/**
 * One of the drawn package's custom entities, live.
 *
 * @param type - Its entity type, for its values' types.
 * @param entityId - The entity.
 * @returns Its values, availability, and a way to send it its type's commands.
 */
function useCustomEntity<TType extends EntityTypeDefinition>(
  type: TType,
  entityId: string,
): CustomEntityState<TType> {
  const entity = useEntity(entityId);
  const values = entity?.state.custom?.values;

  /**
   * Sends one of the type's commands.
   *
   * @param command - The command's id.
   * @param args - Its arguments.
   * @returns Once the platform took it.
   */
  const send = useCallback(
    async (command: string, args: object): Promise<void> => {
      await commandEntity(entityId, 'custom', { command, args: args as JsonObject });
    },
    [entityId],
  );

  return {
    values: values as CustomEntityState<TType>['values'],
    isAvailable: entity?.isAvailable ?? false,
    lastChanged: entity === undefined || entity.lastChanged === '' ? null : entity.lastChanged,
    send: send,
  };
}

/**
 * Sends commands, as a control does.
 *
 * @returns The sender, which resolves once the command was accepted.
 */
function useCommand(): SendCommand {
  return useCallback(async (entityId, capability, command) => {
    await commandEntity(entityId, capability, command as JsonObject);
  }, []);
}

/**
 * Reads one of the drawn package's methods.
 *
 * @param method - The method.
 * @param input - What it is handed.
 * @param options - How often to ask again, and whether to ask at all.
 * @returns Its answer as it stands.
 */
function usePackageRpc<TData = SdkJsonValue>(
  method: string,
  input: SdkJsonValue = null,
  options?: RpcOptions,
): RpcState<TData> {
  const scope = usePackage();
  const query = useQuery({
    queryKey: PACKAGE_QUERY_KEYS.rpc(scope.id, method, input as JsonValue),
    enabled: options?.isEnabled ?? true,
    refetchInterval: options?.refetchIntervalMs ?? false,

    /**
     * Calls the method.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request.
     * @returns What it answered, as the package's component expects it.
     */
    queryFn: async ({ signal }) => (await call(scope.id, method, input, signal)) as TData,
  });

  return {
    data: query.data,
    error: query.error,
    isLoading: query.isPending && query.fetchStatus !== 'idle',

    /** Asks again. */
    refetch: (): void => {
      void query.refetch();
    },
  };
}

/**
 * Calls the drawn package's methods on demand.
 *
 * @returns The caller.
 */
function usePackageCall(): PackageCall {
  const scope = usePackage();

  return useCallback(
    async <TData,>(method: string, input: SdkJsonValue = null): Promise<TData> =>
      (await call(scope.id, method, input)) as TData,
    [scope.id],
  );
}

/**
 * A method of the drawn package that changes something; once it is done, its reads are asked
 * again.
 *
 * @param method - The method.
 * @param options - Which reads it refreshes: every one of the package's when not said.
 * @returns The mutation.
 */
function usePackageMutation<TInput extends SdkJsonValue | undefined, TOutput = SdkJsonValue>(
  method: string,
  options?: MutationOptions,
): Mutation<TInput, TOutput> {
  const scope = usePackage();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    /**
     * Calls the method.
     *
     * @param input - What it is handed.
     * @returns What it answered.
     */
    mutationFn: async (input: TInput) => (await call(scope.id, method, input ?? null)) as TOutput,

    /** Asks the reads it changed again. */
    onSuccess: async () => {
      const methods = options?.invalidates;

      await (methods === undefined
        ? queryClient.invalidateQueries({ queryKey: PACKAGE_QUERY_KEYS.rpcOf(scope.id) })
        : Promise.all(
            methods.map(async (each) =>
              queryClient.invalidateQueries({
                queryKey: PACKAGE_QUERY_KEYS.rpcOf(scope.id, each),
              }),
            ),
          ));
    },
  });

  return {
    mutate: mutation.mutateAsync,
    isPending: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
  };
}

/**
 * The settings as a package's component reads them: every field's value, its default when none
 * was saved, and a secret as whether one is.
 *
 * @param config - What was saved, secrets masked.
 * @param setup - The settings' declaration.
 * @returns The values.
 */
export function visibleSettingsOf(config: JsonObject, setup: IntegrationSetup | null): JsonObject {
  const values: Record<string, JsonValue> = {};

  for (const field of [...(setup?.transport.fields ?? []), ...(setup?.options.fields ?? [])]) {
    const saved = config[field.key];

    if (field.type === 'secret') {
      values[field.key] = saved !== undefined && saved !== null && saved !== '';
    } else if (saved !== undefined) {
      values[field.key] = saved;
    } else if ('default' in field && field.default !== undefined) {
      values[field.key] = field.default;
    }
  }

  return values;
}

/**
 * The values a settings declaration gives before anything is read: each field's default, and a
 * secret as not saved.
 *
 * @param settings - The declaration, if the component passed it.
 * @returns The values.
 */
export function declaredSettingsOf(settings: SettingsDefinition | undefined): JsonObject {
  const values: Record<string, JsonValue> = {};

  for (const [key, declared] of Object.entries(settings?.fields ?? {})) {
    const field: Readonly<Record<string, unknown>> = declared;

    if (field['kind'] === 'secret') {
      values[key] = false;
    } else if (field['default'] !== undefined) {
      values[key] = field['default'] as JsonValue;
    }
  }

  return values;
}

/**
 * The drawn package's settings, to show and - for whoever may configure it - to change.
 *
 * @param settings - Their declaration, for their defaults while what was saved is read.
 * @returns Their values, a way to save some, and whether the viewer may.
 */
function usePackageSettings<TSettings extends SettingsDefinition | undefined = undefined>(
  settings?: TSettings,
): PackageSettings<TSettings> {
  const scope = usePackage();
  const queryClient = useQueryClient();
  const canEdit = useSession((state) => state.can('package:configure'));
  const detail = useQuery({
    queryKey: PACKAGE_QUERY_KEYS.one(scope.id),

    /**
     * Reads the package.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request.
     * @returns The package.
     */
    queryFn: async ({ signal }) => fetchPackage(scope.id, signal),
  });
  const save = useMutation({
    /**
     * Saves some of the settings; the API keeps the others.
     *
     * @param patch - What changes.
     * @returns The package, as it now is.
     */
    mutationFn: async (patch: JsonObject) => configurePackage(scope.id, { transportConfig: patch }),

    /** Reads the package again, with what was saved. */
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: PACKAGE_QUERY_KEYS.all });
    },
  });
  const values =
    detail.data === undefined
      ? declaredSettingsOf(settings)
      : visibleSettingsOf(detail.data.config, detail.data.setup);

  return {
    values: values as PackageSettings<TSettings>['values'],
    isLoading: detail.isPending,

    /**
     * Saves some of the settings.
     *
     * @param patch - What changes.
     */
    update: async (patch) => {
      await save.mutateAsync(patch as JsonObject);
    },
    isUpdating: save.isPending,
    canEdit,
    error: save.error,
  };
}

/**
 * Who is looking.
 *
 * @returns The viewer, and what they may do.
 */
function useViewer(): Viewer {
  const user = useSession((state) => state.user);
  const can = useSession((state) => state.can);

  return {
    userId: user?.id ?? '',
    username: user?.username ?? '',
    role: user?.role ?? '',

    /**
     * Says whether the viewer holds a permission.
     *
     * @param permission - Its name.
     * @returns True when they do.
     */
    can: (permission) => can(permission),
  };
}

/**
 * The viewer's language and time zone.
 *
 * The language is the one the interface speaks to them - their own choice, else the house's -
 * so what a package formats agrees with the words around it.
 *
 * @returns Them; the browser's time zone where the profile says nothing.
 */
function useLocale(): Locale {
  const user = useSession((state) => state.user);
  const browser = Intl.DateTimeFormat().resolvedOptions();

  return {
    locale: resolveDisplayLocale(user?.locale, user?.houseLocale),
    timeZone:
      user?.timezone === undefined || user.timezone === '' ? browser.timeZone : user.timezone,
  };
}

/**
 * Writes the readings of entities as the interface does.
 *
 * What an entity's owner chose is looked up here rather than put on the SDK's view of it: an
 * extension computes with the stored unit, and never has to know how the number is read.
 *
 * @returns The writer.
 */
function useFormatReading(): FormatReading {
  const entities = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.entities,
    queryFn: signalled(fetchEntities),
  }).data;

  // The writer reads the house's units itself: it is a new one when they change.
  const temperature = useSession((state) => state.user?.houseUnits?.temperature);
  const system = useSession((state) => state.user?.houseUnits?.system);

  return useMemo(() => {
    const byId = new Map((entities ?? []).map((entity) => [String(entity.entityId), entity]));

    /**
     * What an entity's numbers are written from: a thermostat's are temperatures, whatever its row
     * says.
     *
     * @param entity - The entity, as the SDK shows it.
     * @returns Its class, its unit and what its owner chose.
     */
    const readAs = (entity: EntityView): ReadingEntity =>
      entity.capabilities.thermostat === undefined
        ? (byId.get(entity.entityId) ?? entity)
        : CELSIUS;

    /**
     * Writes a number of an entity.
     *
     * @param entity - The entity.
     * @param value - The number; its reading now when left out.
     * @param unit - The unit to write it in, when it is to match others.
     * @returns The reading.
     */
    const write = (entity: EntityView, value?: number, unit?: string | null): ReadingText => {
      const { sensor_numeric: sensor, thermostat, number: setting } = entity.state;
      const number =
        value ?? sensor?.value ?? thermostat?.currentTemperature ?? setting?.value ?? undefined;

      if (number === undefined) {
        return { figure: NO_READING, unit: null, text: NO_READING };
      }

      return entity.capabilities.number === undefined
        ? formatReading(number, readAs(entity), unit)
        : formatSetting(number, entity);
    };

    return Object.assign(write, {
      /**
       * Writes how far a reading moved.
       *
       * @param entity - The entity.
       * @param change - The difference.
       * @returns It, or null when it rounds to nothing.
       */
      change: (entity: EntityView, change: number) =>
        entity.capabilities.number === undefined
          ? formatChange(change, readAs(entity))
          : settingChange(change, entity),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the units are read when it writes
  }, [entities, temperature, system]);
}

/**
 * The package's strings, in the viewer's language: its namespace of the interface's catalogues,
 * which its loader filled from the package's `locales/`.
 *
 * @returns `t`, taking the English beside the key, and the language spoken.
 */
function useExtensionStrings(): Translation {
  const scope = useExtension();
  // Its own name: the key is the extension's, which the interface's checker cannot read.
  const { t: inPackage, i18n } = useTranslation(extensionNamespace(scope));
  const language = i18n.language;

  return useMemo(
    () => ({
      /**
       * Says one of the package's strings.
       *
       * @param key - Its key in the package's catalogue.
       * @param english - Its English, or a plural's two forms.
       * @param values - What fills it; `count` also picks the plural's form.
       * @returns It, translated, or its English.
       */
      t: (key: string, english: string | PluralEnglish, values?: TranslationValues): string =>
        typeof english === 'string'
          ? inPackage(key, { ...values, defaultValue: english })
          : inPackage(key, {
              ...values,
              count: typeof values?.['count'] === 'number' ? values['count'] : 0,
              defaultValue_one: english.one,
              defaultValue_other: english.other,
            }),
      locale: language,
    }),
    [inPackage, language],
  );
}

/** The query of the system's dark scheme. */
const DARK_SCHEME = '(prefers-color-scheme: dark)';

/**
 * The theme the interface draws in: the viewer's choice, or the system's.
 *
 * @returns Light or dark.
 */
function useTheme(): Theme {
  const choice = usePreferences((state) => state.theme);
  const isDark = useMediaQuery(DARK_SCHEME);

  return { scheme: choice === 'system' ? (isDark ? 'dark' : 'light') : choice };
}

/**
 * The node inside the drawn package's scope, for its portals.
 *
 * @returns It, or null before it is there.
 */
function usePortalContainer(): HTMLElement | null {
  return useContext(PortalContext);
}

/**
 * Where the drawn package's page is.
 *
 * @returns Its path, segments and query; the root outside its page.
 */
function usePackageRoute(): PackageRoute {
  const scope = usePackage();
  const location = useLocation();
  const path = packagePathOf(scope.id, location.pathname);

  return {
    path,
    segments: path.split('/').filter((segment) => segment !== ''),
    query: new URLSearchParams(location.search),
  };
}

/**
 * Goes to a path of the drawn package's page.
 *
 * @returns What goes there.
 */
function usePackageNavigate(): PackageNavigate {
  const scope = usePackage();
  const navigate = useNavigate();

  return useCallback(
    (to, options) => {
      void navigate(packageAppPath(scope.id, to), { replace: options?.replace ?? false });
    },
    [navigate, scope.id],
  );
}

/**
 * Goes to a place of the platform.
 *
 * @returns What goes there.
 */
function usePlatformNavigate(): PlatformNavigate {
  const navigate = useNavigate();

  return useCallback(
    (target) => {
      void navigate(platformPath(target));
    },
    [navigate],
  );
}

/**
 * Opens entities' cards: an entity's dialog over the page that is open, as a tap on an entity
 * anywhere in the interface does.
 *
 * @returns What opens one.
 */
function useEntityCard(): OpenEntityCard {
  const navigate = useNavigate();

  return useCallback(
    (entityId, options) => {
      void navigate(
        platformPath({
          kind: 'entity',
          entityId,
          ...(options?.view === undefined ? {} : { view: options.view }),
        }),
      );
    },
    [navigate],
  );
}

/**
 * A link to a path of the drawn package's page.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
function PackageLink(props: PackageLinkProps) {
  const { to, replace, children, ...rest } = props;
  const scope = usePackage();

  return (
    <Link {...rest} to={packageAppPath(scope.id, to)} replace={replace ?? false}>
      {children}
    </Link>
  );
}

/**
 * A link to a place of the platform.
 *
 * @param props - Where it goes, and an anchor's attributes.
 * @returns The link.
 */
function PlatformLink(props: PlatformLinkProps) {
  const { to, children, ...rest } = props;

  return (
    <Link {...rest} to={platformPath(to)}>
      {children}
    </Link>
  );
}

/**
 * The drawn package's actions, in the header of its page.
 *
 * @param props - What the header shows.
 * @returns The portal, or nothing off the page.
 */
function PageActions(props: PageActionsProps) {
  const scope = usePackage();

  return <PackagePageActions packageId={scope.id}>{props.children}</PackagePageActions>;
}

/**
 * A window of the drawn package floating over the pages, its content still inside the package's
 * scope - with a portal node of its own, so what it opens is drawn inside the window.
 *
 * @param props - Whether it is shown, what it is called, what closing it does, and what it holds.
 * @returns The window.
 */
function Floating(props: FloatingProps) {
  const scope = usePackage();

  return (
    <FloatingWindow
      packageId={scope.id}
      open={props.open}
      label={props.label}
      onClose={props.onClose}
      renderContent={(portal) => (
        <ExtensionScope value={scope} portal={portal}>
          {props.children}
        </ExtensionScope>
      )}
    />
  );
}

/**
 * The interface's own toasts, lent as they are.
 *
 * @returns One function per kind.
 */
function useToast(): Toasts {
  return toast;
}

/**
 * Follows a live topic of the drawn package, on the tab's one socket.
 *
 * @param topic - The topic.
 * @param options - Whether to follow it.
 * @returns The last message, and whether the socket is open.
 */
function usePackageLive<TData = SdkJsonValue>(
  topic: string,
  options?: LiveOptions,
): LiveState<TData> {
  const scope = usePackage();
  const isEnabled = options?.isEnabled ?? true;
  const follow = useCallback(
    (onChange: () => void): (() => void) =>
      isEnabled
        ? packageLive.follow(scope.id, topic, onChange)
        : (): void => {
            // Nothing followed, nothing to leave.
          },
    [scope.id, topic, isEnabled],
  );
  const data = useSyncExternalStore(follow, () =>
    isEnabled ? packageLive.read(scope.id, topic) : undefined,
  );
  const isConnected = useLive((state) => state.status === 'live');

  return { data: data as TData | undefined, isConnected };
}

/**
 * Sends the drawn package's server messages, on the tab's one socket.
 *
 * @returns What sends one.
 */
function usePackageSend(): PackageSend {
  const scope = usePackage();
  const pageId = useContext(PageIdContext);

  return useCallback(
    (topic: string, data: SdkJsonValue): void => {
      packageLive.send(scope.id, topic, data as JsonValue, pageId);
    },
    [scope.id, pageId],
  );
}

/**
 * The open interface being drawn, as the package's server hears it.
 *
 * @returns Its id.
 */
function usePageId(): string {
  usePackage();

  return useContext(PageIdContext);
}

/**
 * The drawn package's backdrop, behind its page.
 *
 * @param props - How tall it is, whether it scrolls, whether it fades, and what it holds.
 * @returns The portal, or nothing off the page.
 */
function PageBackdrop(props: PageBackdropProps) {
  const scope = usePackage();

  return <FramePageBackdrop packageId={scope.id} {...props} />;
}

/**
 * The drawn package's bar, at the foot of its page.
 *
 * @param props - What the bar holds.
 * @returns The portal, or nothing off the page.
 */
function PageBar(props: PageBarProps) {
  const scope = usePackage();

  return <FramePageBar packageId={scope.id} {...props} />;
}

/**
 * The interface's colours as drawn where the package is: read inside its scope, so its page's
 * scheme counts, and again when the viewer's theme changes.
 *
 * @returns Token to colour.
 */
function useThemeColors(): ThemeColors {
  return useThemeColorsAt(usePortalContainer(), useTheme().scheme);
}

/** The interface's hooks and links every extension shares, as an extension's build reads them. */
export const UI_HOOKS_HOST = {
  useEntity,
  useEntities,
  useDevice,
  useCommand,
  useStateHistory,
  useTelemetry,
  useAreas,
  useAreaActions,
  useEntityPicture,
  useTranslation: useExtensionStrings,
  useLocale,
  useFormatReading,
  useTheme,
  useThemeColors,
  useViewer,
  useToast,
  usePlatformNavigate,
  PlatformLink,
  usePortalContainer,
  useEntityCard,
  useClickOutside,
  useEscape,
  useNow,
  useReducedMotion,
  useUnsavedGuard: useFrameUnsavedGuard,
} satisfies UiHooksHost;

/** The interface's `@nebulahome/package-sdk/ui` package-only part, as a package's build reads it. */
export const PACKAGE_UI_HOST = {
  usePackage,
  useCustomEntity,
  usePackageRpc,
  usePackageCall,
  usePackageMutation,
  usePackageSettings,
  usePackageLive,
  usePackageSend,
  usePageId,
  usePackageRoute,
  usePackageNavigate,
  usePlatformNavigate,
  PackageLink,
  PlatformLink,
  PageActions,
  Floating,
  PageBackdrop,
  PageScroll: FramePageScroll,
  PageBar,
  usePageLayout: useFramePageLayout,
  usePageScheme: useFramePageScheme,
  usePageScroller: useFramePageScroller,
} satisfies PackageUiHost;
