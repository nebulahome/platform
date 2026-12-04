import { B as CardProps$1, V as CardSize, ht as EntityId } from "./types.js";
import { C as FormValues, O as NoFields, S as Fields, c as EntityTypeDefinition, j as OptionField } from "./settings.js";
//#region src/definitions/card.d.ts
/** How a card fills its frame: inside its padding, or to its edges. */
type CardPadding = 'default' | 'none';
/** A card, as declared. */
type CardDefinition<TId extends string = string, TSize extends CardSize = CardSize, TOptions extends Fields<OptionField> = Fields<OptionField>> = {
  readonly kind: 'card';
  readonly id: TId;
  readonly name: string;
  readonly description?: string;
  /** A catalogue icon id, as everywhere in the interface. */
  readonly icon: string;
  /** The sizes it can be drawn at; the first is what it is added at. `['medium']` when not said. */
  readonly sizes?: readonly TSize[];
  readonly padding?: CardPadding;
  /** What its inspector asks, per card on a dashboard. */
  readonly options?: TOptions;
  /**
   * Draw the card as a sample in the Add card catalogue, with these option values. The card is
   * then given `isPreview: true` there, and must draw itself from sample values: no stream, no
   * subscription, no command. Without it the catalogue shows the card's name and sizes.
   */
  readonly preview?: {
    readonly options?: Partial<FormValues<TOptions>>;
  };
};
/** The sizes a card is drawn at. */
type SizeOf<TCard> = TCard extends CardDefinition<string, infer TSize> ? TSize : CardSize;
/** The values of a card's options, defaults applied. */
type OptionsOf<TCard> = TCard extends CardDefinition<string, CardSize, infer TOptions> ? FormValues<TOptions> : never;
/**
 * Declares a card.
 *
 * @param card - Its id, name, icon, sizes and options.
 * @returns The card, for `definePackage`'s `cards` and for its component's props.
 */
declare function defineCard<const TId extends string, const TSize extends CardSize = 'medium', const TOptions extends Fields<OptionField> = NoFields>(card: Omit<CardDefinition<TId, TSize, TOptions>, 'kind'>): CardDefinition<TId, TSize, TOptions>;
//#endregion
//#region src/props.d.ts
/** A component of the package: a function of its props, or one React wrapped (`memo`). */
type PackageComponent<TProps> = ((props: TProps) => unknown) | {
  readonly $$typeof: symbol;
};
/** How a component is loaded: `() => import('./card.js')`, to it or to a module that exports it. */
type Loader<TProps> = () => Promise<PackageComponent<TProps> | {
  readonly default: PackageComponent<TProps>;
}>;
/** What the package's own page is given: nothing. */
type PageProps = Readonly<Record<never, never>>;
/** What the package's background is given: nothing. */
type BackgroundProps = Readonly<Record<never, never>>;
/**
 * What a card is given: the shared card's props, typed by its declaration - its id, its sizes and
 * its options' values. `source` is `{ kind: 'package', id }`.
 */
type CardProps<TCard extends CardDefinition = CardDefinition> = CardProps$1<OptionsOf<TCard>, SizeOf<TCard>> & {
  readonly cardId: TCard['id'];
};
/** What an entity view is given. */
type EntityViewProps<TType extends EntityTypeDefinition = EntityTypeDefinition> = {
  readonly entityId: EntityId;
  readonly type: TType['id'];
};
//#endregion
export { PackageComponent as a, CardPadding as c, defineCard as d, Loader as i, OptionsOf as l, CardProps as n, PageProps as o, EntityViewProps as r, CardDefinition as s, BackgroundProps as t, SizeOf as u };