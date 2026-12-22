/**
 * Keeps the messages above what an editor has along the bottom of the page: they stand
 * `--toast-room` higher while it is there.
 */
import { useEffect } from 'react';

/**
 * Asks for the room.
 *
 * @param room - How much, in pixels; 0 for none.
 */
export function useToastRoom(room: number): void {
  useEffect(() => {
    const { style } = document.documentElement;

    if (room === 0) {
      return undefined;
    }

    style.setProperty('--toast-room', `${String(room)}px`);

    return () => {
      style.removeProperty('--toast-room');
    };
  }, [room]);
}
