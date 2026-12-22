/**
 * The controls everyone looks for on a thing, for the head of an alias's card: a lamp's power, a
 * thermostat's up and down, a cover's open, stop and close. They are the alias's own commands, so
 * its actions answer them as they would from a dashboard.
 */
import type { AliasPartDef, AliasParts, JsonValue } from '@nebulahome/contracts';
import type { UiIconId } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { canSet, commandFor, type AliasCommand } from '@/library/alias-command';

/** One control. */
export type HeadAction = {
  readonly id: string;
  readonly label: string;
  readonly icon: UiIconId;
  readonly send: AliasCommand;

  /** Whether what it is about is on: it is lit. */
  readonly isOn?: boolean;
};

/** How much one press moves a temperature. */
const DEGREES = 0.5;

/**
 * The controls of an alias.
 *
 * @param defs - Its parts.
 * @param parts - The ones it has, as saved.
 * @param valueOf - What each is now.
 * @returns The controls, from the left.
 */
export function headActions(
  defs: readonly AliasPartDef[],
  parts: AliasParts,
  valueOf: (def: AliasPartDef) => unknown,
): readonly HeadAction[] {
  /**
   * A part that can be set now.
   *
   * @param key - Which.
   * @returns It with its settings and its value, or null.
   */
  const settable = (key: string) => {
    const def = defs.find((each) => each.key === key);
    const config = parts[key];

    return def !== undefined && config !== undefined && canSet(def, config)
      ? { def, config, now: valueOf(def) }
      : null;
  };
  /**
   * A control that brings a part to a value.
   *
   * @param id - What it is known by.
   * @param label - Its words.
   * @param icon - Its glyph.
   * @param def - The part.
   * @param value - The value.
   * @param isOn - Whether it is lit.
   * @returns The control; none when no command does it.
   */
  const to = (
    id: string,
    label: string,
    icon: UiIconId,
    def: AliasPartDef,
    value: JsonValue,
    isOn?: boolean,
  ): HeadAction[] => {
    const send = commandFor(def, value);

    return send === null
      ? []
      : [{ id, label, icon, send, ...(isOn === undefined ? {} : { isOn }) }];
  };
  const position = settable('position');
  const target = settable('target_temperature');
  const lock = settable('lock_state');
  const press = settable('press');
  const playback = settable('playback');
  const activity = settable('activity');
  const on = settable('on');
  const value = settable('value');

  if (position !== null) {
    return [
      ...to('open', translate('aliasEditor.head.open', 'Open'), 'chevron-up', position.def, 100),
      {
        id: 'stop',
        label: translate('aliasEditor.head.stop', 'Stop'),
        icon: 'square',
        send: { capability: position.def.capability, command: { command: 'stop' } },
      },
      ...to('close', translate('aliasEditor.head.close', 'Close'), 'chevron-down', position.def, 0),
    ];
  }

  const stepped =
    target !== null
      ? { ...target, by: target.config.step ?? DEGREES }
      : value?.def.capability === 'number'
        ? { ...value, by: value.config.step ?? 1 }
        : null;

  if (stepped !== null && typeof stepped.now === 'number') {
    const { def, config, now, by } = stepped;
    const low = config.min ?? def.bounds?.min ?? -Infinity;
    const high = config.max ?? def.bounds?.max ?? Infinity;
    /**
     * The value a press away.
     *
     * @param change - How far.
     * @returns It, inside the range, without the noise of adding decimals.
     */
    const near = (change: number): number =>
      Math.min(high, Math.max(low, Math.round((now + change) * 1000) / 1000));

    return [
      ...to('lower', translate('aliasEditor.head.lower', 'Lower'), 'minus', def, near(-by)),
      ...to('raise', translate('aliasEditor.head.raise', 'Raise'), 'plus', def, near(by)),
    ];
  }

  if (lock !== null) {
    const isLocked = lock.now === 'locked';

    return to(
      'lock',
      isLocked
        ? translate('aliasEditor.head.unlock', 'Unlock')
        : translate('aliasEditor.head.lock', 'Lock'),
      isLocked ? 'lock-open' : 'lock',
      lock.def,
      isLocked ? 'unlocked' : 'locked',
    );
  }

  if (press !== null) {
    return to(
      'press',
      translate('aliasEditor.head.press', 'Press'),
      'mouse-pointer-click',
      press.def,
      null,
      true,
    );
  }

  if (playback !== null) {
    const isPlaying = playback.now === 'playing';

    return to(
      'play',
      isPlaying
        ? translate('aliasEditor.head.pause', 'Pause')
        : translate('aliasEditor.head.play', 'Play'),
      isPlaying ? 'pause' : 'play',
      playback.def,
      isPlaying ? 'paused' : 'playing',
      isPlaying,
    );
  }

  if (activity !== null) {
    return [
      ...to(
        'start',
        translate('aliasEditor.head.start', 'Start'),
        'play',
        activity.def,
        activity.def.capability === 'vacuum' ? 'cleaning' : 'mowing',
      ),
      ...to(
        'dock',
        translate('aliasEditor.head.dock', 'Send home'),
        'house',
        activity.def,
        'docked',
      ),
    ];
  }

  return on === null || on.def.capability === 'sensor_binary'
    ? []
    : to(
        'power',
        on.now === true
          ? translate('aliasEditor.head.turnOff', 'Turn off')
          : translate('aliasEditor.head.turnOn', 'Turn on'),
        'power',
        on.def,
        on.now !== true,
        on.now === true,
      );
}
