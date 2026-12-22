/** The tile of a scene's block: its icon in the colour it will have, grey when it will be off. */
import { EntityTile, type EntityTileProps } from '@/routes/library/entity-tile';
import type { SceneFace } from '@/routes/library/scene-editor/scene-face';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';

/** What the tile needs. */
export type SceneTileProps = Pick<EntityTileProps, 'size' | 'className'> & {
  readonly face: SceneFace;

  /** Whether it will be off. */
  readonly isOff: boolean;
};

/**
 * Renders the tile.
 *
 * @param props - See {@link SceneTileProps}.
 * @returns The tile, in the `--lane` of what holds it.
 */
export function SceneTile(props: SceneTileProps) {
  const { face, isOff, size = 'cell', className } = props;
  const { icons } = useSceneHouse();

  return (
    <EntityTile
      icon={face.iconId === null ? undefined : icons.get(face.iconId)}
      kind={face.kind}
      isActive={!isOff}
      isInLane
      size={size}
      {...(className === undefined ? {} : { className })}
    />
  );
}
