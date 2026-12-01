/**
 * The robot vacuum's map, as the canvas draws it (`N-Entity-Modal-Vacuum-Areas`): its rooms to
 * tap, numbered in the order they will be cleaned, the dock and the robot. Its colours are the
 * drawing's own (`art-*`), the same in both themes.
 */
import { useTranslation } from 'react-i18next';

import type { VacuumRoom } from '@nebulahome/contracts';
import { cn } from '@nebulahome/ui';

/**
 * Lays rooms out on the map: from their outlines when the robot shares them, otherwise in a
 * grid, so a map always has its rooms to tap.
 *
 * @param rooms - The rooms.
 * @returns Each room's box, in percent of the map.
 */
function roomBoxes(
  rooms: readonly VacuumRoom[],
): { room: VacuumRoom; left: number; top: number; width: number; height: number }[] {
  const columns =
    rooms.length <= 2 ? rooms.length : rooms.length <= 4 ? 2 : rooms.length <= 9 ? 3 : 4;
  const rows = Math.ceil(rooms.length / Math.max(1, columns));

  return rooms.map((room, index) => {
    if (room.outline !== undefined) {
      const xs = room.outline.map(([x]) => x);
      const ys = room.outline.map(([, y]) => y);
      const left = Math.min(...xs);
      const top = Math.min(...ys);

      return { room, left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
    }

    const column = index % columns;
    const row = Math.floor(index / columns);

    return {
      room,
      left: (column / columns) * 100,
      top: (row / rows) * 100,
      width: 100 / columns,
      height: 100 / rows,
    };
  });
}

/** What the map needs. */
export type RoomMapProps = {
  readonly rooms: readonly VacuumRoom[];
  readonly picked: readonly string[];
  readonly onToggle: (id: string) => void;
  readonly isCleaning: boolean;
  readonly disabled: boolean;
};

/**
 * The vacuum's map: its rooms, those picked lit and numbered in the order they will be cleaned,
 * the dock and the robot.
 *
 * @param props - See {@link RoomMapProps}.
 * @returns The map.
 */
export function RoomMap(props: RoomMapProps) {
  const { t } = useTranslation();
  const { rooms, picked, onToggle, isCleaning, disabled } = props;

  return (
    <div
      role="group"
      aria-label={t('entity.sheet.robot.mapLabel', 'Map, tap rooms to pick them')}
      className="relative h-47.5 overflow-hidden rounded-card border border-border-strong bg-[radial-gradient(120%_90%_at_50%_0%,var(--color-art-deep),var(--color-art-map-floor))]"
    >
      <div className="absolute inset-2">
        {roomBoxes(rooms).map(({ room, left, top, width, height }) => {
          const order = picked.indexOf(room.id);
          const isPicked = order >= 0;

          return (
            <button
              key={room.id}
              type="button"
              aria-pressed={isPicked}
              aria-label={room.name}
              disabled={disabled}
              onClick={() => {
                onToggle(room.id);
              }}
              className={cn(
                'press absolute cursor-pointer rounded-chip border p-0 text-left transition-colors duration-200',
                isPicked ? 'border-cyan/60 bg-cyan/16' : 'border-art-room-edge bg-art-room',
              )}
              // eslint-disable-next-line react/forbid-dom-props -- each room where the map has it, a gap between
              style={{
                left: `calc(${String(left)}% + 3px)`,
                top: `calc(${String(top)}% + 3px)`,
                width: `calc(${String(width)}% - 6px)`,
                height: `calc(${String(height)}% - 6px)`,
              }}
            >
              <span
                className={cn(
                  'absolute top-1.5 left-2 max-w-[calc(100%-16px)] truncate text-micro',
                  isPicked ? 'text-foreground' : 'text-foreground-subtle',
                )}
              >
                {room.name}
              </span>
              {isPicked ? (
                <span className="absolute right-1.5 bottom-1.5 flex size-4.5 items-center justify-center rounded-full bg-cyan font-mono text-micro font-semibold text-canvas">
                  {order + 1}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <span
        title={t('entity.sheet.robot.dock', 'Dock')}
        className="absolute right-4 bottom-2.5 h-2 w-4.5 rounded-[3px] bg-success"
      />
      <span
        title={t('entity.sheet.robot.robot', 'Robot')}
        className={cn(
          'absolute right-4 size-4.5 rounded-full border-3 border-surface bg-cyan shadow-[0_0_0_1px_var(--color-cyan)]',
          isCleaning ? 'top-14' : 'bottom-4.5',
        )}
      />
    </div>
  );
}
