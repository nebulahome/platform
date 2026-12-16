/**
 * The room helpers: the icon a name suggests and the colour a room is drawn in.
 */
import { describe, expect, it } from 'vitest';

import { suggestIconByName } from '@/lib/icon-from-name';
import { ROOM_ICON_FALLBACK, ROOM_ICON_RULES, roomColorOf, roomHueOf } from '@/lib/room-icons';

/**
 * The icon a room's name suggests.
 *
 * @param name - As typed.
 * @returns The icon id.
 */
function iconOf(name: string): string {
  return suggestIconByName(name, ROOM_ICON_RULES, ROOM_ICON_FALLBACK);
}

describe('ROOM_ICON_RULES', () => {
  it('takes the first rule that matches', () => {
    expect(iconOf('Sala da pranzo')).toBe('utensils');
    expect(iconOf('Cameretta')).toBe('baby');
    expect(iconOf('Camera da letto')).toBe('bed-double');
    expect(iconOf('Cucina')).toBe('cooking-pot');
  });

  it('folds case and accents', () => {
    expect(iconOf('BAGNO')).toBe('bath');
    expect(iconOf('Lavanderìa')).toBe('washing-machine');
  });

  it('falls back to the door', () => {
    expect(iconOf('Zzz')).toBe('door-open');
    expect(iconOf('')).toBe('door-open');
  });
});

describe('roomHueOf', () => {
  it('reads the colour of an icon, or none', () => {
    expect(roomHueOf('bath')).toBe('teal');
    expect(roomHueOf('car')).toBeNull();
    expect(roomHueOf(null)).toBeNull();
  });
});

describe('roomColorOf', () => {
  it('prefers the colour the room was given', () => {
    expect(roomColorOf({ color: 'pink', icon: 'bath' })).toBe('pink');
  });

  it('takes its icon’s colour on Auto', () => {
    expect(roomColorOf({ color: null, icon: 'sofa' })).toBe('violet');
    expect(roomColorOf({ color: null, icon: 'door-open' })).toBeNull();
  });
});
