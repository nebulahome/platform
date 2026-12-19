/**
 * A compact overlapping stack of entity tiles representing a multi-entity target.
 *
 * Up to three entities render as overlapping tiny tiles; from four onward, two tiles are followed
 * by a `+N` counter well so the field face always fits on one line.
 */
import type { EntityView } from '@nebulahome/contracts';
import { cn } from '@nebulahome/ui';

import { capabilityStateOf } from '@/library/entity-control';
import { entityKindOf } from '@/library/entity-kind';
import { isActiveState } from '@/library/history-series';
import type { EntityDirectory } from '@/routes/library/entity-picker/use-entity-directory';
import { EntityTile } from '@/routes/library/entity-tile';

/** What the stack needs. */
export type TileStackProps = {
  /** Active entities to represent. */
  readonly entities: readonly EntityView[];

  /** Icons and live readings for each entity tile. */
  readonly directory: Pick<EntityDirectory, 'icons' | 'readings'>;
};

/**
 * Renders up to three overlapping tiny entity tiles, or two tiles and a `+N` well.
 *
 * @param props - See {@link TileStackProps}.
 * @returns The overlapping stack.
 */
export function TileStack(props: TileStackProps) {
  const { entities, directory } = props;
  const shown = entities.length <= 3 ? entities : entities.slice(0, 2);
  const overflow = entities.length > 3 ? entities.length - 2 : 0;

  return (
    <span aria-hidden="true" className="flex shrink-0 items-center">
      {shown.map((entity, index) => {
        const live = directory.readings[entity.entityId];

        return (
          <EntityTile
            key={entity.entityId}
            size="tiny"
            icon={entity.icon === null ? undefined : directory.icons.get(entity.icon)}
            kind={entityKindOf(entity)}
            isActive={isActiveState(capabilityStateOf(entity, live))}
            isAvailable={live?.isAvailable ?? entity.isAvailable}
            className={cn('ring-2 ring-surface-raised', index > 0 && '-ml-1.5')}
          />
        );
      })}
      {overflow > 0 ? (
        <span className="-ml-1.5 flex size-5 shrink-0 items-center justify-center rounded-chip bg-border-strong font-mono text-[10.5px] text-foreground tabular-nums ring-2 ring-surface-raised">
          {`+${String(overflow)}`}
        </span>
      ) : null}
    </span>
  );
}
