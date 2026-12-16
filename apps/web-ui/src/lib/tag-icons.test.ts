/**
 * The tag helpers: the icon a name suggests, a new tag's colour, the name clash and the order.
 */
import { describe, expect, it } from 'vitest';

import { TAG_COLORS, type TagView } from '@nebulahome/contracts';

import { suggestIconByName } from '@/lib/icon-from-name';
import {
  byTagName,
  freshTagColor,
  TAG_ICON_FALLBACK,
  TAG_ICON_RULES,
  tagNamed,
} from '@/lib/tag-icons';

/**
 * A tag with only what the helpers read.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param color - Its colour.
 * @returns The tag.
 */
function tag(id: string, name: string, color: TagView['color'] = 'red'): TagView {
  return { id, key: id, name, color, icon: null, deviceCount: 0, entityCount: 0 };
}

describe('TAG_ICON_RULES', () => {
  it('suggests an icon from an Italian or English name, accents folded', () => {
    expect(suggestIconByName('Esterno', TAG_ICON_RULES, TAG_ICON_FALLBACK)).toBe('trees');
    expect(suggestIconByName('Batteria', TAG_ICON_RULES, TAG_ICON_FALLBACK)).toBe('battery-medium');
    expect(suggestIconByName('Luci notte', TAG_ICON_RULES, TAG_ICON_FALLBACK)).toBe('moon');
    expect(suggestIconByName('Natalè', TAG_ICON_RULES, TAG_ICON_FALLBACK)).toBe('gift');
  });

  it('falls back to the tag glyph', () => {
    expect(suggestIconByName('Zzz', TAG_ICON_RULES, TAG_ICON_FALLBACK)).toBe('tag');
  });
});

describe('freshTagColor', () => {
  it('takes the first colour no tag uses', () => {
    expect(freshTagColor([{ color: 'red' }, { color: 'amber' }])).toBe('orange');
  });

  it('takes red once every colour is used', () => {
    expect(freshTagColor(TAG_COLORS.map((color) => ({ color })))).toBe('red');
  });
});

describe('tagNamed', () => {
  const tags = [tag('a', 'Città'), tag('b', 'Esterno')];

  it('finds a clash with case, accents and outer spaces set aside', () => {
    expect(tagNamed(tags, '  citta ')?.id).toBe('a');
  });

  it('ignores the tag being edited and a blank name', () => {
    expect(tagNamed(tags, 'Città', 'a')).toBeUndefined();
    expect(tagNamed(tags, '   ')).toBeUndefined();
  });
});

describe('byTagName', () => {
  it('sorts by name, case and accents aside', () => {
    const sorted = byTagName([tag('1', 'zona'), tag('2', 'Èsterno'), tag('3', 'batteria')], 'it');

    expect(sorted.map((each) => each.name)).toEqual(['batteria', 'Èsterno', 'zona']);
  });
});
