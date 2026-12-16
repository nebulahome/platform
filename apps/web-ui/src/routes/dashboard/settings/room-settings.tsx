/**
 * The settings of a room card, in the floating panel, above its size: which room it stands for.
 * A new room card waits for this choice; once made, the card is no longer left out at Done.
 */
import { useTranslation } from 'react-i18next';

import type { DashboardRoomCard } from '@nebulahome/contracts';

import type { TypeSettingsProps } from '@/routes/dashboard/settings/type-settings';
import { RoomPicker } from '@/routes/library/room-picker';
import { useAreas } from '@/routes/library/use-areas';

/**
 * Renders the settings.
 *
 * @param props - See {@link TypeSettingsProps}.
 * @returns The fields.
 */
export function RoomSettings(props: TypeSettingsProps<DashboardRoomCard>) {
  const { t } = useTranslation();

  const { card, isPending, onChange, onSettled } = props;
  const { tree } = useAreas();
  const hasNoRoom = tree === null || tree.floors.every((floor) => floor.rooms.length === 0);

  return (
    <RoomPicker
      by="key"
      label={t('dashboard.settings.room.where', 'Where')}
      none={null}
      canPickFloors
      canAddRoom={false}
      // A new card waits for its room under a stand-in key.
      value={card.areaKey === 'pending' ? null : card.areaKey}
      hint={
        hasNoRoom
          ? t('dashboard.settings.room.noAreas', 'Make a room on the Areas page first.')
          : undefined
      }
      onChange={(areaKey) => {
        if (areaKey === null) {
          return;
        }

        onChange((current) => (current.type === 'room' ? { ...current, areaKey } : current));

        if (isPending) {
          onSettled();
        }
      }}
    />
  );
}
