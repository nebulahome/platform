/**
 * What the room forms and tiles share: the icon a room's name suggests, the names offered for a new
 * room, the colours a room may be given, and the colour it is drawn in when it was given none (the
 * colour of its icon, so rooms of the same kind match).
 */
import type { AreaView, TagColor } from '@nebulahome/contracts';

import { defineMessage, type Message } from '@/i18n/messages';
import type { IconRule } from '@/lib/icon-from-name';

/** The icon a room's folded name suggests: the first match wins, else {@link ROOM_ICON_FALLBACK}. */
export const ROOM_ICON_RULES: readonly IconRule[] = [
  [/pranzo|dining/u, 'utensils'],
  [/cameret|kid|nurser|bimb|bamb/u, 'baby'],
  [/cucin|kitchen|cook/u, 'cooking-pot'],
  [/sala|soggiorn|salott|living|lounge/u, 'sofa'],
  [/camer|bed|letto/u, 'bed-double'],
  [/bagn|bath|wc|toilet|docc|shower/u, 'bath'],
  [/studi|office|ufficio|work/u, 'briefcase'],
  [/lavand|laundry|utility/u, 'washing-machine'],
  [/garage|autorimessa/u, 'car'],
  [/giardin|garden|cortil|yard/u, 'trees'],
  [/palestr|gym/u, 'dumbbell'],
  [/cantin|cellar/u, 'wine'],
  [/ripost|storage|soffitt|attic|sgabuzz/u, 'archive'],
  [/terrazz|balcon|terrace|patio/u, 'sun'],
  [/ingress|hall|corridoi|entrance|disimpegno/u, 'door-open'],
  [/cinema|media/u, 'tv'],
  [/gioc|play|game/u, 'gamepad-2'],
];

/** The icon of a room whose name no rule knows. */
export const ROOM_ICON_FALLBACK = 'door-open';

/** The names offered under the name field of a new room. */
export const ROOM_NAME_SUGGESTIONS: readonly Message[] = [
  defineMessage('areas.suggestions.kitchen', 'Kitchen'),
  defineMessage('areas.suggestions.livingRoom', 'Living room'),
  defineMessage('areas.suggestions.bedroom', 'Bedroom'),
  defineMessage('areas.suggestions.bathroom', 'Bathroom'),
  defineMessage('areas.suggestions.office', 'Office'),
  defineMessage('areas.suggestions.hallway', 'Hallway'),
  defineMessage('areas.suggestions.laundry', 'Laundry'),
  defineMessage('areas.suggestions.garage', 'Garage'),
  defineMessage('areas.suggestions.kidsRoom', 'Kids room'),
  defineMessage('areas.suggestions.diningRoom', 'Dining room'),
];

/** The colours a room may be given besides Auto. */
export const ROOM_COLORS: readonly TagColor[] = [
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'violet',
  'pink',
];

/** The Auto colour of a room by its icon; icons not listed stay neutral. */
export const ROOM_ICON_HUES: Readonly<Record<string, TagColor>> = {
  'cooking-pot': 'orange',
  utensils: 'orange',
  flame: 'orange',
  sofa: 'violet',
  armchair: 'violet',
  shirt: 'violet',
  'bed-double': 'indigo',
  'bed-single': 'indigo',
  bed: 'indigo',
  baby: 'pink',
  'gamepad-2': 'pink',
  'flower-2': 'pink',
  music: 'pink',
  wine: 'pink',
  bath: 'teal',
  'shower-head': 'teal',
  briefcase: 'green',
  trees: 'green',
  fence: 'green',
  'book-open': 'amber',
  sun: 'amber',
  lamp: 'amber',
  'lamp-desk': 'amber',
  monitor: 'blue',
  tv: 'blue',
  'washing-machine': 'blue',
  dumbbell: 'red',
};

/**
 * The Auto colour of an icon.
 *
 * @param icon - The icon id, or null.
 * @returns Its colour, or null (neutral).
 */
export function roomHueOf(icon: string | null): TagColor | null {
  return icon === null ? null : (ROOM_ICON_HUES[icon] ?? null);
}

/**
 * The colour a room is drawn in: its own, or Auto from its icon.
 *
 * @param room - The room.
 * @returns A palette key, or null (neutral).
 */
export function roomColorOf(room: Pick<AreaView, 'color' | 'icon'>): TagColor | null {
  return room.color ?? roomHueOf(room.icon);
}
