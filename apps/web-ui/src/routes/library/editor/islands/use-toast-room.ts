/**
 * Keeps the messages off what an editor has at the bottom of the page and off its panel: they stand
 * `--toast-room` higher and `--toast-inset` further in while those are there.
 */
import { useEffect } from 'react';

/**
 * Asks for the room.
 *
 * @param room - How much at the bottom, as a length.
 * @param inset - How much at the right, as a length.
 */
export function useToastRoom(room: string, inset: string): void {
  useEffect(() => {
    const { style } = document.documentElement;

    style.setProperty('--toast-room', room);
    style.setProperty('--toast-inset', inset);

    return () => {
      style.removeProperty('--toast-room');
      style.removeProperty('--toast-inset');
    };
  }, [room, inset]);
}
