/**
 * One card that is not a container, by its type, and the words a card is called by.
 */
import type { DashboardCard, DashboardLeafCard } from '@nebulahome/contracts';

import { kindName } from '@/dashboard/card-options';
import { translate } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { ActionsCard } from '@/routes/dashboard/cards/actions-card';
import { ActivityCard } from '@/routes/dashboard/cards/activity-card';
import { AgendaCard } from '@/routes/dashboard/cards/agenda-card';
import { AutomationCard } from '@/routes/dashboard/cards/automation-card';
import { CardEmpty } from '@/routes/dashboard/cards/card-kit';
import { CardFrame } from '@/routes/dashboard/cards/card-parts';
import { ClockCard } from '@/routes/dashboard/cards/clock-card';
import { CompareCard } from '@/routes/dashboard/cards/compare-card';
import { EnergyCard } from '@/routes/dashboard/cards/energy/energy-card';
import { EntityCard } from '@/routes/dashboard/cards/entity-card';
import { ExtensionCard } from '@/routes/dashboard/cards/extension-card';
import { ListCard } from '@/routes/dashboard/cards/list-card';
import { RoomCard } from '@/routes/dashboard/cards/room-card';
import { SceneCard } from '@/routes/dashboard/cards/scene-card';
import { ShortcutCard } from '@/routes/dashboard/cards/shortcut-card';
import { SummaryCard, summaryName } from '@/routes/dashboard/cards/summary-card';
import { TogetherCard } from '@/routes/dashboard/cards/together-card';
import { declaredCardOf, type DashboardData } from '@/routes/dashboard/use-dashboard-data';

/** What drawing a card needs. */
export type CardViewProps = {
  readonly card: DashboardLeafCard;
  readonly data: DashboardData;

  /** Whether the dashboard is being edited. */
  readonly isEditing?: boolean;
};

/** The cards that are nothing without the house's entities; the others have a read of their own, or none. */
const ENTITY_CARDS: ReadonlySet<DashboardCard['type']> = new Set([
  'entity',
  'energy',
  'together',
  'summary',
  'room',
  'list',
  'compare',
  'activity',
]);

/**
 * Whether a card has something to show without the house's entities.
 *
 * @param card - The card.
 * @returns False for one that cannot say anything true without them.
 */
function drawsWithoutEntities(card: DashboardLeafCard): boolean {
  return card.type === 'actions'
    ? card.items.every((item) => item.kind === 'scene')
    : !ENTITY_CARDS.has(card.type);
}

/**
 * Renders a card that is not a container.
 *
 * @param props - See {@link CardViewProps}.
 * @returns The card.
 */
export function CardView(props: CardViewProps) {
  const { card, data, isEditing = false } = props;

  // Not "removed", nor empty: nobody knows what the house has.
  if (data.error != null && !drawsWithoutEntities(card)) {
    return (
      <CardFrame label={cardTitle(card, data)} tone="faint">
        <CardEmpty>{toMessage(data.error)}</CardEmpty>
      </CardFrame>
    );
  }

  switch (card.type) {
    case 'entity':
      return <EntityCard card={card} data={data} />;
    case 'scene':
      return <SceneCard card={card} data={data} />;
    case 'clock':
      return <ClockCard card={card} />;
    case 'energy':
      return <EnergyCard card={card} data={data} />;
    case 'extension':
      return <ExtensionCard card={card} isEditing={isEditing} onEdit={data.editCard} />;
    case 'together':
      return <TogetherCard card={card} data={data} />;
    case 'summary':
      return <SummaryCard card={card} data={data} />;
    case 'room':
      return <RoomCard card={card} data={data} />;
    case 'list':
      return <ListCard card={card} data={data} />;
    case 'actions':
      return <ActionsCard card={card} data={data} />;
    case 'compare':
      return <CompareCard card={card} data={data} />;
    case 'activity':
      return <ActivityCard card={card} data={data} />;
    case 'automation':
      return <AutomationCard card={card} data={data} />;
    case 'shortcut':
      return <ShortcutCard card={card} data={data} />;
    case 'agenda':
      return <AgendaCard card={card} />;
  }
}

/**
 * What a card is called: its own title, or the name of what it shows.
 *
 * @param card - The card.
 * @param data - What the page read, for the names.
 * @returns The name.
 */
export function cardTitle(card: DashboardCard, data: DashboardData): string {
  switch (card.type) {
    case 'entity': {
      const entity = data.entityById.get(card.entityId);

      return card.title ?? (entity === undefined ? card.entityId : data.entityTitleOf(entity));
    }
    case 'scene':
      return card.title ?? data.sceneById.get(card.sceneId)?.name ?? 'Scene';
    case 'clock':
      return translate('dashboard.cardView.clock', 'Clock');
    case 'energy':
      return card.title ?? 'Energy';
    case 'extension':
      return card.title ?? declaredCardOf(card, data)?.name ?? `${card.source.id} · ${card.cardId}`;
    case 'together':
      return (
        card.title ??
        targetGroupName(card.target, data) ??
        kindName(`together-${card.target.domain}`)
      );
    case 'summary':
      return card.title ?? summaryName(card.what);
    case 'room':
      return card.title ?? areaNameOf(card.areaKey, data) ?? kindName('room');
    case 'list':
    case 'actions':
    case 'compare':
    case 'activity':
    case 'automation':
    case 'shortcut':
    case 'agenda':
      return card.title ?? kindName(card.type);
    case 'container':
      return card.title;
  }
}

/**
 * An area's name from the house areas list, falling back to entities placed in it.
 *
 * @param areaKey - The area, or none.
 * @param data - What the page read.
 * @returns Its name; null when unknown.
 */
function areaNameOf(areaKey: string | null, data: DashboardData): string | null {
  if (areaKey === null) {
    return null;
  }

  const fromAreas = data.areas.find((area) => area.key === areaKey)?.name;
  if (fromAreas !== undefined) {
    return fromAreas;
  }

  for (const entity of data.entityById.values()) {
    if (entity.areaKey === areaKey && entity.areaName !== null) {
      return entity.areaName;
    }
  }

  return null;
}

/**
 * The area or tag name of a target, or null for explicit entity targets.
 *
 * @param target - The target.
 * @param data - What the page read.
 * @returns The group name, or null.
 */
function targetGroupName(
  target: Extract<DashboardCard, { type: 'together' }>['target'],
  data: DashboardData,
): string | null {
  if (target.kind === 'area') {
    return areaNameOf(target.areaKey, data);
  }

  if (target.kind === 'tag') {
    return data.tags.find((tag) => tag.key === target.tagKey)?.name ?? null;
  }

  return null;
}
