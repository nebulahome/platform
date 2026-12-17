/**
 * The fields of a room - its name with its icon, its floor, its colour - shared by the Areas page's
 * Add / Edit room dialog and the room picker's Add room form, so a room is made the same way
 * wherever it is made.
 *
 * The icon follows the name as it is typed ("Bagno" draws a bath) until one is picked, and Auto
 * colours the room in its icon's colour. The caller owns the draft and the buttons; Enter in the
 * name is handed to the caller, which checks its button is enabled.
 */
import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { TAG_NAME_MAXIMUM_LENGTH, type AreaView, type TagColor } from '@nebulahome/contracts';
import { Chip, ColorSwatches, RadioGroup } from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import type { FloorNode } from '@/lib/area-tree';
import { suggestIconByName } from '@/lib/icon-from-name';
import {
  ROOM_COLORS,
  ROOM_ICON_FALLBACK,
  ROOM_ICON_RULES,
  ROOM_NAME_SUGGESTIONS,
  roomHueOf,
} from '@/lib/room-icons';
import { foldForSearch } from '@/lib/search-text';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { NameIconField } from '@/routes/library/name-icon-field';

/** A room as it is being written. */
export type RoomDraft = {
  readonly name: string;

  /** The icon shown: suggested by the name, or picked. */
  readonly icon: string;

  /** Whether the icon still follows the name. */
  readonly isIconAuto: boolean;
  readonly floorId: string;

  /** A palette key; null for Auto (the icon's colour). */
  readonly color: TagColor | null;
};

/** What the fields need. */
export type RoomFormFieldsProps = {
  readonly draft: RoomDraft;
  readonly onChange: (next: RoomDraft) => void;

  /** The floors, by level, with their rooms. */
  readonly floors: readonly FloorNode[];

  /** Whether the room is being made: only then are names suggested. */
  readonly isNew: boolean;

  /** The name input, for a caller that focuses it. */
  readonly nameRef?: RefObject<HTMLInputElement | null> | undefined;

  /** Enter in the name; the caller checks its button is enabled. */
  readonly onSubmit: () => void;
};

/** How many names are suggested at most. */
const SUGGESTIONS_MAX = 5;

/**
 * A new room's draft: the icon its name suggests, Auto colour.
 *
 * @param floorId - The floor it goes on.
 * @param name - The name it starts with.
 * @returns The draft.
 */
export function newRoomDraft(floorId: string, name = ''): RoomDraft {
  return {
    name,
    icon: suggestIconByName(name, ROOM_ICON_RULES, ROOM_ICON_FALLBACK),
    isIconAuto: true,
    floorId,
    color: null,
  };
}

/**
 * The draft of a room that exists: its icon stays as it is.
 *
 * @param room - The room.
 * @returns The draft.
 */
export function roomDraftOf(room: AreaView): RoomDraft {
  return {
    name: room.name,
    icon: room.icon ?? ROOM_ICON_FALLBACK,
    isIconAuto: false,
    floorId: room.parentId ?? '',
    color: room.color,
  };
}

/**
 * Whether a draft differs from the room it edits.
 *
 * @param draft - The draft.
 * @param room - The room.
 * @returns True when Save has something to send.
 */
export function isRoomDraftChanged(draft: RoomDraft, room: AreaView): boolean {
  return (
    draft.name.trim() !== room.name ||
    draft.icon !== (room.icon ?? ROOM_ICON_FALLBACK) ||
    draft.floorId !== room.parentId ||
    draft.color !== room.color
  );
}

/**
 * Renders the fields.
 *
 * @param props - See {@link RoomFormFieldsProps}.
 * @returns The name and icon, the floor and the colour.
 */
export function RoomFormFields(props: RoomFormFieldsProps) {
  const { t } = useTranslation();

  const { draft, onChange, floors, isNew, nameRef, onSubmit } = props;
  const ownRef = useRef<HTMLInputElement>(null);
  const name = nameRef ?? ownRef;
  const floorBox = useRef<HTMLDivElement>(null);
  const hue = roomHueOf(draft.icon);

  const onFloor = floors.find((node) => node.floor.id === draft.floorId)?.rooms ?? [];
  const taken = new Set(onFloor.map((room) => foldForSearch(room.name)));
  const suggestions =
    isNew && draft.name.trim() === ''
      ? ROOM_NAME_SUGGESTIONS.map((message) => text(message))
          .filter((suggestion) => !taken.has(foldForSearch(suggestion)))
          .slice(0, SUGGESTIONS_MAX)
          .map((suggestion) => ({
            name: suggestion,
            icon: suggestIconByName(suggestion, ROOM_ICON_RULES, ROOM_ICON_FALLBACK),
          }))
      : [];
  const icons = useCatalogueIcons(suggestions.map((suggestion) => suggestion.icon));

  // The chosen floor in the middle of its list as the form opens; never the page scrolled.
  useLayoutEffect(() => {
    const chosen = floorBox.current?.querySelector('input:checked')?.closest('label');
    const list = chosen?.parentElement;

    if (chosen instanceof HTMLElement && list instanceof HTMLElement) {
      list.scrollTop = chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2;
    }
  }, []);

  /**
   * Takes a new name, and the icon it suggests while the icon follows it.
   *
   * @param next - The name.
   */
  const rename = (next: string): void => {
    onChange({
      ...draft,
      name: next,
      icon: draft.isIconAuto
        ? suggestIconByName(next, ROOM_ICON_RULES, ROOM_ICON_FALLBACK)
        : draft.icon,
    });
  };

  /**
   * Hands Enter to the caller.
   *
   * @param event - The key press in the name.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onSubmit();
    }
  };

  /**
   * Says how many rooms a floor has.
   *
   * @param count - How many.
   * @returns "Empty", "1 room", "3 rooms".
   */
  const roomsWord = (count: number): string =>
    count === 0
      ? t('library.roomForm.empty', 'Empty')
      : t('library.roomForm.rooms', {
          count,
          defaultValue_one: '{{count}} room',
          defaultValue_other: '{{count}} rooms',
        });

  return (
    <div className="flex flex-col gap-5.5">
      <NameIconField
        label={t('library.roomForm.nameAndIcon', 'Name and icon')}
        value={draft.name}
        onChange={rename}
        icon={draft.icon}
        onIconChange={(view) => {
          onChange({ ...draft, icon: view.id, isIconAuto: false });
        }}
        tagColor={draft.color ?? hue}
        placeholder={t('library.roomForm.namePlaceholder', 'Kitchen, Bedroom…')}
        maxLength={TAG_NAME_MAXIMUM_LENGTH}
        inputRef={name}
        onKeyDown={onKeyDown}
        hint={
          draft.isIconAuto
            ? undefined
            : t('library.roomForm.iconPicked', 'Click the icon to pick another.')
        }
        below={
          suggestions.length === 0 ? undefined : (
            // One line, as many as fit, 10 px under the name (the boards' gap).
            <div className="mt-0.5 flex h-8 flex-wrap gap-1.5 overflow-hidden">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion.name}
                  type="button"
                  className="press rounded-pill hover:*:bg-surface-high hover:*:text-foreground"
                  onClick={() => {
                    rename(suggestion.name);
                    name.current?.focus();
                  }}
                >
                  <Chip
                    size="large"
                    tone="quiet"
                    icon={<DeviceIcon icon={icons.get(suggestion.icon)} size={14} />}
                  >
                    {suggestion.name}
                  </Chip>
                </button>
              ))}
            </div>
          )
        }
      />

      <div ref={floorBox}>
        <RadioGroup
          label={t('library.roomForm.floor', 'Floor')}
          look="cards"
          size="small"
          labelLook="field"
          listClassName="relative max-h-56.5 overflow-y-auto"
          value={draft.floorId}
          onChange={(floorId) => {
            onChange({ ...draft, floorId });
          }}
          options={floors.map((node) => ({
            value: node.floor.id,
            label: node.floor.name,
            meta: roomsWord(node.rooms.length),
          }))}
        />
      </div>

      <div className="flex flex-col gap-2">
        <ColorSwatches
          label={t('library.roomForm.colour', 'Colour')}
          labelLook="field"
          size="medium"
          colors={ROOM_COLORS}
          auto={{
            label: t('library.roomForm.auto', 'Auto'),
            color: hue,

            /** Auto: the colour of the icon. */
            onChoose: () => {
              onChange({ ...draft, color: null });
            },
          }}
          value={draft.color}
          onChange={(color) => {
            onChange({ ...draft, color });
          }}
        />
        <p className="text-caption text-foreground-subtle">
          {t(
            'library.roomForm.autoHint',
            'Auto takes the colour of the icon, so rooms of the same kind match.',
          )}
        </p>
      </div>
    </div>
  );
}
