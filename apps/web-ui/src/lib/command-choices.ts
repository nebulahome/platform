/**
 * The platform's commands as a person reads them, and any other word an entity uses.
 */

import { defineMessage, text, type Message } from '@/i18n/messages';

/** The platform's commands as a person reads them; another reads as its name, humanised. */
const COMMAND_LABELS: Readonly<Record<string, Message>> = {
  clean_rooms: defineMessage('commands.names.cleanRooms', 'Clean rooms'),
  close: defineMessage('commands.names.close', 'Close'),
  dock: defineMessage('commands.names.dock', 'Dock'),
  install: defineMessage('commands.names.install', 'Install'),
  locate: defineMessage('commands.names.locate', 'Locate'),
  lock: defineMessage('commands.names.lock', 'Lock'),
  next: defineMessage('commands.names.next', 'Next'),
  open: defineMessage('commands.names.open', 'Open'),
  pause: defineMessage('commands.names.pause', 'Pause'),
  play: defineMessage('commands.names.play', 'Play'),
  press: defineMessage('commands.names.press', 'Press'),
  previous: defineMessage('commands.names.previous', 'Previous'),
  record: defineMessage('commands.names.record', 'Record'),
  resume: defineMessage('commands.names.resume', 'Resume'),
  seek: defineMessage('commands.names.seek', 'Seek'),
  select_option: defineMessage('commands.names.selectOption', 'Select option'),
  set_color: defineMessage('commands.names.setColor', 'Set color'),
  set_color_temp: defineMessage('commands.names.setColorTemp', 'Set color temp'),
  set_level: defineMessage('commands.names.setLevel', 'Set level'),
  set_mode: defineMessage('commands.names.setMode', 'Set mode'),
  set_mute: defineMessage('commands.names.setMute', 'Set mute'),
  set_position: defineMessage('commands.names.setPosition', 'Set position'),
  set_source: defineMessage('commands.names.setSource', 'Set source'),
  set_target: defineMessage('commands.names.setTarget', 'Set target'),
  set_tilt: defineMessage('commands.names.setTilt', 'Set tilt'),
  set_value: defineMessage('commands.names.setValue', 'Set value'),
  set_volume: defineMessage('commands.names.setVolume', 'Set volume'),
  snapshot: defineMessage('commands.names.snapshot', 'Snapshot'),
  start: defineMessage('commands.names.start', 'Start'),
  stop: defineMessage('commands.names.stop', 'Stop'),
  toggle: defineMessage('commands.names.toggle', 'Toggle'),
  turn_off: defineMessage('commands.names.turnOff', 'Turn off'),
  turn_on: defineMessage('commands.names.turnOn', 'Turn on'),
  unlock: defineMessage('commands.names.unlock', 'Unlock'),
};

/**
 * A word with its first letter raised and its underscores spaced.
 *
 * @param word - As the format names it.
 * @returns How it reads.
 */
export function humanise(word: string): string {
  const spaced = word.replaceAll('_', ' ');

  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * A command as a person reads it: "Turn on".
 *
 * @param command - Its name: `turn_on`.
 * @returns How it reads.
 */
export function commandLabel(command: string): string {
  const known = COMMAND_LABELS[command];

  return known === undefined ? humanise(command) : text(known);
}
