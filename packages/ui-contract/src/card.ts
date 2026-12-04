/**
 * What a card of the dashboard is given, whoever adds it - a package or an integration - and what
 * its option fields may hold to: the entities and devices an `entity` or a `device` option offers.
 */
import type { CapabilityName } from './capabilities.js';
import type { EntityDomain } from './entities.js';
import type { ExtensionSource } from './scope.js';

/** The cells a card can cover: 1×1, 2×1, 2×2 and 2×3. */
export type CardSize = 'small' | 'wide' | 'medium' | 'large';

/** What a card is given. */
export type CardProps<
  TOptions extends object = Readonly<Record<string, unknown>>,
  TSize extends CardSize = CardSize,
> = {
  /** Whose card it is: the package or the integration that adds it. */
  readonly source: ExtensionSource;

  readonly cardId: string;

  /** The card's declared name. */
  readonly name: string;

  /** What the owner titled this card, if anything. */
  readonly title: string | null;

  /** The size it is drawn at now. */
  readonly size: TSize;

  /** What its inspector asked, defaults applied. */
  readonly options: TOptions;

  /** Whether the dashboard is being edited: no interaction is expected. */
  readonly isEditing: boolean;

  /**
   * Whether it is drawn as a sample in the Add card catalogue, for a card that declares `preview`:
   * draw sample values, open no stream or subscription, send no command.
   */
  readonly isPreview: boolean;
};

/** Which entities an `entity` option, or an entity field, offers: those that pass every filter. */
export type EntityFieldFilter = {
  /** Only entities of these domains; any when not said. */
  readonly domains?: readonly EntityDomain[] | undefined;

  /** Only entities that have every one of these capabilities. */
  readonly capabilities?: readonly CapabilityName[] | undefined;
};

/**
 * Which devices a `device` option, or a device field, offers: those that pass every filter. An
 * integration's card may name only its own vendor.
 */
export type DeviceFieldFilter = {
  /** Only devices of this vendor (`acme`); any when not said. */
  readonly vendor?: string | undefined;

  /** Only devices of these drivers, by id (`duo`). */
  readonly drivers?: readonly string[] | undefined;

  /** Only devices of these models, by code (`DUO-2`). */
  readonly models?: readonly string[] | undefined;
};
