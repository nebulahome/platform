/**
 * Everything the cards on a dashboard read, gathered once for the whole page.
 *
 * The entities, their devices and the live readings are the reads the entity picker makes, under
 * the same keys; the scenes are the scenes page's. So a dashboard opened after the devices page
 * draws at once, and one opened first fills the cache for the pages after it.
 *
 * Whether this person may command an entity is worked out the way the server works it out - the
 * entity, its area, its tags and its device's - so a card shows a switch that works or says why
 * it cannot, rather than a switch that is refused when pressed.
 */
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useMemo } from 'react';

import type {
  ApiPackage,
  AreaView,
  CardView,
  DashboardExtensionCard,
  DashboardLayout,
  DeviceView,
  EntityView,
  IconView,
  IntegrationVendorView,
  PackageCard,
  SceneView,
  TagView,
  TargetHouse,
} from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { allowedSizes, CARD_SIZES, packageCardSizes } from '@/dashboard/card-sizes';
import { allCards, type SizesOf } from '@/dashboard/dashboard-layout';
import { entityTitle } from '@/dashboard/entity-title';
import { useInstalledPackages } from '@/extensions/use-packages';
import { useInstalledVendors } from '@/extensions/use-vendors';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';
import { fetchScenes, LIBRARY_QUERY_KEYS } from '@/library/api';
import { entityScopesOf, isCommandable } from '@/library/entity-control';
import { targetHouseOfViews } from '@/library/target-house';
import type { LiveReading } from '@/live/live-store';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { useEntityDirectory } from '@/routes/library/entity-picker/use-entity-directory';
import { useTags } from '@/routes/library/use-tags';

/** What the cards read. */
export type DashboardData = {
  /** Every entity this person may see, by address. */
  readonly entityById: ReadonlyMap<string, EntityView>;

  /** Every area in the house (house, floors, rooms). */
  readonly areas: readonly AreaView[];

  /** Every device in the house. */
  readonly devices: readonly DeviceView[];

  /** Every tag in the house. */
  readonly tags: readonly TagView[];

  /** Indexed house snapshot for resolving targets. */
  readonly house: TargetHouse;

  /** Every scene this person may see, by id. */
  readonly sceneById: ReadonlyMap<string, SceneView>;

  /** Every installed package, by id: whose cards the page draws. None for a role without them. */
  readonly packageById: ReadonlyMap<string, ApiPackage>;

  /**
   * Every installed integration, by id, on a dashboard with one of their cards: whose cards the
   * page draws. None otherwise, or for a role without them.
   */
  readonly vendorById: ReadonlyMap<string, IntegrationVendorView>;

  /**
   * Opens a card's settings in the editor, for a card that cannot be drawn until they change; not
   * given where the dashboard cannot be edited.
   */
  readonly editCard?: ((cardId: string) => void) | undefined;

  /** The catalogue's drawings for every icon on the page, by id. */
  readonly icons: ReadonlyMap<string, IconView>;

  /** What the live channel has said since the page was read, by entity. */
  readonly readings: Readonly<Record<string, LiveReading>>;

  /** What an entity's card is called when nobody named it: its device, then itself. */
  readonly entityTitleOf: (entity: EntityView) => string;

  /** Whether this person may command an entity, and whether it takes commands at all. */
  readonly canControl: (entity: EntityView) => boolean;

  /** Whether this person may read an entity's history, for a card that draws it. */
  readonly canReadHistory: (entity: EntityView) => boolean;

  /** Whether this person may change an entity: enable it again from its card. */
  readonly canWriteEntity: (entity: EntityView) => boolean;

  /** Whether this person may apply scenes. */
  readonly canApplyScenes: boolean;

  /** The sizes each card may take. */
  readonly sizesOf: SizesOf;

  /**
   * Whether the entities, the devices or the scenes have a first answer to come: until then no card
   * can say what it is, nor that what it shows was removed.
   */
  readonly isPending: boolean;

  /** Why there are no entities, when they could not be read. */
  readonly error?: unknown;
};

/**
 * What the cards read instead of the hub's answer, where something gives it: the development lab
 * draws the editor with sample data under it. Empty everywhere else.
 */
export const DashboardDataContext = createContext<DashboardData | null>(null);

/** A card of the dashboard as its package or integration declares it. */
export type DeclaredExtensionCard = PackageCard | CardView;

/**
 * The card an extension's card of the layout shows, as its package or integration declares it.
 *
 * @param card - The card of the layout.
 * @param data - The installed packages and integrations.
 * @returns The declaration; undefined when its extension is not installed or no longer has it.
 */
export function declaredCardOf(
  card: Pick<DashboardExtensionCard, 'source' | 'cardId'>,
  data: Pick<DashboardData, 'packageById' | 'vendorById'>,
): DeclaredExtensionCard | undefined {
  const cards: readonly DeclaredExtensionCard[] | undefined =
    card.source.kind === 'package'
      ? data.packageById.get(card.source.id)?.ui?.cards
      : data.vendorById.get(card.source.id)?.cards;

  return cards?.find((each) => each.id === card.cardId);
}

/**
 * Reads what a dashboard's cards need.
 *
 * @param layout - The layout on screen, for the icons its cards were given.
 * @returns See {@link DashboardData}.
 */
export function useDashboardData(layout: DashboardLayout | undefined): DashboardData {
  const given = useContext(DashboardDataContext);
  const directory = useEntityDirectory();
  const { tags } = useTags();
  const can = useSession((state) => state.can);
  const canReadScenes = can('scene:read');

  const scenes = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.scenes,
    queryFn: signalled(fetchScenes),
    enabled: canReadScenes,
  });

  // Everything below is worked out again only when a read or a permission changes, not with each
  // batch of live readings: only `readings` is new then.
  const entityById = useMemo(
    () => new Map(directory.entities.map((entity) => [entity.entityId, entity])),
    [directory.entities],
  );
  // By entity: an entity's `deviceId` is the device's uuid, which the device's view does not carry.
  const deviceByEntity = useMemo(
    () =>
      new Map(
        directory.devices.flatMap((device) =>
          device.entityIds.map((entityId) => [entityId, device] as const),
        ),
      ),
    [directory.devices],
  );
  const sceneById = useMemo(
    () => new Map((scenes.data ?? []).map((scene) => [scene.id, scene])),
    [scenes.data],
  );
  const { packages } = useInstalledPackages();
  const packageById = useMemo(
    () => new Map(packages.map((found) => [found.id, found])),
    [packages],
  );
  const { vendors } = useInstalledVendors(
    layout !== undefined &&
      allCards(layout).some(
        (card) => card.type === 'extension' && card.source.kind === 'integration',
      ),
  );
  const vendorById = useMemo(
    () => new Map(vendors.map((vendor) => [vendor.id, vendor])),
    [vendors],
  );
  const wantedIcons = useMemo(
    () => [
      ...(layout === undefined ? [] : allCards(layout)).map((card) =>
        'icon' in card ? card.icon : null,
      ),
      ...(scenes.data ?? []).map((scene) => scene.icon),
    ],
    [layout, scenes.data],
  );
  const chosen = useCatalogueIcons(wantedIcons);
  const icons = useMemo(() => new Map([...directory.icons, ...chosen]), [directory.icons, chosen]);
  const isPending = directory.isWaiting || isWaiting(scenes);
  const error = directory.entities.length === 0 ? directory.error : null;

  const house = useMemo(
    () => targetHouseOfViews(directory.entities, directory.devices, directory.areas, tags),
    [directory.entities, directory.devices, directory.areas, tags],
  );
  const settled = useMemo((): Omit<DashboardData, 'readings'> => {
    /**
     * The scopes an entity falls under, the way the server works them out.
     *
     * @param entity - The entity.
     * @returns Its scopes.
     */
    const scopesOf = (entity: EntityView): string[] =>
      entityScopesOf(entity, tags, deviceByEntity.get(entity.entityId)?.tagIds ?? []);

    return {
      entityById,
      areas: directory.areas,
      devices: directory.devices,
      tags,
      house,
      sceneById,
      packageById,
      vendorById,
      icons,

      /**
       * What an entity's card is called when nobody named it.
       *
       * @param entity - The entity.
       * @returns "Kitchen plug · Power".
       */
      entityTitleOf: (entity) =>
        entityTitle(entity.name, deviceByEntity.get(entity.entityId)?.name ?? null),

      /**
       * Whether this person may command an entity, and it takes commands at all.
       *
       * @param entity - The entity.
       * @returns True when a command would be accepted.
       */
      canControl: (entity) => isCommandable(entity) && can('entity:control', scopesOf(entity)),

      /**
       * Whether this person may read an entity's history.
       *
       * @param entity - The entity.
       * @returns True when they may.
       */
      canReadHistory: (entity) => can('history:read', scopesOf(entity)),

      /**
       * Whether this person may change an entity.
       *
       * @param entity - The entity.
       * @returns True when they may.
       */
      canWriteEntity: (entity) => can('entity:write', scopesOf(entity)),
      canApplyScenes: can('scene:apply'),

      /**
       * The sizes a card may take: those of the kind of card its entity is drawn as, or those its
       * package or integration declares.
       *
       * @param card - The card.
       * @returns Its sizes.
       */
      sizesOf: (card) => {
        if (card.type === 'extension') {
          const declared = declaredCardOf(card, { packageById, vendorById });

          return declared === undefined
            ? CARD_SIZES.extension.sizes
            : packageCardSizes(declared.sizes);
        }

        if (card.type !== 'entity') {
          return CARD_SIZES[card.type].sizes;
        }

        const entity = entityById.get(card.entityId);

        return entity === undefined ? CARD_SIZES.missing.sizes : allowedSizes(entity);
      },
      isPending,
      error,
    };
  }, [
    entityById,
    directory.areas,
    directory.devices,
    house,
    sceneById,
    packageById,
    vendorById,
    icons,
    deviceByEntity,
    tags,
    can,
    isPending,
    error,
  ]);
  const data = useMemo(
    (): DashboardData => ({ ...settled, readings: directory.readings }),
    [settled, directory.readings],
  );

  return given ?? data;
}
