/**
 * The street map at night: a tile's light colours laid out in the page's navy.
 *
 * The ground becomes as dark as the card, the streets a shade lighter, the words lighter still, and
 * a little of each place's own hue stays: a park, a river. It is worked out once, as a tile
 * arrives, on its pixels. As a filter over the whole map it looked the same and was worked out
 * again at every frame the map moved.
 */

/**
 * The night's tone, by how dark a spot of the street map is (0 the white of a street, 1 the black
 * of a word, in twentieths): the blue of the page's navy at that spot. The white of the streets
 * turns lighter than the ground round them, which is what makes them read as streets.
 */
const NIGHT_BLUE = [
  0.26, 0.09, 0.1, 0.135, 0.165, 0.19, 0.21, 0.235, 0.26, 0.29, 0.32, 0.35, 0.38, 0.41, 0.44, 0.47,
  0.5, 0.52, 0.54, 0.56, 0.58,
];

/** How much of the street map's own hue the night keeps. */
const HUE_SHARE = 0.2;

/** Red and green as a share of the tone's blue: the navy's in the dark, warmer at the words. */
const RED_SHARE = [0.46, 0.7] as const;
const GREEN_SHARE = [0.53, 0.74] as const;

/**
 * A channel's tone at every darkness, as bytes hold it.
 *
 * @param share - The channel's share of the blue, in the dark and at the words.
 * @returns 256 values, from 0 to 255.
 */
function toneOf(share: readonly [number, number]): Float32Array {
  const last = NIGHT_BLUE.length - 1;
  const steps = NIGHT_BLUE.map(
    (blue, index) => blue * (share[0] + ((share[1] - share[0]) * index) / last),
  );

  return Float32Array.from({ length: 256 }, (...[, darkness]) => {
    const at = (darkness / 255) * last;
    const index = Math.min(last - 1, Math.floor(at));
    const from = steps[index] ?? 0;

    return (from + ((steps[index + 1] ?? from) - from) * (at - index)) * 255;
  });
}

const RED = toneOf(RED_SHARE);
const GREEN = toneOf(GREEN_SHARE);
const BLUE = toneOf([1, 1]);

/**
 * Turns a tile's pixels to night, in place.
 *
 * @param pixels - Red, green, blue and alpha, a byte each: a canvas's own.
 */
export function paintNight(pixels: Uint8ClampedArray): void {
  for (let index = 0; index < pixels.length; index += 4) {
    const red = pixels[index] ?? 0;
    const green = pixels[index + 1] ?? 0;
    const blue = pixels[index + 2] ?? 0;
    // One less a lightness that counts the yellow and orange of the main roads as white as the side
    // streets, so all the roads come out alike.
    const darkness = Math.min(255, Math.max(0, Math.round(255 - red - 0.2 * green + 0.2 * blue)));
    // What the spot has over its own grey: its hue.
    const grey = 0.2126 * red + 0.7152 * green + 0.0722 * blue;

    pixels[index] = (RED[darkness] ?? 0) + HUE_SHARE * (red - grey);
    pixels[index + 1] = (GREEN[darkness] ?? 0) + HUE_SHARE * (green - grey);
    pixels[index + 2] = (BLUE[darkness] ?? 0) + HUE_SHARE * (blue - grey);
  }
}
