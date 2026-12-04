/**
 * What the platform hands a package's components - its page, its cards and its entity views -
 * and how a component is loaded (PACKAGES_DOCS.md 6.3).
 *
 * Here rather than in `/ui` because `nebula.config.ts` types its loaders with them, and the config
 * names no React: a component is a function of its props. No component is handed the package's
 * id: `usePackage()` says whose it is.
 */
import type { CardProps as SharedCardProps, EntityId } from '@nebulahome/ui-contract';

import type { CardDefinition, OptionsOf, SizeOf } from './definitions/card.js';
import type { EntityTypeDefinition } from './definitions/entity-type.js';

/** A component of the package: a function of its props, or one React wrapped (`memo`). */
export type PackageComponent<TProps> = ((props: TProps) => unknown) | { readonly $$typeof: symbol };

/** How a component is loaded: `() => import('./card.js')`, to it or to a module that exports it. */
export type Loader<TProps> = () => Promise<
  PackageComponent<TProps> | { readonly default: PackageComponent<TProps> }
>;

/** What the package's own page is given: nothing. */
export type PageProps = Readonly<Record<never, never>>;

/** What the package's background is given: nothing. */
export type BackgroundProps = Readonly<Record<never, never>>;

/**
 * What a card is given: the shared card's props, typed by its declaration - its id, its sizes and
 * its options' values. `source` is `{ kind: 'package', id }`.
 */
export type CardProps<TCard extends CardDefinition = CardDefinition> = SharedCardProps<
  OptionsOf<TCard>,
  SizeOf<TCard>
> & {
  readonly cardId: TCard['id'];
};

/** What an entity view is given. */
export type EntityViewProps<TType extends EntityTypeDefinition = EntityTypeDefinition> = {
  readonly entityId: EntityId;
  readonly type: TType['id'];
};
