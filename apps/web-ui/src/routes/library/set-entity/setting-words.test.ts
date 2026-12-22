import { describe, expect, it } from 'vitest';

import type { CommandStep, EntityView } from '@nebulahome/contracts';

import {
  choicesOf,
  newStep,
  settingLabel,
  settingsOf,
} from '@/routes/library/set-entity/setting-choices';
import { mergeSteps } from '@/routes/library/set-entity/setting-value';
import { settingTint, settingWords } from '@/routes/library/set-entity/setting-words';
import { SCENE_ENTITIES } from '@/testing/scene-samples';

/**
 * An entity of the sample house.
 *
 * @param entityId - Its address.
 * @returns The entity.
 * @throws {Error} When there is none.
 */
function entity(entityId: string): EntityView {
  const found = SCENE_ENTITIES.find((each) => each.entityId === entityId);

  if (found === undefined) {
    throw new Error(entityId);
  }

  return found;
}

/**
 * A command.
 *
 * @param capability - What it goes to.
 * @param params - What it says.
 * @returns The command.
 */
const step = (capability: string, params: CommandStep['params']): CommandStep => ({
  capability,
  params,
});

const ON = step('on_off', { command: 'turn_on' });
const OFF = step('on_off', { command: 'turn_off' });

describe('settingWords', () => {
  it.each([
    [
      'light.floor_lamp',
      [
        ON,
        step('level', { command: 'set_level', level: 40 }),
        step('color_hs', { command: 'set_color', hue: 45, saturation: 88 }),
      ],
      'On · 40% · Amber',
    ],
    [
      'light.floor_lamp',
      [step('color_temp', { command: 'set_color_temp', mireds: 370 })],
      '2700 K',
    ],
    ['light.floor_lamp', [OFF], 'Off'],
    ['cover.living_blinds', [step('cover', { command: 'set_position', position: 0 })], 'Closed'],
    ['cover.living_blinds', [step('cover', { command: 'set_position', position: 30 })], '30% open'],
    ['cover.awning', [step('cover', { command: 'open' })], 'Open'],
    ['lock.front_door', [step('lock', { command: 'lock' })], 'Locked'],
    [
      'climate.hall',
      [
        step('thermostat', { command: 'set_mode', mode: 'heat' }),
        step('thermostat', { command: 'set_target', temperature: 21 }),
      ],
      'Heat to 21.0 °C',
    ],
    ['climate.hall', [step('thermostat', { command: 'set_mode', mode: 'off' })], 'Off'],
    [
      'media_player.tv',
      [
        ON,
        step('media_player', { command: 'set_volume', volume: 25 }),
        step('media_player', { command: 'set_mute', isMuted: false }),
        step('media_player', { command: 'set_source', source: 'HDMI 1' }),
      ],
      'On · Volume 25% · HDMI 1',
    ],
  ])('says how %s will be', (entityId, steps, words) => {
    expect(settingWords(steps, entity(entityId))).toBe(words);
  });

  it('says a value the entity no longer offers as it is', () => {
    expect(
      settingWords(
        [step('media_player', { command: 'set_source', source: 'hdmi_9' })],
        entity('media_player.tv'),
      ),
    ).toBe('Hdmi 9');
  });
});

describe('settingTint', () => {
  it('is the lamp’s own colour, the mode’s, the kind’s, and grey when off', () => {
    expect(
      settingTint(
        [ON, step('color_hs', { command: 'set_color', hue: 0, saturation: 100 })],
        'light',
      ),
      // Darker in the light theme, where words are written in it.
    ).toMatch(/^light-dark\(color-mix\(.*black\), (hsl\(.*\))\)$/u);
    expect(
      settingTint([step('thermostat', { command: 'set_mode', mode: 'cool' })], 'climate'),
    ).toBe('var(--color-cyan)');
    expect(settingTint([ON], 'light')).toBe('var(--color-lamp)');
    expect(settingTint([OFF], 'light')).toBe('var(--color-foreground-subtle)');
  });
});

describe('settingsOf', () => {
  it('offers what an entity takes, Open and Closed only where there is no position', () => {
    expect(settingsOf(entity('light.hall'))).toEqual(['power', 'level']);
    expect(settingsOf(entity('cover.living_blinds'))).toEqual(['position', 'tilt']);
    expect(settingsOf(entity('cover.awning'))).toEqual(['cover']);
    expect(settingsOf(undefined)).toEqual([]);
  });

  it('never offers a toggle, a door opened or a cover stopped half way', () => {
    const commands = ['power', 'lock', 'cover'].flatMap(
      (key) =>
        choicesOf(key as 'power', entity('lock.front_door'))?.map(
          ({ params }) => params['command'],
        ) ?? [],
    );

    expect(commands).toEqual(['turn_on', 'turn_off', 'lock', 'unlock', 'open', 'close']);
  });
});

describe('newStep', () => {
  it('starts from the entity as it is now', () => {
    const strip = entity('light.tv_strip');

    expect(newStep('level', strip, { level: { level: 30 } }).params['level']).toBe(30);
  });

  it('starts inside the limits when the entity does not say', () => {
    expect(newStep('ct', entity('light.kitchen_spots')).params['mireds']).toBe(370);
    expect(newStep('preset', entity('climate.hall')).params['preset']).toBe('home');
  });
});

describe('mergeSteps', () => {
  const dim = step('level', { command: 'set_level', level: 30 });
  const bright = step('level', { command: 'set_level', level: 40 });

  it('is one command when all say the same, each once when they differ', () => {
    expect(mergeSteps([[ON, dim], [dim]], 'level')).toEqual({ steps: [dim], count: 2, total: 2 });
    expect(mergeSteps([[dim], [bright], [dim]], 'level').steps).toEqual([dim, bright]);
  });

  it('counts how many set it', () => {
    expect(mergeSteps([[ON, dim], [ON]], 'level')).toMatchObject({ count: 1, total: 2 });
  });
});

describe('settingLabel', () => {
  it('calls a cover’s Open or Closed its position', () => {
    expect(settingLabel('cover', entity('cover.awning'))).toBe('Position');
  });
});
