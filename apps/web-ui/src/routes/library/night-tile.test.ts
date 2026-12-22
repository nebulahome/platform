/**
 * The street map at night, on the colours OpenStreetMap draws with.
 */
import { describe, expect, it } from 'vitest';

import { paintNight } from '@/routes/library/night-tile';

/**
 * One spot of a tile, at night.
 *
 * @param red - Its red by day.
 * @param green - Its green.
 * @param blue - Its blue.
 * @returns The three at night, and the alpha it was left with.
 */
function atNight(red: number, green: number, blue: number): number[] {
  const pixels = new Uint8ClampedArray([red, green, blue, 255]);

  paintNight(pixels);

  return [...pixels];
}

describe('a tile at night', () => {
  it('makes the streets lighter than the ground round them, all the roads alike', () => {
    const [, , street = 0] = atNight(255, 255, 255);
    const [, , mainRoad = 0] = atNight(252, 214, 164);
    const [, , ground = 0] = atNight(242, 239, 233);
    const [, , word = 0] = atNight(40, 40, 40);

    expect(street).toBeGreaterThan(ground);
    expect(Math.abs(mainRoad - street)).toBeLessThan(45);
    expect(word).toBeGreaterThan(street);
  });

  it('is navy: more blue than green, more green than red', () => {
    const [red = 0, green = 0, blue = 0, alpha] = atNight(255, 255, 255);

    expect([red, green, blue]).toEqual([30, 35, 66]);
    expect(alpha).toBe(255);
  });

  it('keeps a little of the hue of a park and of a river', () => {
    const [parkRed = 0, parkGreen = 0] = atNight(200, 250, 204);
    const [riverRed = 0, , riverBlue = 0] = atNight(170, 211, 223);

    expect(parkGreen).toBeGreaterThan(parkRed + 10);
    expect(riverBlue).toBeGreaterThan(riverRed + 25);
  });
});
