/**
 * A light's colour written as text, and read back from whatever was typed or pasted.
 *
 * One reader for every colour field, so a code copied from a design tool, a stylesheet or another
 * app works wherever it is pasted: `#ff8800`, `ff8800`, `#f80`, with alpha or without;
 * `rgb(255, 136, 0)`, `rgba(255 136 0 / 50%)`, percentages; `hsl(32, 100%, 50%)`; and three bare
 * numbers, `255, 136, 0` or `255 136 0`. Whatever the form, a colour is read as a hue and a
 * saturation: brightness and alpha are left out, as a light's brightness is its own setting.
 */
import { hexToHs, hsToHex, hsToRgb, rgbToHs } from '@/library/entity-control';

/** A light's colour. */
export type HueSaturation = { readonly hue: number; readonly saturation: number };

/** How a colour is written. */
export type ColourFormat = 'hex' | 'rgb';

/** A number, with a unit or not. */
const NUMBER = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:%|deg)?`;

/** Three or four numbers, apart by commas, spaces or a slash. */
const LIST = new RegExp(
  String.raw`^(${NUMBER})\s*[,\s]\s*(${NUMBER})\s*[,\s]\s*(${NUMBER})(?:\s*[,/\s]\s*${NUMBER})?$`,
  'iu',
);

/**
 * One RGB channel as written: 0 to 255, or a percentage.
 *
 * @param part - The number.
 * @returns The channel, or null out of range.
 */
function channel(part: string): number | null {
  const value = Number.parseFloat(part);
  const scaled = part.endsWith('%') ? (value / 100) * 255 : value;

  return part.endsWith('deg') || scaled < 0 || scaled > 255 ? null : scaled;
}

/**
 * Red, green and blue from a hue, a saturation and a lightness, as CSS reads `hsl()`.
 *
 * @param h - Hue, in degrees.
 * @param s - Saturation, 0 to 1.
 * @param l - Lightness, 0 to 1.
 * @returns The channels, 0 to 255.
 */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);

  /**
   * One channel.
   *
   * @param n - Which: 0 red, 8 green, 4 blue.
   * @returns The channel.
   */
  const at = (n: number): number => {
    const k = (n + h / 30) % 12;

    return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };

  return [at(0), at(8), at(4)];
}

/**
 * Reads a colour from what was typed or pasted.
 *
 * @param typed - The text.
 * @returns Its hue and saturation, or null when it is no colour.
 */
export function readColour(typed: string): HueSaturation | null {
  const text = typed.trim().replace(/;$/u, '').trim();
  const hex = /^#?((?:[0-9a-f]{3}){1,2}|[0-9a-f]{4}|[0-9a-f]{8})$/iu.exec(text)?.[1];

  if (hex !== undefined) {
    // Alpha, the fourth digit or the last pair, is left out.
    const rgb = hex.length === 4 ? hex.slice(0, 3) : hex.length === 8 ? hex.slice(0, 6) : hex;

    return hexToHs(`#${rgb}`);
  }

  const call = /^(rgba?|hsla?)\s*\(\s*(.*?)\s*\)$/iu.exec(text);
  const kind = call?.[1]?.toLowerCase().startsWith('hsl') === true ? 'hsl' : 'rgb';
  const parts = LIST.exec(call?.[2] ?? text);

  if (parts === null) {
    return null;
  }

  const [, first = '', second = '', third = ''] = parts;

  if (kind === 'hsl') {
    const hue = Number.parseFloat(first);
    const saturation = Number.parseFloat(second);
    const lightness = Number.parseFloat(third);

    if (
      first.endsWith('%') ||
      saturation < 0 ||
      saturation > 100 ||
      lightness < 0 ||
      lightness > 100
    ) {
      return null;
    }

    const [r, g, b] = hslToRgb(((hue % 360) + 360) % 360, saturation / 100, lightness / 100);

    return rgbToHs(r, g, b);
  }

  const [r, g, b] = [first, second, third].map(channel);

  return r == null || g == null || b == null ? null : rgbToHs(r, g, b);
}

/**
 * Writes a colour as a field shows it: `#FF8800`, or `255, 136, 0`.
 *
 * @param color - The colour.
 * @param format - How.
 * @returns The text.
 */
export function writeColour(color: HueSaturation, format: ColourFormat): string {
  return format === 'hex'
    ? hsToHex(color.hue, color.saturation).toUpperCase()
    : hsToRgb(color.hue, color.saturation).join(', ');
}
