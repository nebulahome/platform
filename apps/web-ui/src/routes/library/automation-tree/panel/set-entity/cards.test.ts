import { describe, expect, it } from 'vitest';

import type { CapabilityState, EntityView } from '@nebulahome/contracts';

import { anEntity } from '@/testing/fixtures';

import {
  acceptsCards,
  cardLabel,
  cardNew,
  cardOf,
  cardsFor,
  cardSummary,
  cardValue,
  colourName,
  fitParams,
  readMinutesAndSeconds,
  type CardContext,
} from './cards';

/** A dimmable colour lamp with a white channel and a 2000-6500 K range. */
const lamp = anEntity({
  entityId: 'light.living_room',
  capabilities: [
    { capability: 'on_off', params: {} },
    { capability: 'level', params: {} },
    { capability: 'color_hs', params: { hasWhiteChannel: true } },
    { capability: 'color_temp', params: { minMireds: 154, maxMireds: 500 } },
  ],
});

/** A thermostat that heats and cools, with presets and a range. */
const thermostat = anEntity({
  entityId: 'climate.hall',
  capabilities: [
    {
      capability: 'thermostat',
      params: {
        supportedModes: ['off', 'cool', 'heat'],
        minTemperature: 16,
        maxTemperature: 28,
        hasTargetRange: true,
        presets: ['eco', 'comfort'],
      },
    },
  ],
});

/**
 * The context a card is read in.
 *
 * @param entity - The entity.
 * @param state - Its state now.
 * @returns The context.
 */
function contextOf(entity: EntityView | undefined, state?: CapabilityState): CardContext {
  return {
    entity,
    state,
    timeZone: 'Europe/Rome',
    now: Date.parse('2026-12-18T09:00:00Z'),
  };
}

describe('cardsFor', () => {
  it('offers the cards of what the entity declares, and the limits it has', () => {
    expect(cardsFor(lamp)).toEqual(['power', 'level', 'color', 'white', 'ct']);
  });

  it('leaves out a card whose device limit is missing', () => {
    expect(cardsFor(thermostat)).toEqual(['target', 'range', 'hvac', 'preset']);
  });

  it('offers nothing for an entity that takes no commands', () => {
    const sensor = anEntity({
      entityId: 'sensor.outdoor',
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
    });

    expect(cardsFor(sensor)).toEqual([]);
    expect(acceptsCards(sensor)).toBe(false);
    expect(cardsFor(anEntity({ isEnabled: false }))).toEqual([]);
  });

  it('offers a stored number on an alias', () => {
    const helper = anEntity({
      entityId: 'alias.guests',
      source: 'derived',
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
    });

    expect(cardsFor(helper)).toEqual(['helper']);
  });

  it('offers a text only when the house may write it', () => {
    const text = (canSet: boolean): EntityView =>
      anEntity({
        entityId: 'sensor.display',
        capabilities: [{ capability: 'sensor_text', params: { canSet } }],
      });

    expect(cardsFor(text(true))).toEqual(['text']);
    expect(cardsFor(text(false))).toEqual([]);
  });
});

describe('cardOf', () => {
  it('finds the card by capability and command', () => {
    expect(cardOf({ capability: 'cover', params: { command: 'open' } })).toBe('cover');
    expect(cardOf({ capability: 'lock', params: { command: 'open' } })).toBe('lock');
    expect(cardOf({ capability: 'cover', params: { command: 'set_tilt', tilt: 5 } })).toBe('tilt');
    expect(cardOf({ capability: 'fan', params: { command: 'set_preset', preset: 'x' } })).toBe(
      'fpreset',
    );
    expect(cardOf({ capability: 'custom', params: { command: 'anything' } })).toBe('custom');
  });

  it('finds none for a command no card sends', () => {
    expect(cardOf({ capability: 'on_off', params: { command: 'blink' } })).toBeUndefined();
  });
});

describe('cardNew', () => {
  it('fits the defaults to the entity', () => {
    expect(cardNew('ct', contextOf(lamp))).toEqual({
      capability: 'color_temp',
      params: { command: 'set_color_temp', mireds: 370 },
    });
    expect(cardNew('hvac', contextOf(thermostat)).params).toEqual({
      command: 'set_mode',
      mode: 'heat',
    });
    expect(cardNew('preset', contextOf(thermostat)).params['preset']).toBe('eco');
    expect(cardNew('target', contextOf(thermostat)).params['temperature']).toBe(21);
  });

  it('holds a white inside the lamp’s range', () => {
    const warm = anEntity({
      entityId: 'light.desk',
      capabilities: [{ capability: 'color_temp', params: { minMireds: 153, maxMireds: 300 } }],
    });

    expect(cardNew('ct', contextOf(warm)).params['mireds']).toBe(300);
  });

  it('starts a number half way, on its steps', () => {
    const number = anEntity({
      entityId: 'number.delay',
      capabilities: [{ capability: 'number', params: { min: 0, max: 15, step: 2 } }],
    });

    expect(cardNew('number', contextOf(number)).params['value']).toBe(8);
  });

  it('picks the first room of the map, and the second suction', () => {
    const robot = anEntity({
      entityId: 'vacuum.robot',
      capabilities: [
        { capability: 'vacuum', params: { canCleanRooms: true, fanSpeeds: ['quiet', 'standard'] } },
      ],
    });
    const state: CapabilityState = {
      vacuum: {
        activity: 'docked',
        rooms: [{ id: '16', name: 'Kitchen' }],
        isResumable: false,
      },
    };

    expect(cardNew('rooms', contextOf(robot, state)).params['rooms']).toEqual(['16']);
    expect(cardNew('suction', contextOf(robot, state)).params['fanSpeed']).toBe('standard');
  });

  it('starts a moment today, in the house’s time zone', () => {
    const clock = anEntity({
      entityId: 'time.boost_ends',
      capabilities: [{ capability: 'datetime', params: { canSet: true } }],
    });

    expect(cardNew('datetime', contextOf(clock)).params['value']).toBe('2026-12-18T07:00:00+01:00');
    expect(cardNew('date', contextOf(clock)).params['value']).toBe('2026-12-18');
  });
});

describe('fitParams', () => {
  it('keeps only what the command takes', () => {
    expect(
      fitParams({ capability: 'media_player', params: { command: 'volume_up', volume: 40 } }),
    ).toEqual({ capability: 'media_player', params: { command: 'volume_up' } });
    expect(
      fitParams({ capability: 'lock', params: { command: 'unlock', code: '1234', extra: 1 } }),
    ).toEqual({ capability: 'lock', params: { command: 'unlock', code: '1234' } });
  });

  it('starts a volume set from a step at 30', () => {
    expect(fitParams({ capability: 'media_player', params: { command: 'set_volume' } })).toEqual({
      capability: 'media_player',
      params: { command: 'set_volume', volume: 30 },
    });
  });

  it('keeps a package command’s arguments', () => {
    expect(
      fitParams({ capability: 'custom', params: { command: 'go', args: { a: 1 }, b: 2 } }),
    ).toEqual({ capability: 'custom', params: { command: 'go', args: { a: 1 } } });
  });
});

describe('the words of a card', () => {
  const context = contextOf(lamp);

  it('says a light’s level as its brightness, and anything else’s as a level', () => {
    const step = { capability: 'level', params: { command: 'set_level', level: 70 } };

    expect(cardSummary(step, context)).toBe('brightness 70%');
    expect(cardValue('level', step.params, context)).toBe('70%');
    expect(cardSummary(step, contextOf(anEntity({ entityId: 'alias.lamp' })))).toBe('level 70%');
    expect(cardLabel('level', lamp)).toBe('Brightness');
    expect(cardLabel('level', anEntity({ entityId: 'alias.lamp' }))).toBe('Level');
  });

  it('says what a command does', () => {
    expect(cardSummary({ capability: 'on_off', params: { command: 'turn_on' } }, context)).toBe(
      'turn on',
    );
    expect(cardValue('power', { command: 'turn_on' }, context)).toBe('Turn on');
    expect(cardValue('lock', { command: 'open' }, context)).toBe('Open the door');
    expect(cardValue('vacuum', { command: 'clean_spot' }, context)).toBe('Spot clean');
  });

  it('says a white in kelvin, a mode by its name, a colour by its name', () => {
    expect(cardValue('ct', { command: 'set_color_temp', mireds: 370 }, context)).toBe('2700 K');
    expect(
      cardSummary(
        { capability: 'thermostat', params: { command: 'set_mode', mode: 'heat' } },
        context,
      ),
    ).toBe('mode heat');
    expect(cardValue('hvac', { command: 'set_mode', mode: 'heat' }, context)).toBe('Heat');
    expect(
      cardSummary(
        { capability: 'color_hs', params: { command: 'set_color', hue: 28, saturation: 88 } },
        context,
      ),
    ).toBe('orange');
  });

  it('says a range, a volume step and a seek', () => {
    expect(cardValue('range', { command: 'set_target_range', low: 19, high: 24 }, context)).toBe(
      '19.0–24.0 °C',
    );
    expect(
      cardSummary({ capability: 'media_player', params: { command: 'volume_down' } }, context),
    ).toBe('volume down');
    expect(cardValue('seek', { command: 'seek', positionSeconds: 90 }, context)).toBe('1:30');
  });

  it('names the rooms of the map', () => {
    const state: CapabilityState = {
      vacuum: {
        activity: 'docked',
        rooms: [
          { id: '1', name: 'Kitchen' },
          { id: '2', name: 'Living room' },
        ],
        isResumable: false,
      },
    };

    expect(
      cardSummary(
        { capability: 'vacuum', params: { command: 'clean_rooms', rooms: ['1', '2'] } },
        contextOf(lamp, state),
      ),
    ).toBe('clean Kitchen, Living room');
  });

  it('says a moment on the house’s clock', () => {
    expect(
      cardValue('datetime', { command: 'set_value', value: '2026-12-18T10:30:00+01:00' }, context),
    ).toBe('2026-12-18 10:30');
  });
});

describe('colourName', () => {
  it('names hues, pale ones and white', () => {
    expect(colourName(0, 100)).toBe('Red');
    expect(colourName(230, 100)).toBe('Blue');
    expect(colourName(355, 100)).toBe('Red');
    expect(colourName(230, 30)).toBe('Pale blue');
    expect(colourName(230, 5)).toBe('White');
  });
});

describe('readMinutesAndSeconds', () => {
  it('reads m:ss and plain seconds', () => {
    expect(readMinutesAndSeconds('1:30')).toBe(90);
    expect(readMinutesAndSeconds('45')).toBe(45);
    expect(readMinutesAndSeconds('1:75')).toBeNull();
    expect(readMinutesAndSeconds('abc')).toBeNull();
  });
});
