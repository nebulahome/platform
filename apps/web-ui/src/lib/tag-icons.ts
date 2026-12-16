/**
 * What the tag forms and lists share: the icon a tag's name suggests, the colour a new tag
 * starts with, the name clash, the order tags are listed in, and the "No tag" value of a filter.
 */
import { TAG_COLORS, type TagColor, type TagView } from '@nebulahome/contracts';

import { defineMessage, type Message } from '@/i18n/messages';
import type { IconRule } from '@/lib/icon-from-name';
import { foldForSearch } from '@/lib/search-text';

/** The icon a tag's folded name suggests: the first match wins, else {@link TAG_ICON_FALLBACK}. */
export const TAG_ICON_RULES: readonly IconRule[] = [
  [/estern|outdoor|outside|giardin|garden/u, 'trees'],
  [/batter/u, 'battery-medium'],
  [/nott|night|sera|sleep/u, 'moon'],
  [/consum|energ|power|potenz/u, 'zap'],
  [/sicur|secur|allarm|alarm/u, 'shield'],
  [/vacanz|holiday|away|travel/u, 'plane'],
  [/clima|climate|temp|riscald|heat/u, 'thermometer'],
  [/ospit|guest|famil/u, 'users'],
  [/natal|christmas|xmas|fest/u, 'gift'],
  [/luc|light|lamp/u, 'lightbulb'],
  [/bimb|kid|child|bamb/u, 'baby'],
  [/cane|dog|pet|gatto|cat/u, 'dog'],
  [/acqua|water|irrig/u, 'droplets'],
];

/** The icon of a tag whose name no rule knows. */
export const TAG_ICON_FALLBACK = 'tag';

/** "No tag" inside a filter's value list: it cannot be a tag id (a uuid). */
export const NO_TAG = '-';

/** The empty Tags page's suggestions: a name, a colour and an icon each. */
export const TAG_SUGGESTIONS = [
  {
    name: defineMessage('tags.suggestions.outdoors', 'Outdoors'),
    color: 'green',
    icon: 'trees',
  },
  {
    name: defineMessage('tags.suggestions.battery', 'Battery'),
    color: 'amber',
    icon: 'battery-medium',
  },
  {
    name: defineMessage('tags.suggestions.nightLights', 'Night lights'),
    color: 'indigo',
    icon: 'moon',
  },
  { name: defineMessage('tags.suggestions.security', 'Security'), color: 'red', icon: 'shield' },
  { name: defineMessage('tags.suggestions.holiday', 'Holiday'), color: 'cyan', icon: 'plane' },
] as const satisfies readonly {
  readonly name: Message;
  readonly color: TagColor;
  readonly icon: string;
}[];

/**
 * The colour a new tag starts with: the first of the palette no tag uses, else red.
 *
 * @param tags - Every tag.
 * @returns A colour.
 */
export function freshTagColor(tags: readonly Pick<TagView, 'color'>[]): TagColor {
  const used = new Set(tags.map((tag) => tag.color));

  return TAG_COLORS.find((color) => !used.has(color)) ?? 'red';
}

/**
 * The tag a name clashes with: the same name once case, accents and outer spaces are set aside.
 *
 * @param tags - Every tag.
 * @param name - As typed.
 * @param exceptId - The tag being edited, which cannot clash with itself.
 * @returns The tag with that name, or undefined.
 */
export function tagNamed(
  tags: readonly TagView[],
  name: string,
  exceptId?: string,
): TagView | undefined {
  const folded = foldForSearch(name.trim());

  if (folded === '') {
    return undefined;
  }

  return tags.find((tag) => tag.id !== exceptId && foldForSearch(tag.name.trim()) === folded);
}

/**
 * Tags in name order, case and accents aside.
 *
 * @param tags - The tags.
 * @param locale - The interface's language.
 * @returns A sorted copy.
 */
export function byTagName(tags: readonly TagView[], locale: string): TagView[] {
  const collator = new Intl.Collator(locale, { sensitivity: 'base' });

  return [...tags].sort((one, other) => collator.compare(one.name, other.name));
}
