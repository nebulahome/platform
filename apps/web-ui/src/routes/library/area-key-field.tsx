/**
 * A field that holds an area by its key: the house, a floor or a room, listed under its floor.
 *
 * An automation names an area by its key - `living_room` - because the key never changes. It
 * used to be typed, which asked a person to remember a slug the interface had invented for
 * them; now it is picked from the house in the room picker, the whole house and each whole floor
 * offered too. A key the house no longer has shows as an unknown room and is kept. Before there is
 * a house there is nothing to choose, and the field is typed as it was.
 */
import { useTranslation } from 'react-i18next';

import { TextField } from '@nebulahome/ui';

import { RoomPicker } from '@/routes/library/room-picker';
import { useAreas } from '@/routes/library/use-areas';

/** What the field needs. */
export type AreaKeyFieldProps = {
  /** What the area is for. */
  readonly label: string;

  /** The key chosen so far; empty for none. */
  readonly value: string;

  /** Called with the new key. */
  readonly onChange: (key: string) => void;
};

/**
 * Renders the field.
 *
 * @param props - See {@link AreaKeyFieldProps}.
 * @returns The field.
 */
export function AreaKeyField(props: AreaKeyFieldProps) {
  const { t } = useTranslation();

  const { label, value, onChange } = props;
  const { tree } = useAreas();

  if (tree === null) {
    return (
      <TextField
        label={label}
        size="compact"
        placeholder={t('library.areaKeyField.livingRoom', 'living_room')}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    );
  }

  return (
    <RoomPicker
      by="key"
      label={label}
      none={t('library.areaKeyField.chooseAnArea', 'Choose an area…')}
      canPickHouse
      canPickFloors
      value={value === '' ? null : value}
      onChange={(key) => {
        onChange(key ?? '');
      }}
    />
  );
}
