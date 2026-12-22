/**
 * What a scene can set: every row reads back its own command, "as it is now" and a rollback send
 * what they should and no more, and an off is alone.
 */
import { describe, expect, it } from 'vitest';

import type { CommandStep } from './automation-actions.js';
import { commandSchemaFor, type CapabilityState } from './capabilities.js';
import {
  captureCommands,
  inSendingOrder,
  isAlreadySo,
  restoreCommandsFor,
  SCENE_SETTINGS,
  sceneSettingOf,
  type ParamsOf,
} from './scene-commands.js';

/**
 * An entity that declares no limits.
 *
 * @returns Nothing.
 */
const PLAIN: ParamsOf = () => undefined;

/**
 * A cover that only opens and closes.
 *
 * @returns Its limits.
 */
const NO_POSITION: ParamsOf = () => ({ hasPosition: false });

/**
 * Writes a command short.
 *
 * @param capability - The capability.
 * @param command - The command.
 * @param rest - Its other params.
 * @returns The step.
 */
const step = (
  capability: string,
  command: string,
  rest: Record<string, unknown> = {},
): CommandStep => ({ capability, params: { command, ...rest } });

/** A state in which every setting has something to say, but those a group shuts out. */
const FULL: CapabilityState = {
  on_off: { isOn: true },
  level: { level: 40 },
  color_hs: { hue: 28, saturation: 88, white: 30, isActive: true },
  color_temp: { mireds: 370, isActive: false },
  effect: { effect: 'Candle' },
  cover: { position: 30, tilt: 20, motion: 'stopped' },
  lock: { lockState: 'locked' },
  thermostat: {
    targetTemperature: 21,
    targetTemperatureLow: 19,
    targetTemperatureHigh: 24,
    mode: 'heat',
    action: 'heating',
    preset: 'eco',
    fanMode: 'low',
    swingMode: 'on',
    swingHorizontalMode: 'off',
    targetHumidity: 45,
  },
  media_player: {
    playback: 'playing',
    volume: 30,
    isMuted: false,
    source: 'Radio',
    soundMode: 'Night',
    isShuffled: true,
    repeat: 'all',
  },
  fan: { percentage: 50, preset: 'Breeze', isOscillating: true, direction: 'forward' },
};

describe('the settings', () => {
  it('each read back a command its capability takes, and is found by', () => {
    for (const setting of SCENE_SETTINGS) {
      const state =
        setting.key === 'ct'
          ? { ...FULL, color_hs: { hue: 1, saturation: 1 }, color_temp: { mireds: 370 } }
          : FULL;
      const params = setting.read(state, setting.key === 'cover' ? NO_POSITION : PLAIN);

      expect(params, setting.key).not.toBeNull();
      expect(commandSchemaFor(setting.capability)?.safeParse(params).success, setting.key).toBe(
        true,
      );
      expect(sceneSettingOf({ capability: setting.capability, params: params ?? {} })?.key).toBe(
        setting.key,
      );
    }
  });

  it('are not found by a command whose end depends on the start', () => {
    expect(sceneSettingOf(step('on_off', 'toggle'))).toBeUndefined();
    expect(sceneSettingOf(step('media_player', 'next'))).toBeUndefined();
    expect(sceneSettingOf(step('cover', 'stop'))).toBeUndefined();
    expect(sceneSettingOf(step('select', 'select_option', { option: 'a' }))).toBeUndefined();
  });
});

describe('captureCommands', () => {
  it('takes a lamp in its colour, its white or its effect, whichever it shows', () => {
    const lamp = { on_off: { isOn: true }, level: { level: 40 } };

    expect(
      captureCommands(
        { ...lamp, color_hs: { hue: 28, saturation: 88 }, color_temp: { mireds: 370 } },
        PLAIN,
      ),
    ).toEqual([
      step('on_off', 'turn_on'),
      step('level', 'set_level', { level: 40 }),
      step('color_temp', 'set_color_temp', { mireds: 370 }),
    ]);
    expect(
      captureCommands({ ...lamp, color_hs: { hue: 28, saturation: 88 } }, PLAIN).at(-1),
    ).toEqual(step('color_hs', 'set_color', { hue: 28, saturation: 88 }));
    expect(
      captureCommands(
        { ...lamp, color_hs: { hue: 28, saturation: 88 }, effect: { effect: 'Candle' } },
        PLAIN,
      ).at(-1),
    ).toEqual(step('effect', 'set_effect', { effect: 'Candle' }));
  });

  it('takes only the off of something off', () => {
    expect(captureCommands({ on_off: { isOn: false }, level: { level: 40 } }, PLAIN)).toEqual([
      step('on_off', 'turn_off'),
    ]);
    expect(
      captureCommands(
        { thermostat: { mode: 'off', targetTemperature: 20, action: 'off', preset: 'eco' } },
        PLAIN,
      ),
    ).toEqual([step('thermostat', 'set_mode', { mode: 'off' })]);
  });

  it('takes a range or a target, a position or open and close, never both', () => {
    const keys = captureCommands(FULL, PLAIN).map((each) => sceneSettingOf(each)?.key);

    expect(keys).toContain('range');
    expect(keys).not.toContain('target');
    expect(keys).toContain('fpreset');
    expect(keys).not.toContain('fspeed');
    expect(captureCommands({ cover: { position: 0, motion: 'stopped' } }, NO_POSITION)).toEqual([
      step('cover', 'close'),
    ]);
  });

  it('takes the less usual settings only when asked', () => {
    const player: CapabilityState = {
      media_player: { playback: 'idle', volume: 30, isMuted: false, repeat: 'all' },
    };

    expect(captureCommands(player, PLAIN)).toEqual([
      step('media_player', 'set_volume', { volume: 30 }),
      step('media_player', 'set_mute', { isMuted: false }),
    ]);
    expect(captureCommands(player, PLAIN, new Set(['repeat'])).at(-1)).toEqual(
      step('media_player', 'set_repeat', { repeat: 'all' }),
    );
  });
});

describe('restoreCommandsFor', () => {
  it('puts back the volume alone when the volume alone was changed', () => {
    expect(
      restoreCommandsFor(FULL, [step('media_player', 'set_volume', { volume: 80 })], PLAIN),
    ).toEqual([step('media_player', 'set_volume', { volume: 30 })]);
    expect(restoreCommandsFor(FULL, [step('media_player', 'volume_up')], PLAIN)).toEqual([
      step('media_player', 'set_volume', { volume: 30 }),
    ]);
  });

  it('gives a white lamp its white back, not the colour it once had', () => {
    const before: CapabilityState = {
      on_off: { isOn: true },
      color_hs: { hue: 200, saturation: 90, isActive: false },
      color_temp: { mireds: 370, isActive: true },
    };

    expect(
      restoreCommandsFor(
        before,
        [step('color_hs', 'set_color', { hue: 0, saturation: 90 })],
        PLAIN,
      ),
    ).toEqual([step('color_temp', 'set_color_temp', { mireds: 370 })]);
  });

  it('only switches off a lamp that was off, whatever it was sent', () => {
    const before = { on_off: { isOn: false }, level: { level: 70 } };

    expect(restoreCommandsFor(before, [step('level', 'set_level', { level: 10 })], PLAIN)).toEqual([
      step('on_off', 'turn_off'),
    ]);
  });

  it('stops an effect given to a lamp that ran none', () => {
    const before: CapabilityState = {
      on_off: { isOn: true },
      color_hs: { hue: 28, saturation: 88 },
      effect: { effect: null },
    };

    expect(
      restoreCommandsFor(before, [step('effect', 'set_effect', { effect: 'Candle' })], PLAIN),
    ).toEqual([
      step('effect', 'set_effect', { effect: null }),
      step('color_hs', 'set_color', { hue: 28, saturation: 88 }),
    ]);
  });

  it('ends a preset given to a thermostat that ran none, beside its target', () => {
    const before: CapabilityState = {
      thermostat: { mode: 'heat', action: 'idle', targetTemperature: 20, preset: null },
    };
    const away = step('thermostat', 'set_preset', { preset: 'away' });
    const none = step('thermostat', 'set_preset', { preset: null });

    expect(restoreCommandsFor(before, [away], PLAIN)).toEqual([none]);
    expect(
      restoreCommandsFor(
        before,
        [step('thermostat', 'set_target', { temperature: 16 }), away],
        PLAIN,
      ),
    ).toEqual([step('thermostat', 'set_target', { temperature: 20 }), none]);
  });

  it('gives back the target that was moved, also to a thermostat that reports a range', () => {
    const target = step('thermostat', 'set_target', { temperature: 25 });
    const range = step('thermostat', 'set_target_range', { low: 10, high: 12 });

    expect(restoreCommandsFor(FULL, [target], PLAIN)).toEqual([
      step('thermostat', 'set_target', { temperature: 21 }),
    ]);
    expect(restoreCommandsFor(FULL, [range], PLAIN)).toEqual([
      step('thermostat', 'set_target_range', { low: 19, high: 24 }),
    ]);
  });

  it('stops a player that had nothing on, or pauses one that cannot stop', () => {
    const before: CapabilityState = {
      media_player: { playback: 'idle', volume: 30, isMuted: false },
    };
    const play = step('media_player', 'play');

    expect(restoreCommandsFor(before, [play], PLAIN)).toEqual([step('media_player', 'stop')]);
    expect(restoreCommandsFor(before, [play], () => ({ canStop: false }))).toEqual([
      step('media_player', 'pause'),
    ]);
  });

  it('has nothing to put back for what it cannot read', () => {
    expect(restoreCommandsFor({}, [step('on_off', 'turn_on')], PLAIN)).toEqual([]);
    expect(restoreCommandsFor(FULL, [step('button', 'press')], PLAIN)).toEqual([]);
  });
});

describe('inSendingOrder', () => {
  it('switches on before it dims, and sends nothing after an off', () => {
    const level = step('level', 'set_level', { level: 40 });

    expect(inSendingOrder([level, step('on_off', 'turn_on')])).toEqual([
      step('on_off', 'turn_on'),
      level,
    ]);
    expect(inSendingOrder([level, step('on_off', 'turn_off')])).toEqual([
      step('on_off', 'turn_off'),
    ]);
  });
});

describe('isAlreadySo', () => {
  it('forgives what a device rounds, and no more', () => {
    expect(isAlreadySo(FULL, step('level', 'set_level', { level: 41 }), PLAIN)).toBe(true);
    expect(isAlreadySo(FULL, step('level', 'set_level', { level: 43 }), PLAIN)).toBe(false);
    expect(
      isAlreadySo(FULL, step('thermostat', 'set_target_range', { low: 19.5, high: 24 }), PLAIN),
    ).toBe(false);
  });

  it('goes round the colour wheel, and knows no effect and no preset', () => {
    const red = step('color_hs', 'set_color', { hue: 0, saturation: 100 });

    expect(isAlreadySo({ color_hs: { hue: 359.5, saturation: 100 } }, red, PLAIN)).toBe(true);
    expect(isAlreadySo({ color_hs: { hue: 180, saturation: 100 } }, red, PLAIN)).toBe(false);
    expect(
      isAlreadySo(
        { thermostat: { mode: 'heat', action: 'idle', targetTemperature: 20, preset: null } },
        step('thermostat', 'set_preset', { preset: null }),
        PLAIN,
      ),
    ).toBe(true);
    expect(isAlreadySo(FULL, step('thermostat', 'set_preset', { preset: null }), PLAIN)).toBe(
      false,
    );
  });

  it('is not so for a colour while the lamp shows its white, nor for an effect it runs', () => {
    const white: CapabilityState = {
      color_hs: { hue: 28, saturation: 88, isActive: false },
      color_temp: { mireds: 370, isActive: true },
      effect: { effect: null },
    };

    expect(
      isAlreadySo(white, step('color_hs', 'set_color', { hue: 28, saturation: 88 }), PLAIN),
    ).toBe(false);
    expect(isAlreadySo(white, step('effect', 'set_effect', { effect: null }), PLAIN)).toBe(true);
    expect(isAlreadySo(FULL, step('effect', 'set_effect', { effect: null }), PLAIN)).toBe(false);
  });
});
